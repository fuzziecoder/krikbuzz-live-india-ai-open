# Krikbuzz Live: Architecture

Live app: `https://krikbuzz-live-india-ai-open.onrender.com` · Demo match: `demo`

## 1. System overview

```mermaid
flowchart TB
  subgraph Browser
    UI[React UI + PWA] --> API[API client<br/>relative URLs]
    UI --> WSC[useMatchSocket<br/>backoff, since=lastSeq, dedupe by seq]
  end
  subgraph Node["One Node 20 process (Render, Docker)"]
    R[Express routes] --> S[Services] --> P[Repositories]
    HUB[WS hub<br/>Map matchId to Set of sockets]
    SIM[BallSimulator<br/>advisory-lock single writer]
    CQ[CommentaryQueue<br/>runs after broadcast]
    PS{{PubSub interface<br/>in-memory or Redis}}
  end
  PG[(PostgreSQL<br/>Supabase session pooler :5432)]
  LLM[[Groq LLM]]
  RD[(Redis, optional)]
  API --> R
  WSC <-->|WSS /ws?matchId&since| HUB
  SIM -->|1. insertBall seq| PG
  SIM -->|2. publish| PS --> HUB
  PS <-.-> RD
  SIM -->|3. after broadcast| CQ --> LLM
  CQ -->|save + commentary msg| PG
  P --> PG
```

Layers are `routes → services → repositories`. Domain logic (scoreboard, scoring, replay, moderation, grounding) is pure and unit-tested. The LLM, pub/sub and clock are injected, so tests are deterministic.

## 2. Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : sends
  matches ||--o{ balls : has
  matches ||--|| match_seq_counters : "seq source"
  matches ||--o{ predictions : has
  matches ||--o{ chat_messages : has
  matches ||--o{ ask_history : has
  users { int id PK
          text email UK
          text name
          text password_hash
          text role "fan or admin" }
  balls { bigint id PK
          text match_id FK
          int seq "UNIQUE per match"
          int cycle
          int innings
          int over_num
          int ball_in_over
          text batter
          text non_striker
          text bowler
          int runs_bat
          int runs_extras
          text extra_type
          bool is_wicket
          text commentary
          text commentary_source "llm or template" }
  predictions { int id PK
          int user_id FK
          text match_id FK
          int innings
          int over
          text bucket "0-5, 6-10, 11+"
          int points
          timestamptz scored_at }
  match_seq_counters { text match_id PK
          int last_seq }
```

Key constraints: `UNIQUE(match_id, seq)`, `UNIQUE(user_id, match_id, innings, over)`, role `CHECK ('fan','admin')`, index on `(match_id, cycle, innings, seq)`.

**Sequence allocation.** `insertBall` runs in one transaction: `SELECT ... FOR UPDATE` on the match's `match_seq_counters` row, increment, insert. Seq is strictly increasing and gapless per match, and never resets when the demo loops. A separate `cycle` column marks each loop, so the scoreboard reads only the latest `(cycle, innings)`.

## 3. Live ball pipeline

```mermaid
sequenceDiagram
  participant S as Simulator (lock holder)
  participant D as Postgres
  participant P as PubSub
  participant H as WS hub
  participant F as Fans
  participant Q as Commentary queue
  participant L as LLM
  S->>D: BEGIN, lock counter, insert ball(seq), COMMIT
  S->>P: publish ball
  P->>H: ball
  H->>F: same JSON string to every socket
  Note over S,F: nothing below may delay the broadcast above
  S->>Q: enqueue (after broadcast)
  Q->>L: ball facts only, 3 s timeout
  L-->>Q: one line or error
  Q->>Q: validate numbers, else template
  Q->>D: save commentary + source
  Q->>P: commentary {seq, text}
  P->>H: commentary update
  S->>S: settle predictions when an over completes
```

The ball is serialised to JSON once and the same string is sent to every socket. Sockets with a large `bufferedAmount` are skipped or closed so one slow phone cannot stall the rest.

## 4. Reconnect protocol

```mermaid
sequenceDiagram
  participant C as Client (lastSeq = 15)
  participant H as Hub
  participant D as Postgres
  C->>H: connect /ws?matchId=demo&since=15
  H->>H: subscribe socket, BUFFER live messages
  H->>D: SELECT balls WHERE seq > 15 ORDER BY seq
  D-->>H: 16, 17, 18
  H->>C: 16, 17, 18 in order
  H->>C: flush buffer, skip any seq already sent
  H->>H: switch socket to direct live mode
  H-->>C: 19, 20, ... live
```

Subscribing before reading the database means no ball can fall in a gap. The buffer plus dedupe by `seq` means a ball arriving during replay is sent exactly once. The client dedupes by `seq` too, reconnects with exponential backoff and jitter, and always sends its last seen `seq`. A 25 s ping/pong heartbeat drops dead sockets.

**Client source of truth.** Load `GET /scoreboard`, then recent balls of the current `(cycle, innings)`, then open the WebSocket with `since = highest seq`. WebSocket balls apply only if `seq > lastAppliedSeq` and the cycle matches. The scoreboard re-syncs at most once per second. The client never totals thousands of historical balls.

## 5. Predictions

- A fan predicts the runs bucket (`0-5`, `6-10`, `11+`) for the next over. The window opens when the current over starts and **locks when the first ball of the predicted over is bowled**. Checked on the server on every submit.
- Duplicate returns 409 (the DB unique constraint is the source of truth). Locked returns 409. An invalid bucket or wrong over returns 400.
- Scoring when an over completes (6 legal balls, extras included): exact bucket 10, adjacent 3, otherwise 0. Settlement is idempotent (only rows with `scored_at` null), runs in one transaction, and runs after the ball broadcast, then emits `prediction_scored` and `leaderboard`.

## 6. AI data grounding

```mermaid
flowchart LR
  Q[Question] --> N[Normalise<br/>lowercase, strip punctuation]
  N --> R{Rule router}
  R -->|match| I[Whitelisted intent]
  R -->|no match| LC[LLM classifier<br/>strict JSON, intent only]
  LC --> V{In whitelist?}
  V -->|no| X[Refuse]
  V -->|yes| I
  I --> F[Compute facts<br/>SQL + computeScoreboard<br/>current innings only]
  F --> T[Template or LLM told to use ONLY facts]
  T --> C{Every number in the answer<br/>appears in the facts?}
  C -->|yes| A[Answer + badge]
  C -->|no| TA[Template answer]
  X --> RF["I don't have enough verified match data to answer that question."]
```

Whitelist: `top_scorer`, `top_wicket_taker`, `current_score`, `run_rate`, `last_over`, `last_ball`, `boundaries_count`, `sixes_count`, `extras_count`, `wickets_fallen`, `current_bowler`, `current_batters`, `batter_stats`, `bowler_stats`, `partnership`, `required_runs`, `players`, `all_rounder`. The LLM only classifies a question or phrases facts that were already computed. It never supplies a statistic. Questions about the future, predictions, opinions or other matches are refused.

**Commentary.** The prompt contains one ball's data and the score after it. The output must be a single line and every number in it must exist in the input, otherwise a deterministic template is used. The feed labels each line **AI** or **Auto**, and `GET /api/ai/status` exposes call and fallback counters. To fit free-tier LLM limits, the LLM is called for fours, sixes, wickets, extras and every 5th ball; every other ball gets the template, so every ball still has one line.

## 7. Chat and moderation

Chat requires auth. A sliding window allows 5 messages per 10 s per user (429 with `Retry-After`). Moderation runs a local blocklist with leetspeak and spacing normalisation, then an LLM classifier returning strict JSON. Abuse returns 422 and nothing is stored or broadcast. If the LLM fails, the local result is used and the failure is logged. Text is trimmed, capped at 280 characters and escaped on render.

## 8. Security

bcrypt cost 12; JWT HS256, 7 days; the role is never read from signup input and the admin is seeded from environment variables; zod validation on every input; parameterised SQL only; helmet with `script-src 'self'`; rate limits on auth and chat; secrets only in environment variables; database failures return `503 DATABASE_UNAVAILABLE` with the stack logged server-side.

## 9. Scaling to multiple instances (G1)

```mermaid
flowchart LR
  subgraph A["Instance A (holds simulator lock)"]
    SA[Simulator] --> PA[PubSub] --> HA[Hub A]
  end
  subgraph B["Instance B"]
    PB[PubSub] --> HB[Hub B]
  end
  PG[(Postgres<br/>advisory lock + balls)]
  RD[(Redis channel match:demo)]
  SA -->|insert| PG
  PA -->|PUBLISH| RD
  RD -->|SUBSCRIBE| PB
  RD -->|SUBSCRIBE| PA
  HA --> FA((Fans on A))
  HB --> FB((Fans on B))
```

A Postgres session-level advisory lock picks the one instance that simulates, which is why the Supabase **session** pooler (port 5432) is required. With `REDIS_URL` set, each instance subscribes to `match:<id>` and fans out to its own sockets. Replay reads Postgres, so a fan on instance B still recovers balls produced by instance A. **Status:** Done — verified via `npm run test:g1 --prefix server` (2 instances on `:3001` & `:3002`, 25 WS clients each, 14 settled balls, 0 missed, 0 duplicates). The live service runs one instance with in-memory pub/sub unless `REDIS_URL` is configured.

## 10. What breaks first at 100,000 fans

| Order | Bottleneck | Why | Fix |
|---|---|---|---|
| 1 | Sockets per Node process | File descriptors and per-connection memory. One process handles tens of thousands, not 100k. | Horizontal scale behind a load balancer, raise `ulimit -n`, disable `perMessageDeflate` |
| 2 | Fan-out CPU | Every ball is written to every local socket. Serialising once avoids 100k `JSON.stringify` calls, but the writes remain. | Serialise once (done), shard fans across N instances |
| 3 | Cross-instance delivery | Every instance must see every ball | Redis pub/sub: one publish, N subscribers (G1) |
| 4 | Reconnect storms | 100k clients reconnect and replay from Postgres at once | Cap replay size and fall back to a snapshot, jittered backoff (done), cache the last N balls in memory or Redis, CDN-cache `balls?since` |
| 5 | Database writes | Ball writes are trivial (1 per 2.5 s). Chat and prediction settlement are the real amplification. | Batch chat inserts, queue settlement, async persistence through a stream |
| 6 | Slow consumers | One slow phone grows its send buffer | Skip or close on large `bufferedAmount` (done), send a snapshot on resync |
| 7 | LLM limits | Free-tier quotas, and chat moderation scales with chat volume | Key-event-only calls (done), queue with concurrency and timeouts (done), cache classifications, local moderation first |
| 8 | `/scoreboard` herd | 100k clients re-syncing | Cache per `lastSeq` for 1 s at the edge, re-sync only on gaps |

## 11. Trade-offs

- **One service for API, WebSocket and client:** one live link and no CORS, but they scale together.
- **Plain SQL migrations, no ORM:** fewer moving parts and easy to explain, but more manual SQL.
- **Postgres as the replay source:** simple and consistent, but replay load grows during reconnect storms.
- **Advisory-lock single writer:** no duplicate simulators, but it needs session-level locks.
- **Deterministic fallbacks everywhere:** AI failure never breaks the feed, but some lines read as templates (labelled Auto).
- **Pruning old balls:** keeps the free database small; `seq` never resets, so `since` still works.
- **Migrated off a free database that hit its quota** and added a clean 503 path for database outages.

## 12. Measurements

| Check | Command | Result |
|---|---|---|
| Unit and contract tests | `npm test` | 61 passed across 14 files (including `ballsRepository.pg.test.ts` on Postgres 16) |
| Two instances over Redis | `npm run test:g1 --prefix server` | 2 instances (`:3001`, `:3002`), 25 WS clients each, 14 settled balls, 0 missed, 0 duplicates (`:3001` p50=1 ms / p95=2 ms / max=3 ms; `:3002` cross-region Upstash p50=1454 ms / p95=4334 ms / max=4335 ms) |
