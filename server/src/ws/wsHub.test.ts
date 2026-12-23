import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { InMemoryPubSub } from '../pubsub/pubsub';
import { insertBall, type NewBallInput } from '../repositories/ballsRepository';
import type { Ball } from '../shared/types';
import { createInMemoryPool } from '../test/inMemoryPg';
import { attachSocketWithReplay, type SocketSubscriptionState } from './reconnectReplay';
import { WsHub } from './wsHub';

function makeBallInput(overrides: Partial<NewBallInput> = {}): NewBallInput {
  return {
    innings: 1,
    over_num: 0,
    ball_in_over: 1,
    batter: 'Rohit',
    non_striker: 'Gill',
    bowler: 'Starc',
    runs_bat: 1,
    runs_extras: 0,
    extra_type: null,
    is_wicket: false,
    wicket_kind: null,
    dismissed_batter: null,
    commentary: null,
    ...overrides,
  };
}

describe('attachSocketWithReplay & WsHub', () => {
  const servers: http.Server[] = [];
  const hubs: WsHub[] = [];

  afterEach(async () => {
    for (const hub of hubs) {
      await hub.close();
    }
    hubs.length = 0;
    for (const srv of servers) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    servers.length = 0;
  });

  it('replays missed balls in order and deduplicates live balls arriving during replay', async () => {
    const sent: string[] = [];
    const subState: SocketSubscriptionState = { mode: 'buffering', buffer: [] };
    const fakeSocket = {
      readyState: 1,
      send: (data: string) => sent.push(data),
    };

    const makeBall = (seq: number): Ball => ({
      match_id: 'demo',
      seq,
      ...makeBallInput({ runs_bat: seq }),
    });

    await attachSocketWithReplay({
      socket: fakeSocket,
      openReadyState: 1,
      since: 1,
      registerBuffering: () => subState,
      fetchBallsSince: async () => {
        // Simulate live balls seq=3 (overlap!) and seq=4 arriving while DB query is in flight
        subState.buffer.push({
          seq: 3,
          payload: JSON.stringify({ type: 'ball', ...makeBall(3) }),
        });
        subState.buffer.push({
          seq: 4,
          payload: JSON.stringify({ type: 'ball', ...makeBall(4) }),
        });
        return [makeBall(2), makeBall(3)];
      },
    });

    expect(subState.mode).toBe('live');
    const seqs = sent.map((raw) => (JSON.parse(raw) as { seq: number }).seq);
    expect(seqs).toEqual([2, 3, 4]);
  });

  it('closes unknown match connections with code 4004', async () => {
    const pool = createInMemoryPool();
    const pubsub = new InMemoryPubSub();
    const hub = new WsHub(pool, pubsub);
    hubs.push(hub);

    const server = http.createServer();
    servers.push(server);
    hub.attachServer(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };

    const closeResult = await new Promise<{ code: number; reason: string }>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?matchId=does-not-exist&since=0`);
      ws.on('close', (code, reason) => {
        resolve({ code, reason: reason.toString() });
      });
    });

    expect(closeResult.code).toBe(4004);
    expect(closeResult.reason).toBe('Unknown match');
  });

  it('streams replayed balls and live broadcasts in order over real WebSocket', async () => {
    const pool = createInMemoryPool();
    const pubsub = new InMemoryPubSub();
    const hub = new WsHub(pool, pubsub);
    hubs.push(hub);

    await insertBall(pool, 'demo', makeBallInput({ runs_bat: 1 }));
    await insertBall(pool, 'demo', makeBallInput({ runs_bat: 4 }));

    const server = http.createServer();
    servers.push(server);
    hub.attachServer(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };

    const receivedSeqs: number[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?matchId=demo&since=1`);

    await new Promise<void>((resolve) => {
      ws.on('message', (data) => {
        const msg = JSON.parse(data.toString()) as { type: string; seq: number };
        if (msg.type === 'ball') {
          receivedSeqs.push(msg.seq);
          if (receivedSeqs.length === 1) {
            // Replay of seq 2 received; now broadcast live seq 3
            void insertBall(pool, 'demo', makeBallInput({ runs_bat: 6 })).then((b) =>
              hub.broadcastBall(b),
            );
          } else if (receivedSeqs.length === 2) {
            resolve();
          }
        }
      });
    });

    ws.close();
    expect(receivedSeqs).toEqual([2, 3]);
  });
});
