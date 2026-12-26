# Krikbuzz Live

Real-time cricket match centre: live ball-by-ball scores over WebSockets, AI commentary, over predictions, fan chat and a grounded "Ask the match" assistant.

**Live app:** <your-live-link>
**Demo match id:** `demo` (a simulated match that runs forever)

## What it does

- Live scoreboard (runs, wickets, overs, run rate) that updates for every fan within a second
- Ball-by-ball feed with one line of AI commentary per ball
- A fan who loses network reconnects with their last `seq` and receives every missed ball, in order, before live ones
- Predict the runs bucket (0-5, 6-10, 11+) for the next over, earn points, and climb the leaderboard
- Realtime fan chat with a rate limit and AI moderation
- "Ask the match": answers only from stored match data and refuses what the data cannot answer

## Tech stack

| Area | Choice |
|---|---|
| Backend | Node 20, TypeScript, Express, `ws`, zod |
| Database | PostgreSQL (`pg`, plain SQL migrations) |
| Frontend | React, Vite, TypeScript, Tailwind |
| Realtime scale-out | Redis pub/sub (optional) |
| AI | LLM behind an `LlmClient` interface (Gemini or Groq) |
| Tests | vitest, supertest |
| Deploy | Docker, one Node service serving API, WebSocket and client |

## Project structure

```
/server    API, WebSocket hub, simulator, domain logic, migrations
/client    React web app
/docs      ARCHITECTURE.md
/scripts   load test and helper scripts
```

## Setup

Requirements: Node 20+, a PostgreSQL database (Supabase session pooler on port 5432 or local Postgres), and optionally Redis.

> **Supabase note:** Use the **Session pooler** connection string on port **5432** (not the Transaction pooler on port 6543, which does not support session-level advisory locks). Verify connectivity anytime with `npm run dbcheck --prefix server`.

```bash
git clone https://github.com/<your-username>/krikbuzz-live.git
cd krikbuzz-live

# install dependencies
npm install --prefix server
npm install --prefix client

# configure environment
cp .env.example server/.env      # then fill in the values

# run in development
npm run dev

# build and run in production mode
npm run build
npm start

# run tests
npm test
```

On start, the server applies the SQL migrations, seeds the `demo` match and the admin user (safe to run repeatedly), and starts the ball simulator.

## Environment variables

Copy `.env.example` and fill in the values. Never commit `.env`.

| Variable | Required | Description |
|---|---|---|
| `PORT` | no | HTTP port (default 3000) |
| `DATABASE_URL` | yes | PostgreSQL connection string (Supabase session pooler on port 5432) |
| `DB_POOL_MAX` | no | Max pg pool connections (default 5) |
| `JWT_SECRET` | yes | Secret used to sign tokens (long random string) |
| `ADMIN_EMAIL` | yes | Email of the seeded admin user |
| `ADMIN_PASSWORD` | yes | Password of the seeded admin user |
| `LLM_PROVIDER` | no | LLM provider: `groq`, `gemini`, or `none` (default `none`) |
| `LLM_API_KEY` | no | API key for the LLM provider (falls back to deterministic templates if missing/placeholder) |
| `LLM_MODEL_COMMENTARY` | no | Model for live commentary (default `llama-3.1-8b-instant`) |
| `LLM_MODEL_MODERATION` | no | Model for fan chat moderation (default `llama-3.1-8b-instant`) |
| `LLM_MODEL_ASK` | no | Model for Ask the match (default `llama-3.3-70b-versatile`) |
| `REDIS_URL` | no | Enables Redis pub/sub for multi-instance fan-out |
| `BALL_INTERVAL_MS` | no | Milliseconds between simulated balls (default 2500) |

## Test logins

| Role | Email | Password |
|---|---|---|
| Admin | <admin email you set in ADMIN_EMAIL> | <admin password you set in ADMIN_PASSWORD> |
| Fan | <fan email> | <fan password> |

Create a fan with `POST /api/auth/signup`. Roles are never accepted from signup input; every signup is a fan.

## API contract

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok" }` |
| POST | `/api/auth/signup` | `{email,password,name}` returns `{token,user}` |
| POST | `/api/auth/login` | `{email,password}` returns `{token,user}` |
| GET | `/api/matches` | List of matches, includes `demo` |
| GET | `/api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }`, every ball after `seq` |
| WS | `/ws?matchId=<id>&since=<seq>` | Messages with `"type":"ball"` and an increasing integer `seq` |
| POST | `/api/matches/:id/predictions` | `{innings, over, bucket}`, bucket is `0-5`, `6-10` or `11+` |
| GET | `/api/matches/:id/leaderboard` | Ranked points |
| POST | `/api/matches/:id/chat` | `{text}`; 422 if blocked, 429 if rate limited |
| POST | `/api/matches/:id/ask` | `{question}` returns `{ "answer": "..." }` |
| POST | `/api/matches/:id/simulate` | Admin only (401 without token, 403 for a fan) |

All errors use `{ "error": { "code": "...", "message": "..." } }`.

## Feature status

| ID | Feature | Status |
|---|---|---|
| M1 | Auth and roles | Not started |
| M2 | Live feed and scoreboard | Not started |
| M3 | Realtime fan-out and reconnect replay | Not started |
| M4 | Predictions and leaderboard | Not started |
| M5 | Fan chat, rate limit, AI moderation | Not started |
| M6 | AI commentary and "Ask the match" | Not started |
| M7 | Responsive UI, states, accessibility | Not started |
| G1 | Two instances with Redis pub/sub | Done (`npm run test:g1 --prefix server`: 2 instances, 25 WS clients each, 0 missed, 0 duplicates) |
| G2 | AI innings summary | Not started |
| Bonus | PWA offline scorecard, wicket notifications, voice Ask | Not started |

Statuses: Done, Partial, Not started. Foundation done so far: scaffold, config, health endpoint, migrations, Dockerfile.

## How the AI is kept honest

- **Commentary:** the prompt contains only that ball's data; the output is validated (one line, numbers must exist in the input) and replaced by a template if it fails. Commentary never delays the ball broadcast.
- **Ask the match:** the question is mapped to a fixed intent, facts are computed from stored data, and the answer is verified against those facts. Unsupported questions are refused.

## Deployment

Deploy to a host that supports long-lived WebSocket connections (Render, Railway or Fly.io). A serverless host will not work. Set the environment variables above, and keep the service awake so the demo match keeps running.

## Documentation

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the diagram, data model, reconnect protocol, grounding strategy, trade-offs and scaling notes.

## AI usage log

Record every use of an AI tool honestly. Add a row per session.

| Date | Tool | Used for | What I reviewed or changed |
|---|---|---|---|
| 21 Dec | <Cursor / Claude Code / Copilot> | Repo scaffold, config, migrations, Dockerfile | <e.g. fixed workspace setup for Windows, checked migrations run twice> |
| 24 Dec | Antigravity | Groq `GroqLlmClient` (`llama-3.1-8b-instant` / `llama-3.3-70b-versatile`), `LLM_PROVIDER` routing, commentary gating & fallback tests | Reviewed fetch timeout/429 handling, number-grounding guardrails, and `.gitignore` coverage |