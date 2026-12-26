import crypto from 'node:crypto';
import Redis, { type RedisOptions } from 'ioredis';
import { logger } from '../logger';

export type PubSubHandler = (payload: string) => void;

export interface PubSubStatus {
  mode: 'redis' | 'memory';
  instanceId: string;
  connected: boolean;
  published: number;
  received: number;
}

export interface PubSub {
  publish(matchId: string, payload: string): Promise<void>;
  subscribe(matchId: string, handler: PubSubHandler): Promise<() => Promise<void>>;
  close(): Promise<void>;
  getStatus(): PubSubStatus;
}

export interface RedisClientLike {
  on(event: 'ready' | 'close' | 'end', listener: () => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'message', listener: (channel: string, message: string) => void): this;
  publish(channel: string, message: string): Promise<number>;
  subscribe(...channels: string[]): Promise<unknown>;
  unsubscribe(...channels: string[]): Promise<unknown>;
  quit(): Promise<unknown>;
}

interface RedisEnvelope {
  instanceId: string;
  payload: string;
}

export class InMemoryPubSub implements PubSub {
  private readonly instanceId = crypto.randomUUID();
  private readonly listeners = new Map<string, Set<PubSubHandler>>();
  private published = 0;
  private received = 0;

  public async publish(matchId: string, payload: string): Promise<void> {
    this.published += 1;
    const handlers = this.listeners.get(matchId);
    if (!handlers) return;
    for (const handler of handlers) {
      this.received += 1;
      handler(payload);
    }
  }

  public async subscribe(matchId: string, handler: PubSubHandler): Promise<() => Promise<void>> {
    let handlers = this.listeners.get(matchId);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(matchId, handlers);
    }
    handlers.add(handler);

    return async () => {
      handlers?.delete(handler);
      if (handlers && handlers.size === 0) {
        this.listeners.delete(matchId);
      }
    };
  }

  public getStatus(): PubSubStatus {
    return {
      mode: 'memory',
      instanceId: this.instanceId,
      connected: true,
      published: this.published,
      received: this.received,
    };
  }

  public async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisPubSub implements PubSub {
  private readonly instanceId = crypto.randomUUID();
  private readonly pub: RedisClientLike;
  private readonly sub: RedisClientLike;
  private readonly handlers = new Map<string, Set<PubSubHandler>>();
  private pubReady = false;
  private subReady = false;
  private published = 0;
  private received = 0;
  private closing = false;

  constructor(
    redisUrl: string,
    clientFactory?: (url: string, options: RedisOptions) => RedisClientLike,
  ) {
    const options: RedisOptions = {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      retryStrategy: (times: number) => Math.min(times * 250, 5000),
      ...(redisUrl.startsWith('rediss://') ? { tls: { rejectUnauthorized: false } } : {}),
    };

    const makeClient =
      clientFactory ??
      ((url: string, opts: RedisOptions) => new Redis(url, opts) as unknown as RedisClientLike);

    this.pub = makeClient(redisUrl, options);
    this.sub = makeClient(redisUrl, options);

    this.pub.on('ready', () => {
      this.pubReady = true;
      logger.info({ instanceId: this.instanceId }, 'Redis pub connected');
    });

    this.sub.on('ready', () => {
      this.subReady = true;
      logger.info({ instanceId: this.instanceId }, 'Redis sub connected');
      void this.resubscribeAll();
    });

    this.pub.on('close', () => {
      if (this.pubReady && !this.closing) {
        logger.warn({ instanceId: this.instanceId }, 'Redis pub disconnected; using local fallback');
      }
      this.pubReady = false;
    });

    this.sub.on('close', () => {
      if (this.subReady && !this.closing) {
        logger.warn({ instanceId: this.instanceId }, 'Redis sub disconnected; using local fallback');
      }
      this.subReady = false;
    });

    this.pub.on('error', (err) => {
      logger.error({ err, instanceId: this.instanceId }, 'Redis pub error');
    });

    this.sub.on('error', (err) => {
      logger.error({ err, instanceId: this.instanceId }, 'Redis sub error');
    });

    this.sub.on('message', (channel, rawMessage) => {
      const matchId = channel.startsWith('match:') ? channel.slice('match:'.length) : channel;
      const set = this.handlers.get(matchId);
      if (!set || set.size === 0) return;

      let payload = rawMessage;
      try {
        const parsed = JSON.parse(rawMessage) as Partial<RedisEnvelope>;
        if (typeof parsed.instanceId === 'string' && typeof parsed.payload === 'string') {
          if (parsed.instanceId === this.instanceId) {
            return;
          }
          payload = parsed.payload;
        }
      } catch {
        // Non-envelope message; deliver raw string
      }

      this.received += 1;
      for (const handler of set) {
        handler(payload);
      }
    });
  }

  private async resubscribeAll(): Promise<void> {
    const channels = Array.from(this.handlers.keys()).map((id) => `match:${id}`);
    if (channels.length === 0) return;
    try {
      await this.sub.subscribe(...channels);
    } catch (err) {
      logger.warn({ err, channels }, 'Failed to resubscribe Redis channels');
    }
  }

  private fanOutLocal(matchId: string, payload: string): void {
    const set = this.handlers.get(matchId);
    if (!set) return;
    for (const handler of set) {
      handler(payload);
    }
  }

  public async publish(matchId: string, payload: string): Promise<void> {
    // Always deliver locally so local sockets never wait on or fail with Redis
    this.fanOutLocal(matchId, payload);

    if (!this.pubReady) {
      return;
    }

    const envelope: RedisEnvelope = {
      instanceId: this.instanceId,
      payload,
    };

    try {
      await this.pub.publish(`match:${matchId}`, JSON.stringify(envelope));
      this.published += 1;
    } catch (err) {
      logger.warn({ err, matchId }, 'Redis publish failed; local fan-out succeeded');
    }
  }

  public async subscribe(matchId: string, handler: PubSubHandler): Promise<() => Promise<void>> {
    const channel = `match:${matchId}`;
    let set = this.handlers.get(matchId);
    const isNewChannel = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.handlers.set(matchId, set);
    }
    set.add(handler);

    if (isNewChannel && this.subReady) {
      try {
        await this.sub.subscribe(channel);
      } catch (err) {
        logger.warn({ err, channel }, 'Redis subscribe failed; will retry on ready');
      }
    }

    return async () => {
      const current = this.handlers.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(matchId);
        if (this.subReady) {
          try {
            await this.sub.unsubscribe(channel);
          } catch (err) {
            logger.warn({ err, channel }, 'Redis unsubscribe failed');
          }
        }
      }
    };
  }

  public getStatus(): PubSubStatus {
    const connected = this.pubReady && this.subReady;
    return {
      mode: connected ? 'redis' : 'memory',
      instanceId: this.instanceId,
      connected,
      published: this.published,
      received: this.received,
    };
  }

  public async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export function createPubSub(redisUrl?: string): PubSub {
  if (redisUrl) {
    logger.info('Using RedisPubSub for WebSocket fan-out');
    return new RedisPubSub(redisUrl);
  }
  return new InMemoryPubSub();
}
