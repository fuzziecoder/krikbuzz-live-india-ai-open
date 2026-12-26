import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import dotenv from '../server/node_modules/dotenv';
import WebSocket from '../server/node_modules/ws';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const MATCH_ID = process.env.MATCH_ID ?? 'demo';
const CLIENTS_PER_INSTANCE = 25;
const DURATION_MS = Number(process.env.G1_DURATION_MS ?? 40_000);
const DRAIN_BUFFER_MS = 3_500;
const PORTS = [3001, 3002] as const;

interface PubSubStatusBody {
  mode: 'redis' | 'memory';
  instanceId: string;
  connected: boolean;
  published: number;
  received: number;
}

interface InstanceStats {
  port: number;
  latencies: number[];
  clientSeqs: Array<Set<number>>;
  seqBroadcastTimes: Map<number, number>;
  duplicateCount: number;
  lockAcquired: boolean;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function waitForHealthAndRedis(port: number, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const [healthRes, pubsubRes] = await Promise.all([
        fetch(`http://localhost:${port}/api/health`),
        fetch(`http://localhost:${port}/api/pubsub/status`),
      ]);
      if (healthRes.ok && pubsubRes.ok) {
        const health = (await healthRes.json()) as { status?: string };
        const pubsub = (await pubsubRes.json()) as PubSubStatusBody;
        if (health.status === 'ok' && pubsub.mode === 'redis' && pubsub.connected) {
          return;
        }
      }
    } catch {
      // Server still booting or connecting to Redis
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Instance on port ${port} did not become healthy+redis within ${timeoutMs}ms`);
}

async function fetchHighestSeq(port: number): Promise<number> {
  const res = await fetch(`http://localhost:${port}/api/matches/${encodeURIComponent(MATCH_ID)}/scoreboard`);
  if (!res.ok) {
    throw new Error(`Failed to fetch scoreboard from port ${port}: ${res.status}`);
  }
  const body = (await res.json()) as { scoreboard: { lastSeq?: number } };
  return body.scoreboard.lastSeq ?? 0;
}

function startInstance(port: number, stats: InstanceStats): ChildProcess {
  const serverDir = path.resolve(__dirname, '../server');
  const distEntry = path.join(serverDir, 'dist/server.js');
  const child = spawn(process.execPath, [distEntry], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout?.on('data', (chunk: Buffer) => {
    const text = chunk.toString();
    if (text.includes('Acquired simulator advisory lock')) {
      stats.lockAcquired = true;
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString();
    if (text.includes('Error')) {
      console.error(`[port ${port} stderr] ${text.trim()}`);
    }
  });

  return child;
}

function connectClientsForInstance(
  port: number,
  since: number,
  stats: InstanceStats,
): Promise<WebSocket[]> {
  const sockets: WebSocket[] = [];
  const connections = Array.from({ length: CLIENTS_PER_INSTANCE }, (_, i) => {
    const seen = new Set<number>();
    stats.clientSeqs[i] = seen;

    return new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`);
      sockets.push(ws);

      ws.once('open', () => resolve(ws));
      ws.once('error', (err) => reject(err));

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            seq?: number;
            broadcastAt?: number;
          };
          if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > since) {
            if (seen.has(msg.seq)) {
              stats.duplicateCount += 1;
            } else {
              seen.add(msg.seq);
            }
            if (typeof msg.broadcastAt === 'number') {
              if (!stats.seqBroadcastTimes.has(msg.seq)) {
                stats.seqBroadcastTimes.set(msg.seq, msg.broadcastAt);
              }
              const latency = Date.now() - msg.broadcastAt;
              if (latency >= 0) {
                stats.latencies.push(latency);
              }
            }
          }
        } catch {
          // Ignore non-JSON frames
        }
      });
    });
  });

  return Promise.all(connections).then(() => sockets);
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set');
  }
  if (!process.env.REDIS_URL) {
    throw new Error('REDIS_URL must be set for G1 two-instance test');
  }

  const children: ChildProcess[] = [];
  const allSockets: WebSocket[] = [];
  const statsMap = new Map<number, InstanceStats>(
    PORTS.map((port) => [
      port,
      {
        port,
        latencies: [],
        clientSeqs: [],
        seqBroadcastTimes: new Map<number, number>(),
        duplicateCount: 0,
        lockAcquired: false,
      },
    ]),
  );

  try {
    for (const port of PORTS) {
      children.push(startInstance(port, statsMap.get(port)!));
    }

    await Promise.all(PORTS.map((p) => waitForHealthAndRedis(p)));
    const initialSeq = await fetchHighestSeq(PORTS[0]);

    console.log(
      `Both instances healthy (mode=redis) on ports ${PORTS.join(', ')}. Connecting ${CLIENTS_PER_INSTANCE} WS clients per instance from since=${initialSeq}...`,
    );

    const socketGroups = await Promise.all(
      PORTS.map((port) => connectClientsForInstance(port, initialSeq, statsMap.get(port)!)),
    );
    for (const group of socketGroups) {
      allSockets.push(...group);
    }

    await new Promise((r) => setTimeout(r, DURATION_MS));
    const endCutoff = Date.now() - DRAIN_BUFFER_MS;

    // Collect settled seqs (broadcast before the final drain window so in-flight Redis msgs aren't miscounted)
    const settledSeqs = new Set<number>();
    for (const stats of statsMap.values()) {
      for (const [seq, broadcastAt] of stats.seqBroadcastTimes.entries()) {
        if (broadcastAt <= endCutoff) {
          settledSeqs.add(seq);
        }
      }
    }

    const sortedSettled = Array.from(settledSeqs).sort((a, b) => a - b);
    const minSeq = sortedSettled[0] ?? 0;
    const maxSeq = sortedSettled[sortedSettled.length - 1] ?? 0;
    const expectedCount = sortedSettled.length > 0 ? maxSeq - minSeq + 1 : 0;

    let anyFailure = expectedCount === 0;
    let lockHolderPort: number | null = null;

    for (const port of PORTS) {
      const stats = statsMap.get(port)!;
      const pubsubRes = await fetch(`http://localhost:${port}/api/pubsub/status`);
      const pubsubStatus = (await pubsubRes.json()) as PubSubStatusBody;

      if (stats.lockAcquired || pubsubStatus.published > 0) {
        lockHolderPort = port;
      }

      let missedTotal = 0;
      let totalReceived = 0;
      for (const clientSet of stats.clientSeqs) {
        totalReceived += clientSet.size;
        if (expectedCount > 0) {
          for (let seq = minSeq; seq <= maxSeq; seq += 1) {
            if (!clientSet.has(seq)) {
              missedTotal += 1;
            }
          }
        }
      }

      const p50 = percentile(stats.latencies, 50);
      const p95 = percentile(stats.latencies, 95);
      const maxLat = stats.latencies.length > 0 ? Math.max(...stats.latencies) : 0;

      console.log(
        `Instance :${port} | mode=${pubsubStatus.mode} | published=${pubsubStatus.published} | received=${pubsubStatus.received} | wsDeliveries=${totalReceived} | missed=${missedTotal} | duplicates=${stats.duplicateCount} | latency(ms) p50=${p50} p95=${p95} max=${maxLat}`,
      );

      if (missedTotal > 0 || stats.duplicateCount > 0 || totalReceived === 0) {
        anyFailure = true;
      }
    }

    console.log(
      `Simulator advisory lock holder: port ${lockHolderPort ?? 'unknown'} | settledBalls=${sortedSettled.length} (seq ${minSeq}..${maxSeq})`,
    );

    if (anyFailure) {
      process.exitCode = 1;
    }
  } finally {
    for (const ws of allSockets) {
      try {
        ws.terminate();
      } catch {
        // Ignore
      }
    }
    for (const child of children) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
  }
}

main().catch((err) => {
  console.error('G1 two-instance test failed:', err);
  process.exit(1);
});
