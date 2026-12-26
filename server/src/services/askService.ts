import type { Pool } from 'pg';
import {
  ALLOWED_INTENT_TYPES,
  UNSUPPORTED_REFUSAL,
  computeFactsAndTemplateAnswer,
  isExplicitlyUnsupportedQuestion,
  routeQuestionIntent,
  verifyGroundedNumbers,
  type AskIntent,
} from '../domain/groundedAi';
import { computeScoreboard } from '../domain/scoreboard';
import { AppError } from '../errors';
import { getAskHistory, insertAskHistory } from '../repositories/askRepository';
import { getCurrentInningsBalls } from '../repositories/ballsRepository';
import { findMatchById } from '../repositories/matchesRepository';
import type { CommentarySource } from '../shared/types';
import type { AiStatusTracker } from './aiStatus';
import type { LlmClient } from './llmClient';

const ASK_TIMEOUT_MS = 3000;

export function createAskService(
  pool: Pool,
  llmClient: LlmClient,
  askModel = 'llama-3.3-70b-versatile',
  aiStatus?: AiStatusTracker,
) {
  async function llmClassifyIntent(question: string): Promise<AskIntent> {
    const prompt =
      `Classify the cricket question into ONE intent from: ${ALLOWED_INTENT_TYPES.join(', ')}. ` +
      `Return ONLY strict JSON: {"intent":"<intent>"}. Question: ${JSON.stringify(question)}`;
    try {
      const raw = await llmClient.generateText(prompt, {
        timeoutMs: ASK_TIMEOUT_MS,
        model: askModel,
        responseFormatJson: true,
      });
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return { type: 'unsupported' };
      const parsed = JSON.parse(match[0]) as { intent?: string; type?: string; name?: string };
      const chosen = parsed.intent ?? parsed.type;
      if (!chosen || !ALLOWED_INTENT_TYPES.includes(chosen as AskIntent['type'])) {
        return { type: 'unsupported' };
      }
      if (chosen === 'batter_stats' || chosen === 'bowler_stats') {
        return parsed.name ? { type: chosen, name: parsed.name } : { type: 'unsupported' };
      }
      return { type: chosen as Exclude<AskIntent['type'], 'batter_stats' | 'bowler_stats'> };
    } catch {
      return { type: 'unsupported' };
    }
  }

  return {
    async ask(
      matchId: string,
      question: string,
      context: { userId?: number | null; sessionId?: string } = {},
    ): Promise<{ answer: string; source: CommentarySource }> {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }

      const { balls, innings1Balls } = await getCurrentInningsBalls(pool, matchId);
      const board = computeScoreboard([...innings1Balls, ...balls]);

      let intent: AskIntent;
      if (isExplicitlyUnsupportedQuestion(question)) {
        intent = { type: 'unsupported' };
      } else {
        intent = routeQuestionIntent(question, board);
        if (intent.type === 'unsupported') {
          intent = await llmClassifyIntent(question);
        }
      }

      const computed = computeFactsAndTemplateAnswer(intent, balls, innings1Balls);
      let answer = UNSUPPORTED_REFUSAL;
      let source: CommentarySource = 'template';

      if (computed) {
        answer = computed.templateAnswer;
        const prompt =
          `Answer the user's question in one concise sentence using ONLY these verified match facts. ` +
          `Do not add any numbers or names not in the facts.\nFacts: ${JSON.stringify(computed.facts)}\nQuestion: ${JSON.stringify(question)}`;

        try {
          const candidate = await llmClient.generateText(prompt, {
            timeoutMs: ASK_TIMEOUT_MS,
            model: askModel,
          });
          const trimmed = candidate.trim();
          if (trimmed && verifyGroundedNumbers(trimmed, computed.facts)) {
            aiStatus?.recordLlmSuccess();
            answer = trimmed;
            source = 'llm';
          } else {
            aiStatus?.recordFallback('Ungrounded Ask output rejected');
          }
        } catch (err) {
          aiStatus?.recordFallback(err instanceof Error ? err.message : 'LLM Ask failed');
        }
      }

      await insertAskHistory(pool, {
        matchId,
        userId: context.userId ?? null,
        sessionId: context.sessionId ?? 'anon',
        question,
        answer,
        source,
      });

      return { answer, source };
    },

    async getHistory(params: {
      matchId: string;
      userId: number | null;
      sessionId: string;
      limit: number;
    }) {
      const match = await findMatchById(pool, params.matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${params.matchId}' not found`);
      }
      return getAskHistory(pool, params);
    },
  };
}

export type AskService = ReturnType<typeof createAskService>;
