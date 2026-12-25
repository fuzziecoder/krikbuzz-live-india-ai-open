import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { UNSUPPORTED_REFUSAL } from '../domain/groundedAi';
import { insertBall } from '../repositories/ballsRepository';
import { createInMemoryPool } from '../test/inMemoryPg';
import { CommentaryQueue } from './commentaryQueue';
import type { LlmClient } from './llmClient';

const TEST_SECRET = 'test-jwt-secret';

describe('grounded AI commentary and ask-the-match', () => {
  it('commentary queue rejects hallucinated numbers, falls back to template, and broadcasts commentary', async () => {
    const pool = createInMemoryPool();
    const events: Array<{ type: string; seq?: number; text?: string }> = [];

    const ball = await insertBall(pool, 'demo', {
      innings: 1,
      over_num: 0,
      ball_in_over: 1,
      batter: 'Rohit Sharma',
      non_striker: 'Shubman Gill',
      bowler: 'Mitchell Starc',
      runs_bat: 6,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    // Fake LLM injects hallucinated number "999" -> must be rejected and replaced by deterministic template
    const hallucinatingLlm: LlmClient = {
      generateText: async () => 'Rohit Sharma hits his 999th six!',
    };

    const queue = new CommentaryQueue(pool, hallucinatingLlm, {
      broadcast: async (_m, msg) => {
        events.push(msg as { type: string; seq?: number; text?: string });
      },
    });

    const text = await queue.processBall(ball);
    expect(text).toContain('Mitchell Starc to Rohit Sharma');
    expect(text).not.toContain('999');
    expect(events).toEqual([{ type: 'commentary', seq: 1, text, source: 'template' }]);
  });

  it('GET /api/ai/status reports provider, llmCalls, fallbacks, and lastError', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });
    const res = await request(app).get('/api/ai/status');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      provider: expect.stringMatching(/^(groq|gemini|none)$/),
      llmCalls: expect.any(Number),
      fallbacks: expect.any(Number),
    });
  });

  it('commentary queue skips LLM for non-notable balls or when no WS clients are connected', async () => {
    const pool = createInMemoryPool();
    let llmCalls = 0;
    const countingLlm: LlmClient = {
      generateText: async () => {
        llmCalls += 1;
        return 'Generated commentary';
      },
    };

    const dotBall = await insertBall(pool, 'demo', {
      innings: 1,
      over_num: 0,
      ball_in_over: 1,
      batter: 'Rohit Sharma',
      non_striker: 'Shubman Gill',
      bowler: 'Mitchell Starc',
      runs_bat: 0,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    const sixBall = await insertBall(pool, 'demo', {
      innings: 1,
      over_num: 0,
      ball_in_over: 2,
      batter: 'Rohit Sharma',
      non_striker: 'Shubman Gill',
      bowler: 'Mitchell Starc',
      runs_bat: 6,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    let connected = false;
    const queue = new CommentaryQueue(pool, countingLlm, undefined, {
      hasConnectedClients: () => connected,
    });

    await queue.processBall(dotBall);
    await queue.processBall(sixBall); // 0 connected clients -> skips LLM
    expect(llmCalls).toBe(0);

    connected = true;
    await queue.processBall(dotBall); // dot ball -> skips LLM even when connected
    expect(llmCalls).toBe(0);

    await queue.processBall(sixBall); // six + connected -> calls LLM
    expect(llmCalls).toBe(1);
  });

  it('POST /api/matches/:id/ask grounds answers in match data, rejects hallucinations, and refuses unsupported questions', async () => {
    const pool = createInMemoryPool();

    await insertBall(pool, 'demo', {
      innings: 1,
      over_num: 0,
      ball_in_over: 1,
      batter: 'Rohit Sharma',
      non_striker: 'Shubman Gill',
      bowler: 'Mitchell Starc',
      runs_bat: 4,
      runs_extras: 0,
      extra_type: null,
      is_wicket: false,
      wicket_kind: null,
      dismissed_batter: null,
      commentary: null,
    });

    // Fake LLM hallucinates "42" runs when actual top scorer has 4 -> must fall back to template with 4
    const hallucinatingLlm: LlmClient = {
      generateText: async () => 'Rohit Sharma is the top scorer with 42 runs.',
    };

    const app = createApp({ pool, jwtSecret: TEST_SECRET, llmClient: hallucinatingLlm });

    const topScorer = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'who is the top scorer?' });
    expect(topScorer.status).toBe(200);
    expect(topScorer.body.answer).toContain('Rohit Sharma');
    expect(topScorer.body.answer).toContain('4');
    expect(topScorer.body.answer).not.toContain('42');

    const willWin = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'who will win?' });
    expect(willWin.status).toBe(200);
    expect(willWin.body.answer).toBe(UNSUPPORTED_REFUSAL);

    const dhoniAvg = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: "what is Dhoni's average?" });
    expect(dhoniAvg.status).toBe(200);
    expect(dhoniAvg.body.answer).toBe(UNSUPPORTED_REFUSAL);
  });

  it('GET /api/matches/:id/scoreboard and Ask top scorer reflect only the current cycle and innings', async () => {
    const pool = createInMemoryPool();
    const app = createApp({ pool, jwtSecret: TEST_SECRET });

    // Cycle 1, Innings 1: Rohit scores 6
    await insertBall(pool, 'demo', {
      cycle: 1, innings: 1, over_num: 0, ball_in_over: 1,
      batter: 'Rohit Sharma', non_striker: 'Shubman Gill', bowler: 'Mitchell Starc',
      runs_bat: 6, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    // Cycle 1, Innings 2: Travis Head scores 4
    await insertBall(pool, 'demo', {
      cycle: 1, innings: 2, over_num: 0, ball_in_over: 1,
      batter: 'Travis Head', non_striker: 'Mitchell Marsh', bowler: 'Jasprit Bumrah',
      runs_bat: 4, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });
    // Cycle 2, Innings 1: Rohit scores 2
    await insertBall(pool, 'demo', {
      cycle: 2, innings: 1, over_num: 0, ball_in_over: 1,
      batter: 'Rohit Sharma', non_striker: 'Shubman Gill', bowler: 'Mitchell Starc',
      runs_bat: 2, runs_extras: 0, extra_type: null, is_wicket: false, wicket_kind: null, dismissed_batter: null, commentary: null,
    });

    const sbRes = await request(app).get('/api/matches/demo/scoreboard');
    expect(sbRes.status).toBe(200);
    expect(sbRes.body.scoreboard.cycle).toBe(2);
    expect(sbRes.body.scoreboard.innings).toBe(1);
    expect(sbRes.body.scoreboard.runs).toBe(2);

    const askRes = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer this innings?' });
    expect(askRes.status).toBe(200);
    expect(askRes.body.answer).toContain('Rohit Sharma');
    expect(askRes.body.answer).toContain('2 runs');
    expect(askRes.body.answer).toContain('in the current innings');
    expect(askRes.body.answer).not.toContain('8');
  });
});
