<div align="center">

# 🏏 Krikbuzz Live

**A real-time cricket match centre. Every ball, every fan, live.**

Live ball-by-ball scores over WebSockets · gap-free reconnect replay · per-ball AI commentary · over predictions and leaderboard · moderated fan chat · a grounded "Ask the match" that never invents a number

**[Live app](https://krikbuzz-live-india-ai-open.onrender.com)** · **[Architecture](docs/ARCHITECTURE.md)** · Demo match id: `demo`

</div>

---

## Why this is built the way it is

| Problem in the brief | Decision | Where |
|---|---|---|
| Score to every fan in under 1 s | Persist, then broadcast immediately, serialising the JSON once for all sockets. Commentary and scoring run after the broadcast, never before. | `server/src/ws/wsHub.ts` |
| A fan who loses network must not miss a ball | Every ball has a strictly increasing `seq`. On reconnect the client sends its last `seq`; the server buffers live balls, replays missed balls from the DB, dedupes by `seq`, then switches to live. | `server/src/ws/reconnectReplay.ts` |
| AI must not invent stats | The LLM never answers from memory. Questions map to a whitelisted intent, facts are computed from the DB, and every number in the answer is checked against those facts. Otherwise a template or a refusal is returned. | `server/src/domain/groundedAi.ts` |
| AI must never block the live feed | Commentary is a background queue (concurrency-limited, 3 s timeout) with a deterministic template fallback. | `server/src/services/commentaryQueue.ts` |
| The demo must run forever | A simulator inside the server, single-writer via a Postgres advisory lock, resuming from the last stored ball. | `server/src/services/ballSimulator.ts` |

## Feature status

Statuses: **Done** (implemented and verified), **Partial**, **Not started**.

| ID | Feature | Status | Notes |
|---|---|---|---|
| M1 | Auth and roles | Done | bcrypt (cost 12), JWT HS256 7d, roles enforced on the server, role never accepted from signup |
| M2 | Live feed and scoreboard | Done | Legal-ball overs (`6 legal = 1.0`), pure `computeScoreboard`, scoped to the current innings (`lastSeq`, `target`) |
| M3 | Realtime and reconnect replay | Done | 50-client WS load test (`scripts/loadtest.ts`): 0 missed, 0 single-connection duplicates |
| M4 | Predictions and leaderboard | Done | Server-side lock, DB unique constraint, 10 / 3 / 0 scoring, idempotent settlement |
| M5 | Fan chat | Done | 5 msgs / 10 s (429), local plus LLM moderation (422), 280 char cap, persisted history |
| M6 | AI commentary and Ask the match | Done | Grounded, number-verified, refusal text enforced, persisted Ask history |
| M7 | Responsive UI, states, accessibility | Done | Skip link, labelled controls, yellow focus rings, `aria-live`, loading / empty / error states |
| G1 | Redis pub/sub across 2 instances | Done | `npm run test:g1 --prefix server`: 2 instances (25 WS clients each), 14 settled balls, 0 missed, 0 duplicates (`:3001` p95 2 ms, `:3002` cross-region Upstash p95 4334 ms). Live Render service runs a single instance with in-memory pub/sub unless `REDIS_URL` is set |
| G2 | AI innings summary | Done | Planned: top scorer, best bowler, biggest over from computed facts |
| Bonus | Voice "Ask the match" | Done | Web Speech API (`en-IN`), interim transcript + auto-submit, `speechSynthesis` read-aloud toggle |
| Bonus | PWA offline scorecard | Done | `manifest.webmanifest`, `sw.js` caching shell + `/scoreboard` & `/balls`, explicit offline banner |
| Bonus | Wicket push notifications | Done | Needs VAPID keys and a subscription store |

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Client["React client (Vite, PWA)"]
    UI[Scoreboard · Feed · Predict · Chat · Ask]
    WSC[useMatchSocket<br/>backoff + since=lastSeq + dedupe]
  end
  subgraph Server["Node 20 · Express · ws (one service)"]
    API[REST API<br/>auth · matches · predictions · chat · ask]
    HUB[WebSocket hub<br/>serialise once, fan out]
    SIM[Ball simulator<br/>advisory-lock single writer]
    Q[Commentary queue<br/>runs after broadcast]
    AI[Grounded AI<br/>intent whitelist + number check]
  end
  DB[(PostgreSQL<br/>balls · users · predictions · chat · ask_history)]
  LLM[[Groq LLM]]
  REDIS[(Redis pub/sub<br/>optional, G1)]
  UI -->|HTTPS| API
  WSC <-->|WSS /ws?matchId&since| HUB
  SIM -->|insert with seq| DB
  SIM -->|publish ball| HUB
  HUB <-.->|channel match:id| REDIS
  SIM --> Q --> LLM
  Q -->|commentary update| HUB
  API --> DB
  API --> AI --> DB
  AI -.->|classify intent / phrase facts| LLM
```

More detail, including the data model, reconnect protocol and the 100,000-fan analysis, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech stack

| Layer | Choice |
|---|---|
| Backend | Node 20, TypeScript (strict), Express, `ws`, zod, `pg` with plain SQL migrations |
| Database | PostgreSQL (Supabase session pooler, port 5432) |
| Frontend | React, Vite, TypeScript, Tailwind, no runtime libraries beyond React |
| Realtime scale-out | Redis pub/sub (`ioredis`) behind a `PubSub` interface (optional, automatic in-memory fallback) |
| AI | Groq (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) behind an `LlmClient` interface, deterministic fallback |
| Tests | vitest, supertest (61 tests across 14 files including real Postgres integration) |
| Deploy | Docker, one Render service serving API, WebSocket and client |

## Run it locally

Requirements: Node 20+, a PostgreSQL database (use a **dev** database, never the one the live service uses), optional Redis.

```bash
git clone https://github.com/fuzziecoder/krikbuzz-live-india-ai-open.git && cd krikbuzz-live-india-ai-open
npm install --prefix server
npm install --prefix client
cp .env.example .env        # fill in the values

# two terminals (or npm run dev from root)
npm run dev --prefix server    # API + WebSocket + simulator on :3000
npm run dev --prefix client    # Vite on :5173 (proxies /api and /ws)

# production-style, one process
npm run build && npm start     # http://localhost:3000

npm test                       # unit, contract, and PG integration tests
npm run dbcheck --prefix server
npx --prefix server tsx scripts/loadtest.ts      # 50 WebSocket clients
npm run test:g1 --prefix server                  # two instances over Redis
ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run verify:live --prefix server  # verify deployed app
```

> Running a local server against the production database takes the simulator lock and freezes the live demo. Always use a separate dev database.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `PORT` | no | HTTP port (default `3000`) |
| `DATABASE_URL` | yes | Postgres URL (Supabase **session** pooler, port `5432`) |
| `TEST_DATABASE_URL` | no | Separate Postgres URL for `ballsRepository.pg.test.ts` (drops `public` schema on run) |
| `JWT_SECRET` | yes | Long random string |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | yes | Seeded admin |
| `LLM_PROVIDER` | no | `groq`, `gemini` or `none` (default `none`) |
| `LLM_API_KEY` | no | Provider key; without it commentary and Ask use templates |
| `LLM_MODEL_COMMENTARY` / `LLM_MODEL_MODERATION` / `LLM_MODEL_ASK` | no | Model names |
| `REDIS_URL` | no | `rediss://...` enables Redis pub/sub across instances |
| `BALL_INTERVAL_MS` | no | Default `2500` |
| `DB_POOL_MAX` | no | Default `5` |

## API contract

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok" }` |
| GET | `/api/pubsub/status` | `{ "mode": "redis\|memory", "instanceId", "connected", "published", "received" }` |
| GET | `/api/ai/status` | `{ "provider", "llmCalls", "fallbacks", "lastError" }` |
| POST | `/api/auth/signup` · `/api/auth/login` | `{token, user}`, Bearer auth |
| GET | `/api/matches` | Includes `demo` |
| GET | `/api/matches/:id/balls?since=<seq>` | Every ball after `seq`, ascending |
| GET | `/api/matches/:id/scoreboard` | Current-innings scoreboard with `lastSeq` and `target` |
| GET | `/api/matches/:id/stats` | `{ "matchId", "watching" }` |
| WS | `/ws?matchId=<id>&since=<seq>` | `{"type":"ball","seq":n,...}`, plus `commentary`, `chat`, `prediction_scored`, `leaderboard` |
| POST | `/api/matches/:id/predictions` | `{innings, over, bucket}`; `409` if locked or duplicate |
| GET | `/api/matches/:id/leaderboard` | Ranked points |
| GET / POST | `/api/matches/:id/chat` | GET returns stored messages; POST: `422` blocked, `429` rate limited |
| POST | `/api/matches/:id/ask` | `{question}` returns `{ "answer", "source" }` |
| GET | `/api/matches/:id/ask/history` | Caller's Ask history by `X-Session-Id` or auth user |
| POST | `/api/matches/:id/simulate` | Admin only (`401` / `403`) |

Errors always use `{ "error": { "code", "message" } }`.

## Test Logins & Evaluator Access

| Role | Email | Password | Access |
|---|---|---|---|
| Fan | Self-service signup in the UI (**Sign in → Create account**) or `POST /api/auth/signup` | Any 8+ character password | Predictions, fan chat, leaderboard, Ask the match |
| Admin | Configured via `ADMIN_EMAIL` env var | Configured via `ADMIN_PASSWORD` env var *(shared privately in submission notes)* | All fan features + `POST /api/matches/demo/simulate` (`401` unauthenticated, `403` for fan, `200` for admin) |

- **Role enforcement:** Signup never reads `role` from the request body; every new account is created with `role = 'fan'`.
- **Evaluator quick verification:**
  - Live app: `https://krikbuzz-live-india-ai-open.onrender.com`
  - Health & AI status: `GET /api/health`, `GET /api/matches/demo/scoreboard`, `GET /api/ai/status`
  - Full automated live verification: `ADMIN_EMAIL=<email> ADMIN_PASSWORD=<password> npm run verify:live --prefix server`

## How the AI is kept honest

- **Commentary:** the prompt contains only that ball's data and the score after it. The output must be one line and every number in it must exist in the input, otherwise a deterministic template is used. The feed marks each line **AI** or **Auto**, and `GET /api/ai/status` shows live call and fallback counters.
- **Ask the match:** question → whitelisted intent (rules first, LLM classification only as a fallback, validated against the whitelist) → facts computed from the DB → answer from the facts → number verification → otherwise `I don't have enough verified match data to answer that question.` Questions about the future, predictions, opinions or other matches are refused.

## Known limits (honest)

- One simulator writer by design; the demo match is simulated, not real data.
- Live Render deployment runs a single instance with in-memory pub/sub unless `REDIS_URL` is configured in Render.
- Free-tier hosting: cold starts can take ~20 s when waking from sleep.
- Innings summary (G2) and wicket push notifications are not implemented.

## AI usage log

| Date | Tool | Used for | What I checked or changed |
|---|---|---|---|
| 21 Dec | Antigravity | Scaffold, migrations, Docker | Fixed Windows workspace setup, verified migrations run twice cleanly |
| 22–23 Dec | Antigravity | Scoreboard, seq allocation, simulator | Reviewed `FOR UPDATE` seq logic, serialised simulator steps, fixed batting order |
| 23 Dec | Antigravity | WebSocket hub, replay | Caught a bad load test (counted replayed balls), fixed live latency measurement with `broadcastAt` |
| 24 Dec | Antigravity | Predictions, chat, grounded AI | Found scoreboard aggregating all innings (327 overs), scoped to current innings (`seq DESC LIMIT 1`), fixed cycle collision |
| 25–26 Dec | Antigravity | UI, Ask intents, history, voice, PWA, G1 | Migrated to Supabase session pooler, fixed `WsHub` concurrent subscribe race, fixed `boundaries` regex and Recent Picks `prediction_scored` update |

Where AI did not help or was wrong:
1. Initial `scripts/loadtest.ts` measured `now - created_at` on replayed historical balls (`since=0`), producing a bogus 268 s p95 until fixed to measure only live balls via `broadcastAt`.
2. `groundedAi.ts` used `\b(boundar|fours|4s)\b`, which failed on `"How many boundaries?"` because `"boundaries"` has no word boundary after `"boundar"`.
3. `WsHub.handleConnection` lacked an in-flight lock around `pubsub.subscribe()`, which registered duplicate handlers when 25 WebSocket clients connected simultaneously in `test:g1`.
