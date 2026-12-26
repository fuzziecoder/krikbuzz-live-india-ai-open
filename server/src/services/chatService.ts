import type { Pool } from 'pg';
import { checkLocalModeration } from '../domain/moderation';
import { AppError } from '../errors';
import { logger } from '../logger';
import { getRecentChatMessages, insertChatMessage } from '../repositories/chatRepository';
import { findMatchById } from '../repositories/matchesRepository';
import type { WsServerMessage } from '../shared/types';
import type { LlmClient } from './llmClient';

export interface ChatBroadcaster {
  broadcast(matchId: string, message: WsServerMessage): Promise<void>;
}

const MODERATION_TIMEOUT_MS = 3000;

export function createChatService(
  pool: Pool,
  llmClient: LlmClient,
  broadcaster?: ChatBroadcaster,
  moderationModel = 'llama-3.1-8b-instant',
) {
  async function moderateWithLlm(text: string): Promise<{ abusive: boolean; reason?: string }> {
    const prompt =
      `Classify whether the following live cricket fan chat message is abusive, hateful, or harassing. ` +
      `Return ONLY strict JSON: {"abusive":boolean,"reason":string}.\nMessage: ${JSON.stringify(text)}`;
    try {
      const raw = await llmClient.generateText(prompt, {
        timeoutMs: MODERATION_TIMEOUT_MS,
        model: moderationModel,
        responseFormatJson: true,
      });
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON in LLM moderation response');
      }
      const parsed = JSON.parse(jsonMatch[0]) as { abusive?: unknown; reason?: unknown };
      if (typeof parsed.abusive === 'boolean') {
        return {
          abusive: parsed.abusive,
          reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
        };
      }
      throw new Error('Invalid LLM moderation JSON shape');
    } catch (err) {
      logger.warn({ err }, 'LLM moderation failed; falling back to local moderation result');
      return { abusive: false };
    }
  }

  return {
    async postMessage(input: {
      matchId: string;
      userId: number;
      userName: string;
      text: string;
    }) {
      const match = await findMatchById(pool, input.matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${input.matchId}' not found`);
      }

      const local = checkLocalModeration(input.text);
      if (local.abusive) {
        throw new AppError(422, 'MODERATION_BLOCKED', local.reason ?? 'Message blocked by moderation');
      }

      const llm = await moderateWithLlm(input.text);
      if (llm.abusive) {
        throw new AppError(422, 'MODERATION_BLOCKED', llm.reason ?? 'Message blocked by moderation');
      }

      const saved = await insertChatMessage(pool, {
        matchId: input.matchId,
        userId: input.userId,
        message: input.text,
      });

      const chatEvent: WsServerMessage = {
        type: 'chat',
        id: saved.id,
        matchId: saved.match_id,
        userId: saved.user_id,
        userName: input.userName,
        text: saved.message,
        createdAt: saved.created_at,
      };

      if (broadcaster) {
        await broadcaster.broadcast(input.matchId, chatEvent);
      }

      return chatEvent;
    },

    async getRecentMessages(matchId: string, limit: number) {
      const match = await findMatchById(pool, matchId);
      if (!match) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
      }
      return getRecentChatMessages(pool, matchId, limit);
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
