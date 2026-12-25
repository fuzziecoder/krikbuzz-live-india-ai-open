import type { Pool } from 'pg';
import {
  ALLOWED_INTENT_TYPES,
  UNSUPPORTED_REFUSAL,
  computeFactsAndTemplateAnswer,
  routeQuestionIntent,
  verifyGroundedNumbers,
  type AskIntent,
} from '../domain/groundedAi';
import { computeScoreboard } from '../domain/scoreboard';
import { AppError } from '../errors';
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
  async function llmFallbackIntent(question: string): Promise<AskIntent> {
    const prompt =
      `Classify the cricket question into ONE intent from: ${ALLOWED_INTENT_TYPES.join(', ')}. ` +
      `Return JSON {"type":"<intent>","name":"<optional player name>"}. Question: ${JSON.stringify(question)}`;
    try {
      const raw = await llmClient.generateText(prompt, {
        timeoutMs: ASK_TIMEOUT_MS,
        model: askModel,
      });
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return { type: 'unsupported' };
      const parsed = JSON.parse(match[0]) as { type?: string; name?: string };
      if (!parsed.type || !ALLOWED_INTENT_TYPES.includes(parsed.type as AskIntent['type'])) {
        return { type: 'unsupported' };
      }
      if (parsed.type === 'batter_stats' || parsed.type === 'bowler_stats') {
        return parsed.name ? { type: parsed.type, name: parsed.name } : { type: 'unsupported' };
      }
      return { type: parsed.type as Exclude<AskIntent['type'], 'batter_stats' | 'bowler_stats'> };
    } catch {
      return { type: 'unsupported' };
    }
  }

  return {
    async ask(
      matchId: string,
      question: string,
    ): Promise<{ answer: string; source: CommentarySource }> {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }

      const { balls } = await getCurrentInningsBalls(pool, matchId);
      const board = computeScoreboard(balls);

      let intent = routeQuestionIntent(question, board);
      if (intent.type === 'unsupported') {
        intent = await llmFallbackIntent(question);
      }

      const computed = computeFactsAndTemplateAnswer(intent, balls);
      if (!computed) {
        return { answer: UNSUPPORTED_REFUSAL, source: 'template' };
      }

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
          return { answer: trimmed, source: 'llm' };
        }
        aiStatus?.recordFallback('Ungrounded Ask output rejected');
      } catch (err) {
        aiStatus?.recordFallback(err instanceof Error ? err.message : 'LLM Ask failed');
      }

      return { answer: computed.templateAnswer, source: 'template' };
    },
  };
}

export type AskService = ReturnType<typeof createAskService>;
