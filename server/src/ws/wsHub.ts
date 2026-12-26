import type { Server as HttpServer } from 'node:http';
import type { Pool } from 'pg';
import { WebSocket, WebSocketServer } from 'ws';
import { logger } from '../logger';
import type { PubSub } from '../pubsub/pubsub';
import { getBallsSince } from '../repositories/ballsRepository';
import { findMatchById } from '../repositories/matchesRepository';
import type { Ball, WsServerMessage } from '../shared/types';
import { attachSocketWithReplay, type SocketSubscriptionState } from './reconnectReplay';

const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_BUFFERED_BYTES = 256 * 1024;

interface ClientEntry extends SocketSubscriptionState {
  ws: WebSocket;
  isAlive: boolean;
}

export class WsHub {
  private readonly pool: Pool;
  private readonly pubsub: PubSub;
  private readonly rooms = new Map<string, Set<ClientEntry>>();
  private readonly unsubscribers = new Map<string, () => Promise<void>>();
  private readonly subscribing = new Map<string, Promise<() => Promise<void>>>();
  private wss: WebSocketServer | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(pool: Pool, pubsub: PubSub) {
    this.pool = pool;
    this.pubsub = pubsub;
  }

  public getClientCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  public async broadcastBall(ball: Ball): Promise<void> {
    const message: WsServerMessage = { type: 'ball', broadcastAt: Date.now(), ...ball };
    await this.broadcast(ball.match_id, message);
  }

  /** Serializes JSON once and publishes to PubSub for fan-out across instances. */
  public async broadcast(matchId: string, message: WsServerMessage): Promise<void> {
    const payload = JSON.stringify(message);
    await this.pubsub.publish(matchId, payload);
  }

  private fanOutToLocalSockets(matchId: string, payload: string): void {
    const clients = this.rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    let seq: number | undefined;
    try {
      const parsed = JSON.parse(payload) as { type?: string; seq?: number };
      if (parsed.type === 'ball' && typeof parsed.seq === 'number') {
        seq = parsed.seq;
      }
    } catch {
      // Non-ball or malformed payload; still deliver raw string
    }

    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        logger.warn({ matchId, bufferedAmount: client.ws.bufferedAmount }, 'Dropping slow WS client');
        client.ws.terminate();
        clients.delete(client);
        continue;
      }
      if (client.mode === 'buffering') {
        client.buffer.push({ payload, seq });
      } else {
        client.ws.send(payload);
      }
    }
  }

  public attachServer(server: HttpServer): WebSocketServer {
    const wss = new WebSocketServer({ server, path: '/ws' });
    this.wss = wss;

    wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url ?? '').catch((err) => {
        logger.error({ err }, 'Error handling WS connection');
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, 'Internal server error');
        }
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            clients.delete(client);
            continue;
          }
          client.isAlive = false;
          client.ws.ping();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);

    return wss;
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    const url = new URL(rawUrl, 'http://localhost');
    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    const sinceParam = url.searchParams.get('since') ?? '0';
    const since = Number(sinceParam);

    if (!matchId || !Number.isInteger(since) || since < 0) {
      ws.close(4000, 'Invalid matchId or since parameter');
      return;
    }

    const match = await findMatchById(this.pool, matchId);
    if (!match) {
      ws.close(4004, 'Unknown match');
      return;
    }

    const entry: ClientEntry = {
      ws,
      mode: 'buffering',
      buffer: [],
      isAlive: true,
    };

    ws.on('pong', () => {
      entry.isAlive = true;
    });

    ws.on('close', () => {
      const set = this.rooms.get(matchId);
      if (set) {
        set.delete(entry);
        if (set.size === 0) {
          this.rooms.delete(matchId);
          const unsub = this.unsubscribers.get(matchId);
          if (unsub) {
            this.unsubscribers.delete(matchId);
            void unsub();
          }
        }
      }
    });

    if (!this.unsubscribers.has(matchId)) {
      let pending = this.subscribing.get(matchId);
      if (!pending) {
        pending = this.pubsub
          .subscribe(matchId, (payload) => {
            this.fanOutToLocalSockets(matchId, payload);
          })
          .then((unsub) => {
            this.unsubscribers.set(matchId, unsub);
            this.subscribing.delete(matchId);
            return unsub;
          })
          .catch((err) => {
            this.subscribing.delete(matchId);
            throw err;
          });
        this.subscribing.set(matchId, pending);
      }
      await pending;
    }

    await attachSocketWithReplay({
      socket: ws,
      openReadyState: WebSocket.OPEN,
      since,
      fetchBallsSince: (s) => getBallsSince(this.pool, matchId, s),
      registerBuffering: () => {
        let set = this.rooms.get(matchId);
        if (!set) {
          set = new Set();
          this.rooms.set(matchId, set);
        }
        set.add(entry);
        return entry;
      },
    });
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const unsub of this.unsubscribers.values()) {
      await unsub();
    }
    this.unsubscribers.clear();
    for (const clients of this.rooms.values()) {
      for (const client of clients) {
        client.ws.terminate();
      }
    }
    this.rooms.clear();
    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
  }
}
