# Krikbuzz Live Architecture

## System Overview

Krikbuzz Live is a real-time cricket match centre built as a single deployable Node.js service (serving REST APIs, WebSocket streams, and the built React PWA) backed by PostgreSQL and optional Redis pub/sub.

```mermaid
flowchart LR
  subgraph Client["React Client (Vite + PWA)"]
    UI["ScoreCard · BallFeed · Predict · Chat · Ask"]
    WSClient["useMatchSocket (backoff + since + dedupe)"]
  end
  subgraph Server["Node 20 · Express · ws"]
    Routes["REST Routes (zod validation)"]
    Services["Services (Auth, Matches, Predictions, Chat, Ask, Simulator)"]
    Repos["Repositories (pg parameterised SQL)"]
    Hub["WsHub (serialize-once fan-out)"]
    Queue["CommentaryQueue (async post-broadcast)"]
  end
  PG[(PostgreSQL)]
  Redis[(Redis Pub/Sub)]
  Groq[[Groq LLM]]

  UI -->|HTTPS| Routes --> Services --> Repos --> PG
  WSClient <-->|WSS /ws| Hub
  Services -->|broadcastBall| Hub
  Hub <-->|match:id| Redis
  Services -->|enqueue| Queue --> Groq
  Queue -->|commentary| Hub
```

## Monorepo Layout

- `/server`: Express HTTP API, WebSocket hub (`ws`), ball simulator, grounded AI, PostgreSQL migrations (`001`–`007`).
- `/client`: Mobile-first React + TypeScript + Tailwind SPA/PWA with Web Speech voice Ask and offline cached scorecard.
- `/scripts`: `loadtest.ts` (50-client WS latency/dedupe check), `two-instances.ts` (G1 Redis pub/sub proof), `dbcheck.ts` (DB diagnostics).
- `/docs`: Architecture notes (`ARCHITECTURE.md`).

## Layered Backend Design

Strict one-way dependency flow:

1. **Routes** (`server/src/routes/`): Parse and validate request params/query/body with `zod`, enforce auth/role middleware, delegate to services, and map errors to `{"error":{"code","message"}}`.
2. **Services** (`server/src/services/`): Orchestrate transactions, pub/sub broadcasts, rate limiting, and LLM calls with injected dependencies (`Pool`, `LlmClient`, `PubSub`, clock, RNG).
3. **Repositories** (`server/src/repositories/`): Parameterised `pg` SQL queries only.
4. **Domain** (`server/src/domain/`): Pure TypeScript functions (`computeScoreboard`, `scorePrediction`, `routeQuestionIntent`, `verifyGroundedNumbers`, simulator state transitions) with zero Express, DB, or logger imports.

## Database Schema & Migrations

Plain SQL migrations in `server/src/db/migrations/` run automatically on boot and are tracked in `migrations`:

- `001_init.sql`: `users` (role check `fan` / `admin`), `matches`, `balls` (`UNIQUE(match_id, seq)`), `predictions` (`UNIQUE(user_id, match_id, innings, over)`), `chat_messages`, `match_seq_counters`.
- `002`–`006`: Cycle tracking (`balls.cycle`), composite index `(match_id, cycle, innings, seq)`, and `balls.commentary_source` (`'llm' | 'template'`).
- `007_ask_history.sql`: `ask_history` indexed by `(match_id, session_id, created_at)` for caller thread persistence.

Sequence numbers (`seq`) are allocated atomically inside a transaction via `SELECT next_seq FROM match_seq_counters WHERE match_id = $1 FOR UPDATE`, ensuring strict monotonic ordering without gaps under concurrency. A daily prune job (run by the advisory-lock holder) deletes balls older than 24 hours while retaining at least the latest 3 cycles, and prunes `chat_messages` and `ask_history` older than 7 days.

## Real-Time Ball Streaming & Reconnect Protocol

1. **Persist first, broadcast immediately**: `BallSimulator` inserts the ball into PostgreSQL, then calls `wsHub.broadcastBall(ball)`. JSON serialization happens once per broadcast, and slow sockets (`bufferedAmount > 256 KB`) are terminated.
2. **Gap-free reconnect (`server/src/ws/reconnectReplay.ts`)**:
   - **(a)** Register the socket in `buffering` mode and subscribe to the match room before querying the DB.
   - **(b)** Fetch missed balls (`seq > since`) from PostgreSQL and send them in ascending `seq` order.
   - **(c)** Flush the live buffer, skipping any `seq <= lastSentSeq` so live balls that arrived during DB replay are never duplicated.
   - **(d)** Switch the socket to `live` mode.
3. **Heartbeat**: 25-second WebSocket `ping`/`pong` drops dead connections.

## Concurrency & Scaling (Advisory Locks & PubSub)

- **Single-writer simulator**: `BallSimulator` checks out one dedicated `pg` client and acquires a session-level Postgres advisory lock (`pg_try_advisory_lock`). On Supabase, this requires the **Session pooler** on port `5432` (startup exits if port `6543` transaction pooler is detected). If the lock client drops, the simulator pauses, re-acquires with backoff, and resumes from the latest stored `(cycle, innings)`.
- **Multi-instance Pub/Sub (`server/src/pubsub/pubsub.ts`)**: Behind the `PubSub` interface, `InMemoryPubSub` handles single-node deployments while `RedisPubSub` (`ioredis`, TLS via `rediss://`) fans out across instances on `match:<id>`. Each published envelope includes `instanceId`: the publishing instance fans out locally immediately and ignores its own Redis echo, while other instances deliver to their local sockets. If Redis is unavailable, `RedisPubSub` logs a warning, continues serving local sockets in memory, and automatically resubscribes on `ready`. Concurrent room subscriptions in `WsHub` share a single in-flight promise per `matchId` to prevent duplicate handler registration.

## AI Grounding Strategy

- **Commentary (`CommentaryQueue`)**: Triggered only after the ball broadcast, limited to fours, sixes, wickets, extras, and every 5th ball when at least one WebSocket client is connected. Prompt includes only the ball and current-innings scoreboard JSON. Outputs must be single-line, within length bounds, and every number in the response must appear in the input facts; otherwise a deterministic template is used.
- **Ask the match (`AskService` + `groundedAi.ts`)**: Questions are normalized and routed to a fixed whitelist (`top_scorer`, `top_wicket_taker`, `current_bowler`, `current_batters`, `current_score`, `run_rate`, `last_over`, `last_ball`, `required_runs`, `boundaries_count`, `sixes_count`, `extras_count`, `wickets_fallen`, `batter_stats`, `bowler_stats`, `partnership`, `players`, `all_rounder`). Rule-based matching runs first; LLM classification is used only as a fallback and validated against the whitelist. Answers are verified so every number exists in the computed DB facts; out-of-scope questions return `"I don't have enough verified match data to answer that question."`

## Trade-offs & What Breaks First at 100,000 Fans

1. **Per-node socket & file-descriptor limits**: A single Node process cannot comfortably hold 100k concurrent TLS WebSockets. **Mitigation**: Terminate TLS at a load balancer / edge proxy and horizontally scale stateless WebSocket gateway nodes behind Redis Pub/Sub (or a managed fan-out layer).
2. **Serialize-once broadcast & backpressure**: `WsHub` already serializes JSON once per ball and drops sockets exceeding `256 KB` bufferedAmount so one slow mobile client cannot stall the event loop for everyone else.
3. **Reconnect thundering herd / DB read amplification**: If 100k fans reconnect simultaneously after a brief outage, 100k `SELECT ... FROM balls WHERE seq > since` queries will overwhelm Postgres. **Mitigation**: Serve a CDN/Redis-cached **snapshot** endpoint (current scoreboard + last 60 balls) for catch-up instead of hitting Postgres per socket.
4. **DB write amplification on over settlement**: Scoring thousands of predictions in one transaction at the end of each over adds lock contention. **Mitigation**: Batch/chunk updates or move settlement to an async worker queue.
5. **LLM rate limits**: Calling Groq per user question at 100k fans would exhaust API quotas immediately. **Mitigation**: Rule-based intent routing handles common questions with zero LLM calls, and identical `(matchId, seq, intent)` answers can be cached in Redis.

## Security & Error Handling

- Passwords hashed with `bcrypt` (cost 12); JWTs signed with HS256 (7-day expiry); signup always assigns `fan` role regardless of request body.
- Rate limits on auth routes and fan chat (sliding window 5 messages / 10 s -> `429` with `Retry-After`), plus local leetspeak/blocklist + LLM moderation (`422`).
- `helmet` security headers (CSP `script-src 'self'`), `zod` input validation, parameterised SQL only, and centralized JSON error responses `{"error":{"code","message"}}` (returning `503` on transient DB failures).
