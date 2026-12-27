# Krikbuzz Live

Mobile-first realtime cricket match centre built for **India AI Open Round 2**.

- **Live Demo:** https://krikbuzz-live-49vy.onrender.com *(Render Free; may take ~15–50s to wake if idle)*
- **Architecture:** [ARCHITECTURE.md](./ARCHITECTURE.md)

## Tech Stack

- **Client:** React 19, TypeScript, Vite, Tailwind CSS (PWA, dark/light theme, offline scorecard, VAPID Web Push, Web Speech API voice input)
- **Server:** Node.js 22, Express 4, `ws`, TypeScript, PostgreSQL 17, optional Redis Pub/Sub & Lua rate limiting
- **AI:** Google Gemini (`gemini-3.1-flash-lite`) with deterministic grounded fallbacks

## Setup

**Prerequisites:** Node.js `>= 20`, PostgreSQL `>= 15` (local or cloud e.g. Neon with `?sslmode=require`). Optional: Redis (`REDIS_URL`), Gemini key (`GEMINI_API_KEY`), VAPID keys (`npx web-push generate-vapid-keys`).

```bash
# 1. Install
npm install && npm run install:all

# 2. Configure env (copy placeholder template; never commit .env)
cp .env.example .env

# 3. Create DBs, migrate, and seed (startup also runs idempotent migrate + seed)
createdb krikbuzz_live
createdb krikbuzz_live_test
npm run migrate && npm run seed

# 4. Run locally (frontend :5173, API + WS :4000)
npm run dev

# Production build & start
npm run build && npm start

# Tests (22 passing)
npm test
```

See [`.env.example`](./.env.example) for all keys. Required in production: `DATABASE_URL`, `JWT_SECRET` (non-default), `CLIENT_ORIGIN`. Optional: `GEMINI_API_KEY`, `GEMINI_MODEL`, `ENABLE_SIMULATOR_AI`, `SIMULATOR_INTERVAL_MS` (`<= 3000`), `REDIS_URL`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.

## Test Logins (Seeded)

| Role | Email | Password | Access |
| :--- | :--- | :--- | :--- |
| **Fan** | `fan@krikbuzz.live` | `fan12345` | Predictions, leaderboard, chat, Ask AI |
| **Admin** | `admin@krikbuzz.live` | `admin12345` | Fan features + `/simulate` controls |

`POST /api/auth/signup` always enforces `role: "fan"` server-side.

## API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `201 { token, user }`
- `POST /api/auth/login` `{ email, password }` → `200 { token, user }`
- `GET /api/matches` | `GET /api/matches/:id` | `GET /api/matches/:id/balls?since=<seq>`
- `WS /ws?matchId=<id>&since=<seq>` → replays missed balls (`seq > since`) in order before live `{ type: "ball", seq, matchId, ball }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`"0-5" | "6-10" | "11+"`) → locks on over start; `1`/fan/over; `10`/`3` pts
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` → `5/10s` rate limit (`429`) before AI moderation (`422` abuse, `503` outage)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer, grounded }`
- `POST /api/matches/:id/simulate` → admin-only (`401`/`403`)
- `GET /api/push/vapid-public-key` | `POST /api/matches/:id/push/{subscribe,unsubscribe}`

## Feature Status

| Req | Feature | Status | Implementation |
| :--- | :--- | :--- | :--- |
| **M1** | Auth & server-enforced roles | Complete | scrypt, Bearer JWT, forced `fan` signup, prod `JWT_SECRET` check |
| **M2** | Always-live `demo` simulator & legal-ball math | Complete | 2.5s loop, monotonic `seq`, wides/no-balls excluded from overs/CRR |
| **M3** | WS fan-out & reconnect replay | Complete | Single JSON serialize, DB replay + buffered dedupe, ping/pong |
| **M4** | Predictions & live leaderboard | Complete | `UNIQUE (match_id, user_id, innings, over_number)`, lock + `10`/`3` scoring |
| **M5** | Moderated fan chat (`422`, `5/10s`) | Complete | Atomic Redis Lua limiter (in-memory fallback) before moderation |
| **M6** | Non-blocking AI commentary & Ask AI | Complete | Async Gemini (skipped at `0` WS clients), injection + numeric guards |
| **M7** | Responsive UI & accessibility | Complete | Dark/light theme, loading/empty/error states, ARIA tabs, `<dialog>` |
| **G1** | Multi-instance WS via Redis Pub/Sub | Complete | Enabled when `REDIS_URL` is set; falls back in-memory |
| **G2** | AI innings summary (3 highlights) | Complete | Auto at innings end + refresh, stored in `innings_summaries` |
| **Bonus** | Background wicket push (VAPID) | Complete | `web-push`, `push_subscriptions`, `sw.js` push handler |
| **Bonus** | Offline PWA scorecard | Complete | `sw.js` (scorecard-only API caching) + `localStorage` snapshot |
| **Bonus** | Voice "Ask the Match" | Complete | Web Speech API mic input in Ask AI tab |
| **Tests** | Unit & contract suite | Complete | `22` passing tests (`vitest`, `supertest`, `ws`, Postgres) |

## AI Usage Log

- **Gemini (`server/src/ai/`):**
  - `gemini.ts`: REST client (`gemini-3.1-flash-lite`), 60s `429` circuit breaker, timeouts, key-safe logs.
  - `commentary.ts`: 1-line async ball commentary from `BALL_JSON` only; skipped when `0` WS clients or `ENABLE_SIMULATOR_AI=false`.
  - `inningsSummary.ts`: 3-highlight JSON array verified with `verifyNumbersGrounded()` (deterministic fallback if ungrounded).
  - `moderation.ts`: Regex + Gemini check (`422` abuse, fail-closed `503` on outage).
  - `askMatch.ts`: Grounded `MATCH_DATA` + precomputed `matchLeaders`, prompt-injection/scope guards, and post-LLM `verifyNumbersGrounded()`.
- **Development Assistance:** AI coding assistance was used to scaffold the monorepo, implement the Stitch design tokens, harden reliability/security, add deploy configs, and write unit/contract tests verified against PostgreSQL 17 and Redis.
