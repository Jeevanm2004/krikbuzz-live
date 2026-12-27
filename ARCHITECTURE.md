# Architecture — Krikbuzz Live

## System Diagram

```mermaid
flowchart LR
  Client["React PWA Client (Vite + Tailwind + SW)"]
  HTTP["Express 5 REST API (/api/*)"]
  WS["ws WebSocket Hub (/ws?matchId&since)"]
  Sim["Demo Match Simulator (<=3s loop)"]
  PG["PostgreSQL 17 (matches, balls, predictions, chat, users)"]
  Redis["Redis Pub/Sub (optional G1 scaling)"]
  Gemini["Google Gemini API (commentary, moderation, ask, summary)"]

  Client -->|"HTTPS / Bearer JWT"| HTTP
  Client <-->|"WSS / JSON seq frames"| WS
  HTTP --> PG
  HTTP -->|"Moderation / Ask / Summary"| Gemini
  HTTP -->|"Broadcast chat & sim"| Redis
  Sim -->|"TX insert ball + score predictions"| PG
  Sim -->|"Non-blocking 1-line commentary"| Gemini
  Sim -->|"Publish ball event"| Redis
  Redis -->|"Fan-out to WS instances"| WS
  WS -->|"Replay balls WHERE seq > since"| PG
```

## Data Model (PostgreSQL)

- **`users`**: `id (UUID PK)`, `email (UNIQUE)`, `name`, `password_hash` (scrypt salt+hash), `role ('fan' | 'admin')`, `created_at`.
- **`matches`**: `id (TEXT PK)`, `slug (UNIQUE)`, `title`, `format`, `overs_limit`, `team_a/b`, `batting_order (JSONB)`, `bowling_order (JSONB)`, `status ('upcoming' | 'live' | 'completed')`, `current_innings (1 | 2)`, `next_seq (INTEGER)`, `is_demo`, `simulator_paused`.
- **`balls`**: `id (BIGSERIAL PK)`, `match_id (FK)`, `seq (INTEGER)`, `innings`, `over_number`, `ball_in_over`, `legal_balls_in_innings`, `display_over`, `runs`, `extras`, `extra_type`, `total_runs`, `is_legal`, `is_wicket`, `wicket_type`, `dismissed_batter`, `striker`, `non_striker`, `bowler`, `score_runs`, `score_wickets`, `commentary`.
  - Unique constraint `UNIQUE (match_id, seq)` (backed by btree index `balls_match_id_seq_key`, so no duplicate standalone index is needed) guarantees gap-free replay queries (`seq > since ORDER BY seq ASC`). Secondary index `idx_balls_match_innings_over` supports per-over prediction scoring.
- **`predictions`**: `id`, `match_id`, `user_id`, `innings`, `over_number`, `bucket ('0-5' | '6-10' | '11+')`, `actual_runs`, `actual_bucket`, `points (10 | 3 | 0)`, `scored_at`.
  - Unique constraint `UNIQUE (match_id, user_id, innings, over_number)` enforces max 1 prediction per fan per over at the database layer.
- **`chat_messages`**: `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at` (indexed on `(match_id, created_at DESC)`).
- **`innings_summaries`**: `id`, `match_id`, `innings`, `highlights (JSONB)`, `source`, `generated_at`, `UNIQUE (match_id, innings)`.
- **`push_subscriptions`**: `id`, `match_id (FK)`, `endpoint`, `p256dh`, `auth`, `user_id (FK nullable)`, `created_at`, `UNIQUE (match_id, endpoint)` (indexed on `match_id`) for VAPID background wicket notifications.

## Cloud Database SSL (`server/src/db/pool.ts`)

- When `DATABASE_URL` includes `sslmode=require|verify-ca|verify-full` (e.g., Neon Free Postgres) or `PGSSLMODE=require`, the `pg.Pool` automatically enables TLS (`ssl: { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED === 'true' }`). Local Postgres connections remain plaintext with zero extra config.

## Key Trade-Offs

1. **Event-sourced ball log vs. mutable scorecard columns:** Storing every delivery in `balls` and deriving batting/bowling scorecards deterministically via `computeInningsScorecard()` guarantees zero drift between ball commentary, overs/run-rate math (legal balls only), and Ask AI ground truth, at the cost of reading ~240 rows per match request (trivial for T20; for ODIs/Tests, periodic innings snapshots can be added).
2. **Non-blocking AI commentary with 0-client skip:** Writing an instant deterministic 1-line commentary at commit time and dispatching Gemini (`gemini-3.1-flash-lite`) asynchronously prevents external LLM latency (`500ms–2s`) from violating the `< 1s` ball delivery SLA or stalling the 2.5s simulator loop. Commentary enrichment is skipped whenever `ENABLE_SIMULATOR_AI=false` or `wsHub.getClientCount(match.id) === 0`, preventing idle demo ticks from burning Gemini quota.
3. **Custom Service Worker + `localStorage` snapshot vs. heavy Workbox config:** Keeps the PWA offline scorecard transparent, deterministic, and debuggable with zero build-plugin fragility, while handling background VAPID `push` and `notificationclick` events.
4. **Atomic Redis Lua sliding-window rate limiter with in-memory fallback (`server/src/lib/rateLimit.ts`):** Uses `SLIDING_WINDOW_LUA` (`redis.eval` combining `ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, and `PEXPIRE`) so concurrent bursts cannot slip past the `5 msgs / 10s` chat limit (no `ZCARD`/`ZADD` TOCTOU race) across multiple instances. It runs **before** Gemini moderation so burst spam returns `429` without wasting AI quota; when Redis is unavailable, it gracefully falls back to an in-memory map.

---

## Deep-Dive Architecture Answers

### 1. How Reconnect Replay Works Without Gaps or Duplicates

1. Every ball committed for a match receives a strictly increasing integer `seq` allocated inside a `SELECT ... FOR UPDATE` PostgreSQL transaction (`matches.next_seq`), including across `demo` match infinite loops (old loop rows are cleared while `next_seq` continues monotonically so `seq` never goes backward).
2. The client tracks `lastSeqRef` for the highest `seq` rendered. On WebSocket disconnect, exponential backoff reconnects to `/ws?matchId=<id>&since=<lastSeq>`.
3. On the server (`ws/hub.ts`), the new connection starts in `ready = false` state:
   - Any live events published while the DB replay query is in flight are appended to the socket's `pendingQueue`.
   - PostgreSQL returns `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`, which are sent in order while advancing `session.lastSentSeq`.
   - Once DB replay finishes, `pendingQueue` is drained, skipping any ball with `seq <= session.lastSentSeq` (deduplication), and `session.ready` flips to `true`.
   - Every subsequent live ball still enforces `event.seq > session.lastSentSeq`.
4. Result: zero missed balls and zero duplicate frames, even if a ball lands mid-reconnect.

### 2. How We Prevent AI Hallucinations

1. **Ground-Truth Serialization:** `POST /api/matches/:id/ask` never passes free-form history or model memory. It queries PostgreSQL for the exact `balls` rows and computes exact `innings1`/`innings2` scorecards, batters, bowlers, overs, and recent balls in code (`computeInningsScorecard()`).
2. **Pre-LLM Scope & Prompt-Injection Guard (`isObviouslyOutOfScope`, `isPromptInjection`):** Questions attempting instruction overrides/jailbreaks, referencing external tournaments (`World Cup`, `IPL 20xx`), future outcomes (`who will win`, `tomorrow`), non-cricket topics (`weather`, `crypto`, `code`), or unbowled overs (`over > maxOver`) are rejected deterministically with `grounded: false` before calling Gemini.
3. **Strict System Prompt & Post-LLM Numeric Verifier (`verifyNumbersGrounded`):** Gemini (`gemini-3.1-flash-lite`, default sampling with no deprecated `temperature`/`top_p` overrides) receives `responseMimeType: "application/json"` and instructions to use ONLY `MATCH_DATA` or return `{"grounded": false, ...}`. After the response returns, every number in the answer is verified against numbers derived from `MATCH_DATA` before returning to the client.
4. **Ball-Only Commentary Context:** `generateBallCommentary()` receives only the single `BallRecord` JSON (striker, bowler, runs, extras, wicket, score, `overNumber`, `ballInOver`) so it cannot fabricate prior match narratives.

### 3. What Breaks First at 100,000 Concurrent Fans (and Mitigations)

1. **Single-Process WebSocket Fan-Out & Event Loop Saturation (First Bottleneck):**
   - At 100k concurrent WS connections, a single Node.js process hits OS file-descriptor limits, TLS/outbound write-buffer saturation, and memory pressure (~2–4 GB RAM).
   - **Already implemented:** Each `WsEvent` is serialized **once** per broadcast (`dispatchLocal` in `ws/hub.ts`) instead of once per socket, dead sockets are evicted via 25s ping/pong heartbeats, and Redis Pub/Sub (`REDIS_URL`) supports horizontal multi-instance fan-out.
   - **Next step at 100k:** Shard WS gateway pods behind an L7 load balancer with sticky/TLS termination and add jittered reconnect backoff to avoid thundering-herd reconnect storms after a pod restart.
2. **PostgreSQL Read Amplification on `GET /api/matches/:id` & Reconnect Replay:**
   - If 100k clients hit `/api/matches/demo` or reconnect simultaneously, `SELECT * FROM balls` + scorecard aggregation in Node would hammer Postgres connections (`max: 20`).
   - **Mitigation:** Cache the computed match snapshot + recent balls in Redis (updated once on every simulator commit) and put a CDN/reverse-proxy micro-cache (`1s` TTL) in front of `GET /api/matches` and `GET /api/matches/:id/leaderboard`.
3. **Gemini API Rate Limits (RPM/TPM) on Fan Chat & Ask AI:**
   - `100k` fans hitting `Ask AI` or `Fan Chat` moderation simultaneously will exhaust Gemini quota (`429`).
   - **Already implemented:** `gemini.ts` opens a 60s circuit breaker on `HTTP 429`, simulator AI skips when `0` WS clients are connected, and the atomic Redis Lua chat rate limiter runs **before** calling Gemini moderation.
   - **Next step at 100k:** Cache normalized `Ask AI` FAQ answers per `(matchId, nextSeq, normalizedQuestion)` in Redis and coalesce identical concurrent AI requests.
