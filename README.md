# Krikbuzz Live

Full-stack realtime cricket match centre built to the **India AI Open Round 2** specification with a dark/light pitch-emerald design system.

- **Live Demo:** https://krikbuzz-live-49vy.onrender.com *(hosted on Render Free; may take ~15–50s to wake if idle)*
- **Architecture:** [ARCHITECTURE.md](./ARCHITECTURE.md)

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS (mobile-first PWA with offline cached scorecard, VAPID background Web Push wicket alerts, and Web Speech API voice "Ask the Match")
- **Backend:** Node.js 22, Express 4, `ws` WebSocket server, TypeScript, PostgreSQL 17 (plus optional Redis Pub/Sub via `REDIS_URL` for multi-instance WS scaling and atomic Lua rate limiting)
- **AI:** Google Gemini API (`GEMINI_API_KEY` via `.env`, default model `gemini-3.1-flash-lite`) with deterministic grounded fallbacks when unconfigured or rate-limited

## Prerequisites

- Node.js `>= 20`
- PostgreSQL `>= 15` running locally (or managed cloud Postgres such as Neon with `?sslmode=require`)
- Optional: Redis for multi-instance WebSocket pub/sub and cross-instance atomic rate limiting (`REDIS_URL`)
- Optional: Google Gemini API key (`GEMINI_API_KEY`)
- Optional: VAPID keys for background Web Push wicket notifications (`VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`)

## Setup & Running Locally

1. **Install dependencies:**
   ```bash
   npm install
   npm run install:all
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` (see [`.env.example`](./.env.example) for the full list of variables):
   - **Required:** `DATABASE_URL`, `JWT_SECRET` (must be strong and non-default when `NODE_ENV=production`), `CLIENT_ORIGIN`
   - **AI:** `GEMINI_API_KEY`, `GEMINI_MODEL` (defaults to `gemini-3.1-flash-lite`), `ENABLE_SIMULATOR_AI` (default `true`; even when `true`, simulator AI commentary is automatically skipped whenever `wsHub` has `0` connected clients for that match to avoid idle quota burn)
   - **Optional Redis (G1):** `REDIS_URL` (enables multi-instance WS pub/sub + atomic Redis Lua sliding-window rate limiter; gracefully falls back to in-memory when absent or unavailable)
   - **Optional Web Push (VAPID):** `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (generate with `npx web-push generate-vapid-keys`)
   - **Simulator:** `SIMULATOR_INTERVAL_MS` (capped at `3000ms`), `ENABLE_SIMULATOR`

   Never commit `.env` or any secrets.

3. **Create databases, migrate, and seed:**
   ```bash
   createdb krikbuzz_live
   createdb krikbuzz_live_test
   npm run migrate
   npm run seed
   ```
   > Note: `server/src/index.ts` also runs idempotent `runMigrations()` and `runSeed()` automatically on startup.

4. **Run in development mode (Express + Vite HMR):**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend HTTP + WS: `http://localhost:4000`

5. **Run in production mode (single server serving built React bundle):**
   ```bash
   npm run build
   npm start
   ```

6. **Run unit & contract tests:**
   ```bash
   npm test
   ```

## Test Logins (Seeded)

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Fan** | `fan@krikbuzz.live` | `fan12345` | Over predictions, leaderboard, moderated fan chat, Ask AI |
| **Admin** | `admin@krikbuzz.live` | `admin12345` | All fan features + `POST /api/matches/:id/simulate` controls |

> Note: Public `POST /api/auth/signup` always enforces `role: "fan"` server-side regardless of request body fields.

## API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `201 { token, user }`
- `POST /api/auth/login` `{ email, password }` → `200 { token, user }`
- `GET /api/matches` → `{ matches: [...] }`
- `GET /api/matches/:id` → `{ match, balls, inningsSummaries }`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }` (all balls with `seq > since` in ascending order)
- `WS /ws?matchId=<id>&since=<seq>` → replays missed balls (`seq > since`) in order before live `{ type: "ball", seq, matchId, ball }` messages
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`) → locked once over starts; max 1 per fan per over; scored after over (`10` pts exact, `3` pts adjacent)
- `GET /api/matches/:id/leaderboard` → ranked fan scores
- `POST /api/matches/:id/chat` `{ text }` → atomic Redis Lua rate limit (`5 msgs / 10s` → `429`) enforced **before** Gemini AI moderation (`422` on abuse, `503` fail-closed on AI outage)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer, grounded }` strictly grounded in PostgreSQL match data
- `POST /api/matches/:id/simulate` → admin-only (`401`/`403` for non-admins)
- `GET /api/push/vapid-public-key` → `{ enabled, publicKey }` for background Web Push subscriptions
- `POST /api/matches/:id/push/subscribe` & `POST /api/matches/:id/push/unsubscribe` → register/remove browser VAPID push subscriptions for wicket alerts

## Feature Status

| Req | Feature | Status | Notes |
| :--- | :--- | :--- | :--- |
| **M1** | Auth & server-enforced roles (`fan` / `admin`) | Complete | scrypt password hashing, Bearer JWT, signup forces `fan`, fatal prod check on default `JWT_SECRET` |
| **M2** | Always-live `demo` simulator (`<= 3s` loop) & legal-ball math | Complete | Emits ball every 2.5s; monotonic `seq` across loops; wides/no-balls excluded from overs & CRR |
| **M3** | Ordered WS fan-out & reconnect replay (`/ws?matchId&since`) | Complete | Single JSON serialization per broadcast, DB replay + buffered queue dedupe, heartbeat ping/pong |
| **M4** | Over predictions & live leaderboard (`10` / `3` pts) | Complete | DB `UNIQUE (match_id, user_id, innings, over_number)`, lock check, transactional scoring |
| **M5** | Moderated fan chat (`422` abuse, `5/10s` limit) | Complete | Atomic Redis Lua sliding-window limiter (in-memory fallback) runs **before** moderation; fail-closed `503` on Gemini outage |
| **M6** | Non-blocking 1-line AI commentary & Ask the Match | Complete | Instant fallback + async Gemini update (skips AI when `0` WS clients or `ENABLE_SIMULATOR_AI=false`); injection guard + post-LLM numeric verifier |
| **M7** | Product quality & accessibility | Complete | Mobile-first responsive UI, dark/light theme, loading/empty/error states, ARIA tabs, native `<dialog>`, live regions |
| **G1** | Multi-instance WS scaling via Redis Pub/Sub | Complete | Auto-enabled when `REDIS_URL` is set; retries every 15s and falls back cleanly in-memory |
| **G2** | AI innings summary (3 highlights) | Complete | Auto-generated at innings completion + on-demand refresh, persisted in `innings_summaries` |
| **Bonus** | Background wicket push notifications (VAPID) | Complete | `web-push` + `push_subscriptions` table + `sw.js` `push` / `notificationclick` handlers |
| **Bonus** | Offline PWA scorecard | Complete | Service Worker (`sw.js`) + `localStorage` snapshot with narrowed API caching |
| **Bonus** | Voice "Ask the Match" | Complete | Web Speech API microphone input integrated into Ask AI tab |
| **Tests** | Unit & contract test suite | Complete | 22 passing tests (`vitest` + `supertest` + `ws` + PostgreSQL) |

## AI Usage Log

- **Gemini API Integration (`server/src/ai/`):**
  - `gemini.ts`: Shared REST client targeting `gemini-3.1-flash-lite` (via `GEMINI_MODEL`) with a 60s `429` circuit breaker, abort timeouts, and key-safe error logging.
  - `commentary.ts`: Generates 1-line broadcast commentary strictly from the single ball JSON payload, running asynchronously after DB commit & WS broadcast. Skipped automatically when `ENABLE_SIMULATOR_AI=false` or `wsHub.getClientCount(matchId) === 0` so an idle demo loop does not consume AI quota.
  - `inningsSummary.ts`: Generates exactly 3 factual bullet highlights as a structured JSON array when an innings completes, verified with `verifyNumbersGrounded()` (falling back deterministically if any number is ungrounded).
  - `moderation.ts`: Evaluates fan chat text for abuse, slurs, harassment, and threats alongside a deterministic baseline filter, returning HTTP `422` when flagged and failing closed (`503`) if Gemini is unavailable.
  - `askMatch.ts`: Serializes verified PostgreSQL scorecard & ball rows (plus precomputed `matchLeaders` for cross-innings top-scorer/best-bowler accuracy) into `MATCH_DATA`, applies prompt-injection and out-of-scope guards before calling Gemini, and runs a post-LLM numeric verifier (`verifyNumbersGrounded`) so ungrounded numbers are rejected rather than returned.
- **Development Assistance:** Antigravity AI coding assistant was used to scaffold the full-stack TypeScript monorepo, implement the Stitch design tokens, harden security/reliability, add deployment configs, and write unit/contract test suites verified locally against PostgreSQL 17 and Redis.
