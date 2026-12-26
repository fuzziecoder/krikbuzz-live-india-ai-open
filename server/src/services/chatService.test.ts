import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createInMemoryPool } from '../test/inMemoryPg';
import type { LlmClient } from './llmClient';

const TEST_SECRET = 'test-jwt-secret';

describe('fan chat endpoint', () => {
  it('enforces auth (401), local/obfuscated/LLM moderation (422), fallback on LLM failure, and 5/10s rate limit (429)', async () => {
    const pool = createInMemoryPool();
    const broadcasts: Array<{ type: string; text?: string }> = [];
    const fakeLlm: LlmClient = {
      generateText: async (prompt) => {
        if (prompt.includes('toxic_llm_trigger')) {
          return '{"abusive":true,"reason":"toxic"}';
        }
        if (prompt.includes('llm_timeout_trigger')) {
          throw new Error('timeout');
        }
        return '{"abusive":false,"reason":"ok"}';
      },
    };

    const app = createApp({
      pool,
      jwtSecret: TEST_SECRET,
      llmClient: fakeLlm,
      broadcaster: {
        broadcast: async (_m, msg) => {
          broadcasts.push(msg as { type: string; text?: string });
        },
      },
    });

    const noAuth = await request(app).post('/api/matches/demo/chat').send({ text: 'Hello!' });
    expect(noAuth.status).toBe(401);

    const signup = await request(app)
      .post('/api/auth/signup')
      .send({ email: 'chat@example.com', password: 'password123', name: 'Chatter' });
    const token = signup.body.token as string;

    // Obfuscated leetspeak abuse -> 422, not broadcast
    const leetAbuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'You are sh1t!' });
    expect(leetAbuse.status).toBe(422);

    // LLM-flagged abuse -> 422
    const llmAbuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'toxic_llm_trigger' });
    expect(llmAbuse.status).toBe(422);
    expect(broadcasts).toHaveLength(0);

    // Fresh user for 5-messages-per-10s rate limit check
    const signup2 = await request(app)
      .post('/api/auth/signup')
      .send({ email: 'chat2@example.com', password: 'password123', name: 'Chatter2' });
    const token2 = signup2.body.token as string;

    // 5 clean messages (including one where LLM throws and falls back to local) -> 201
    for (let i = 1; i <= 5; i++) {
      const text = i === 1 ? 'llm_timeout_trigger Go India!' : `Great shot #${i}!`;
      const ok = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token2}`)
        .send({ text });
      expect(ok.status).toBe(201);
      expect(ok.body.message.type).toBe('chat');
    }
    expect(broadcasts).toHaveLength(5);

    // 6th message within 10s -> 429 with Retry-After
    const limited = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token2}`)
      .send({ text: 'Message 6' });
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();

    // Public GET /api/matches/:id/chat returns stored messages oldest to newest
    const histRes = await request(app).get('/api/matches/demo/chat?limit=50');
    expect(histRes.status).toBe(200);
    expect(histRes.body.messages).toHaveLength(5);
    expect(histRes.body.messages[0]).toMatchObject({
      userName: 'Chatter2',
      text: 'llm_timeout_trigger Go India!',
    });
    expect(histRes.body.messages[4].text).toBe('Great shot #5!');

    const unknownRes = await request(app).get('/api/matches/unknown-match/chat?limit=50');
    expect(unknownRes.status).toBe(404);
    expect(unknownRes.body.error.code).toBe('MATCH_NOT_FOUND');
  });
});
