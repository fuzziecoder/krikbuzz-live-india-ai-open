import type { Pool } from 'pg';
import {
  buildDeterministicCommentary,
  validateCommentaryOutput,
} from '../domain/groundedAi';
import { computeScoreboard } from '../domain/scoreboard';
import { logger } from '../logger';
import { getCurrentInningsBalls, updateBallCommentary } from '../repositories/ballsRepository';
import type { Ball, CommentarySource, WsServerMessage } from '../shared/types';
import type { AiStatusTracker } from './aiStatus';
import type { LlmClient } from './llmClient';

export interface CommentaryBroadcaster {
  broadcast(matchId: string, message: WsServerMessage): Promise<void>;
}

export interface CommentaryQueueOptions {
  model?: string;
  hasConnectedClients?: (matchId: string) => boolean;
  aiStatus?: AiStatusTracker;
}

const JOB_TIMEOUT_MS = 3000;
const MAX_CONCURRENCY = 2;

export function isNotableBall(ball: Ball): boolean {
  return (
    ball.runs_bat === 4 ||
    ball.runs_bat === 6 ||
    ball.is_wicket ||
    ball.extra_type !== null ||
    ball.runs_extras > 0 ||
    ball.seq % 5 === 0
  );
}

export class CommentaryQueue {
  private readonly pool: Pool;
  private readonly llmClient: LlmClient;
  private readonly broadcaster?: CommentaryBroadcaster;
  private readonly model: string;
  private readonly hasConnectedClients: (matchId: string) => boolean;
  private readonly aiStatus?: AiStatusTracker;
  private readonly queue: Ball[] = [];
  private activeCount = 0;

  constructor(
    pool: Pool,
    llmClient: LlmClient,
    broadcaster?: CommentaryBroadcaster,
    options: CommentaryQueueOptions = {},
  ) {
    this.pool = pool;
    this.llmClient = llmClient;
    this.broadcaster = broadcaster;
    this.model = options.model ?? 'llama-3.1-8b-instant';
    this.hasConnectedClients = options.hasConnectedClients ?? (() => true);
    this.aiStatus = options.aiStatus;
  }

  public enqueue(ball: Ball): void {
    this.queue.push(ball);
    this.drain();
  }

  private drain(): void {
    while (this.activeCount < MAX_CONCURRENCY && this.queue.length > 0) {
      const ball = this.queue.shift()!;
      this.activeCount += 1;
      void this.processBall(ball)
        .catch((err) => {
          logger.error({ err, matchId: ball.match_id, seq: ball.seq }, 'Commentary job failed');
        })
        .finally(() => {
          this.activeCount -= 1;
          this.drain();
        });
    }
  }

  public async processBall(ball: Ball): Promise<string> {
    const { balls } = await getCurrentInningsBalls(this.pool, ball.match_id);
    const board = computeScoreboard(balls);
    let text = buildDeterministicCommentary(ball, board);
    let source: CommentarySource = 'template';

    const shouldCallLlm = isNotableBall(ball) && this.hasConnectedClients(ball.match_id);
    if (shouldCallLlm) {
      const facts = {
        ball: {
          seq: ball.seq,
          innings: ball.innings,
          over_num: ball.over_num,
          ball_in_over: ball.ball_in_over,
          batter: ball.batter,
          bowler: ball.bowler,
          runs_bat: ball.runs_bat,
          runs_extras: ball.runs_extras,
          extra_type: ball.extra_type,
          is_wicket: ball.is_wicket,
          wicket_kind: ball.wicket_kind,
        },
        score: {
          runs: board.runs,
          wickets: board.wickets,
          overs: board.overs,
        },
      };

      const prompt =
        `Write one sentence. Use only the facts given. Do not add names, numbers or events that are not in the data.\n` +
        `Facts: ${JSON.stringify(facts)}`;

      try {
        const candidate = await this.llmClient.generateText(prompt, {
          timeoutMs: JOB_TIMEOUT_MS,
          model: this.model,
        });
        if (validateCommentaryOutput(candidate, facts)) {
          text = candidate.trim();
          source = 'llm';
          this.aiStatus?.recordLlmSuccess();
        } else {
          this.aiStatus?.recordFallback('Ungrounded commentary output rejected');
          logger.warn({ seq: ball.seq }, 'Rejected ungrounded LLM commentary; using template');
        }
      } catch (err) {
        this.aiStatus?.recordFallback(err instanceof Error ? err.message : 'LLM commentary failed');
      }
    }

    await updateBallCommentary(this.pool, ball.match_id, ball.seq, text, source);
    if (this.broadcaster) {
      await this.broadcaster.broadcast(ball.match_id, {
        type: 'commentary',
        seq: ball.seq,
        text,
        source,
      });
    }
    return text;
  }
}
