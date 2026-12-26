import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { RedisPubSub, type RedisClientLike } from './pubsub';

class FakeRedisClient extends EventEmitter implements RedisClientLike {
  public publishedMessages: Array<{ channel: string; message: string }> = [];
  public subscribedChannels: string[] = [];
  public shouldFailPublish = false;

  async publish(channel: string, message: string): Promise<number> {
    if (this.shouldFailPublish) {
      throw new Error('Redis publish failure');
    }
    this.publishedMessages.push({ channel, message });
    return 1;
  }

  async subscribe(...channels: string[]): Promise<unknown> {
    this.subscribedChannels.push(...channels);
    return channels.length;
  }

  async unsubscribe(...channels: string[]): Promise<unknown> {
    this.subscribedChannels = this.subscribedChannels.filter((c) => !channels.includes(c));
    return channels.length;
  }

  async quit(): Promise<unknown> {
    return 'OK';
  }
}

describe('RedisPubSub', () => {
  it('delivers messages from another instanceId, ignores own echo, and falls back on error', async () => {
    const clients: FakeRedisClient[] = [];
    const pubsub = new RedisPubSub('rediss://localhost:6379', () => {
      const client = new FakeRedisClient();
      clients.push(client);
      return client;
    });

    const [pubClient, subClient] = clients;
    expect(pubsub.getStatus().mode).toBe('memory');
    expect(pubsub.getStatus().connected).toBe(false);

    const received: string[] = [];
    await pubsub.subscribe('demo', (payload) => received.push(payload));

    // Simulate Redis becoming ready (triggers resubscribeAll)
    pubClient.emit('ready');
    subClient.emit('ready');
    await Promise.resolve();

    expect(pubsub.getStatus().mode).toBe('redis');
    expect(pubsub.getStatus().connected).toBe(true);
    expect(subClient.subscribedChannels).toContain('match:demo');

    // Local publish fans out once locally AND publishes envelope with own instanceId
    await pubsub.publish('demo', '{"seq":1}');
    expect(received).toEqual(['{"seq":1}']);
    expect(pubClient.publishedMessages).toHaveLength(1);

    // Echo of own instanceId from Redis is ignored (no duplicate delivery)
    subClient.emit('message', 'match:demo', pubClient.publishedMessages[0].message);
    expect(received).toEqual(['{"seq":1}']);
    expect(pubsub.getStatus().received).toBe(0);

    // Message from another instanceId IS delivered
    subClient.emit(
      'message',
      'match:demo',
      JSON.stringify({ instanceId: 'other-instance', payload: '{"seq":2}' }),
    );
    expect(received).toEqual(['{"seq":1}', '{"seq":2}']);
    expect(pubsub.getStatus().received).toBe(1);

    // Fallback when Redis errors/disconnects: still delivers locally without throwing
    pubClient.emit('error', new Error('connection reset'));
    pubClient.shouldFailPublish = true;
    pubClient.emit('close');

    expect(pubsub.getStatus().mode).toBe('memory');
    expect(pubsub.getStatus().connected).toBe(false);

    const publishSpy = vi.spyOn(pubClient, 'publish');
    await pubsub.publish('demo', '{"seq":3}');
    expect(received).toEqual(['{"seq":1}', '{"seq":2}', '{"seq":3}']);
    expect(publishSpy).not.toHaveBeenCalled();

    await pubsub.close();
  });
});
