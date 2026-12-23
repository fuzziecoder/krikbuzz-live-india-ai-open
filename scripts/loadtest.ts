import WebSocket from '../server/node_modules/ws';

const HTTP_BASE_URL = process.env.HTTP_URL ?? 'http://localhost:3000';
const WS_BASE_URL = process.env.WS_URL ?? 'ws://localhost:3000/ws';
const MATCH_ID = process.env.MATCH_ID ?? 'demo';
const CLIENT_COUNT = Number(process.env.CLIENTS ?? 50);
const DURATION_MS = Number(process.env.DURATION_MS ?? 12_000);
const RECONNECT_CHURN_COUNT = Math.min(10, Math.floor(CLIENT_COUNT / 5));

interface ClientTracker {
  id: number;
  ws: WebSocket | null;
  connectionSeqs: Set<number>;
  allSeenSeqs: Set<number>;
  singleConnDuplicates: number;
  crossReconnectDuplicates: number;
  lastSeq: number;
}

async function fetchHighestSeq(): Promise<number> {
  const res = await fetch(`${HTTP_BASE_URL}/api/matches/${encodeURIComponent(MATCH_ID)}/balls?since=0`);
  if (!res.ok) {
    throw new Error(`Failed to fetch balls: ${res.status}`);
  }
  const body = (await res.json()) as { balls: Array<{ seq: number }> };
  if (body.balls.length === 0) return 0;
  return body.balls[body.balls.length - 1].seq;
}

function connectClient(
  tracker: ClientTracker,
  since: number,
  initialHighestSeq: number,
  latencies: number[],
): Promise<void> {
  tracker.connectionSeqs = new Set<number>();

  return new Promise((resolve, reject) => {
    const url = `${WS_BASE_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
    const ws = new WebSocket(url);
    tracker.ws = ws;

    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          seq?: number;
          broadcastAt?: number;
          created_at?: string;
        };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          if (tracker.connectionSeqs.has(msg.seq)) {
            tracker.singleConnDuplicates += 1;
          } else {
            tracker.connectionSeqs.add(msg.seq);
            if (tracker.allSeenSeqs.has(msg.seq)) {
              tracker.crossReconnectDuplicates += 1;
            }
          }
          tracker.allSeenSeqs.add(msg.seq);

          if (msg.seq > tracker.lastSeq) {
            tracker.lastSeq = msg.seq;
          }

          // Only measure latency for live balls (never replayed balls)
          if (msg.seq > initialHighestSeq) {
            const sentAt =
              typeof msg.broadcastAt === 'number'
                ? msg.broadcastAt
                : msg.created_at
                  ? Date.parse(msg.created_at)
                  : NaN;
            const latency = Date.now() - sentAt;
            if (!Number.isNaN(latency) && latency >= 0) {
              latencies.push(latency);
            }
          }
        }
      } catch {
        // Ignore non-JSON frames
      }
    });
  });
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  const initialHighestSeq = await fetchHighestSeq();
  const latencies: number[] = [];
  const trackers: ClientTracker[] = Array.from({ length: CLIENT_COUNT }, (_, id) => ({
    id,
    ws: null,
    connectionSeqs: new Set<number>(),
    allSeenSeqs: new Set<number>(),
    singleConnDuplicates: 0,
    crossReconnectDuplicates: 0,
    lastSeq: initialHighestSeq,
  }));

  console.log(
    `Connecting ${CLIENT_COUNT} WS clients to ${WS_BASE_URL}?matchId=${MATCH_ID}&since=${initialHighestSeq}...`,
  );
  await Promise.all(
    trackers.map((t) => connectClient(t, initialHighestSeq, initialHighestSeq, latencies)),
  );
  console.log(`All ${CLIENT_COUNT} clients connected. Running for ${DURATION_MS}ms...`);

  // Mid-run churn: kill and reconnect a subset of clients using ?since=<lastSeq>
  setTimeout(() => {
    void (async () => {
      const churnTargets = trackers.slice(0, RECONNECT_CHURN_COUNT);
      console.log(`Killing and reconnecting ${churnTargets.length} clients mid-run...`);
      for (const t of churnTargets) {
        t.ws?.terminate();
      }
      await new Promise((r) => setTimeout(r, 500));
      await Promise.all(
        churnTargets.map((t) => connectClient(t, t.lastSeq, initialHighestSeq, latencies)),
      );
      console.log('Reconnected churned clients.');
    })();
  }, Math.floor(DURATION_MS / 2));

  await new Promise((r) => setTimeout(r, DURATION_MS));

  for (const t of trackers) {
    t.ws?.close();
  }

  const maxSeq = Math.max(initialHighestSeq, ...trackers.map((t) => t.lastSeq));
  let singleConnDuplicates = 0;
  let crossReconnectDuplicates = 0;
  let totalMissed = 0;

  for (const t of trackers) {
    singleConnDuplicates += t.singleConnDuplicates;
    crossReconnectDuplicates += t.crossReconnectDuplicates;
    for (let s = initialHighestSeq + 1; s <= maxSeq; s++) {
      if (!t.allSeenSeqs.has(s)) {
        totalMissed += 1;
      }
    }
  }

  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const maxLatency = latencies.length > 0 ? Math.max(...latencies) : 0;

  console.log('--- Load Test Summary ---');
  console.log(`Clients: ${CLIENT_COUNT} (reconnected: ${RECONNECT_CHURN_COUNT})`);
  console.log(`Start seq: ${initialHighestSeq}, Highest seq observed: ${maxSeq}`);
  console.log(`Live latency samples: ${latencies.length}, p50: ${p50}ms, p95: ${p95}ms, max: ${maxLatency}ms`);
  console.log(`Missed seqs: ${totalMissed}`);
  console.log(`Duplicates on a single connection: ${singleConnDuplicates}`);
  console.log(`Duplicates across reconnects: ${crossReconnectDuplicates}`);

  if (totalMissed > 0 || singleConnDuplicates > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
