import Redis from 'ioredis';
import { logger } from '../logger';

export type PubSubHandler = (payload: string) => void;

export interface PubSub {
  publish(matchId: string, payload: string): Promise<void>;
  subscribe(matchId: string, handler: PubSubHandler): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export class InMemoryPubSub implements PubSub {
  private readonly listeners = new Map<string, Set<PubSubHandler>>();

  public async publish(matchId: string, payload: string): Promise<void> {
    const handlers = this.listeners.get(matchId);
    if (!handlers) return;
    for (const handler of handlers) {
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

  public async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisPubSub implements PubSub {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly handlers = new Map<string, Set<PubSubHandler>>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl);
    this.sub = new Redis(redisUrl);

    this.sub.on('message', (channel, message) => {
      const matchId = channel.startsWith('match:') ? channel.slice('match:'.length) : channel;
      const set = this.handlers.get(matchId);
      if (!set) return;
      for (const handler of set) {
        handler(message);
      }
    });

    this.pub.on('error', (err) => logger.error({ err }, 'Redis pub error'));
    this.sub.on('error', (err) => logger.error({ err }, 'Redis sub error'));
  }

  public async publish(matchId: string, payload: string): Promise<void> {
    await this.pub.publish(`match:${matchId}`, payload);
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

    if (isNewChannel) {
      await this.sub.subscribe(channel);
    }

    return async () => {
      const current = this.handlers.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(matchId);
        await this.sub.unsubscribe(channel);
      }
    };
  }

  public async close(): Promise<void> {
    await Promise.all([this.pub.quit(), this.sub.quit()]);
  }
}

export function createPubSub(redisUrl?: string): PubSub {
  if (redisUrl) {
    logger.info('Using RedisPubSub for WebSocket fan-out');
    return new RedisPubSub(redisUrl);
  }
  return new InMemoryPubSub();
}
