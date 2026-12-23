import WebSocket from '../server/node_modules/ws';

const WS_BASE_URL = process.env.WS_URL ?? 'ws://localhost:3000/ws';
const MATCH_ID = process.env.MATCH_ID ?? 'demo';
const CLIENT_COUNT = Number(process.env.CLIENTS ?? 50);
const DURATION_MS = Number(process.env.DURATION_MS ?? 15_000);
const RECONNECT_CHURN_COUNT = Math.min(10, Math.floor(CLIENT_COUNT / 5));

interface ClientTracker {
  id: number;
  ws: WebSocket | null;
  seqs: number[];
  duplicates: number;
  lastSeq: number;
}

function connectClient(tracker: ClientTracker, since: number, latencies: number[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = `${WS_BASE_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
    const ws = new WebSocket(url);
    tracker.ws = ws;

    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; seq?: number; created_at?: string };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          if (tracker.seqs.includes(msg.seq)) {
            tracker.duplicates += 1;
          } else {
            tracker.seqs.push(msg.seq);
          }
          if (msg.seq > tracker.lastSeq) {
            tracker.lastSeq = msg.seq;
          }
          if (msg.created_at) {
            const latency = Date.now() - Date.parse(msg.created_at);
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
  const latencies: number[] = [];
  const trackers: ClientTracker[] = Array.from({ length: CLIENT_COUNT }, (_, id) => ({
    id,
    ws: null,
    seqs: [],
    duplicates: 0,
    lastSeq: 0,
  }));

  console.log(`Connecting ${CLIENT_COUNT} WS clients to ${WS_BASE_URL}?matchId=${MATCH_ID}&since=0...`);
  await Promise.all(trackers.map((t) => connectClient(t, 0, latencies)));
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
      await Promise.all(churnTargets.map((t) => connectClient(t, t.lastSeq, latencies)));
      console.log('Reconnected churned clients.');
    })();
  }, Math.floor(DURATION_MS / 2));

  await new Promise((r) => setTimeout(r, DURATION_MS));

  for (const t of trackers) {
    t.ws?.close();
  }

  const maxSeq = Math.max(0, ...trackers.map((t) => t.lastSeq));
  let totalDuplicates = 0;
  let totalMissed = 0;

  for (const t of trackers) {
    totalDuplicates += t.duplicates;
    const minSeq = t.seqs.length > 0 ? Math.min(...t.seqs) : 1;
    for (let s = minSeq; s <= maxSeq; s++) {
      if (!t.seqs.includes(s)) {
        totalMissed += 1;
      }
    }
  }

  const p95 = percentile(latencies, 95);
  console.log('--- Load Test Summary ---');
  console.log(`Clients: ${CLIENT_COUNT} (reconnected: ${RECONNECT_CHURN_COUNT})`);
  console.log(`Highest seq observed: ${maxSeq}`);
  console.log(`Latency samples: ${latencies.length}, p95: ${p95}ms`);
  console.log(`Total missed seqs: ${totalMissed}`);
  console.log(`Total duplicate seqs: ${totalDuplicates}`);

  if (totalMissed > 0 || totalDuplicates > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
