import { useEffect, useRef, useState } from 'react';
import type { Ball, WsServerMessage } from '../../../server/src/shared/types';
import {
  createMatchSocketController,
  type ConnectionStatus,
  type MatchSocketController,
} from '../utils/matchSocketClient';

export type { ConnectionStatus };

export interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  enabled: boolean;
  onBall: (ball: Ball) => void;
  onCommentary: (seq: number, text: string, source?: 'llm' | 'template') => void;
  onChat: (msg: Extract<WsServerMessage, { type: 'chat' }>) => void;
  onLeaderboard: (msg: Extract<WsServerMessage, { type: 'leaderboard' }>) => void;
  onPredictionScored: (msg: Extract<WsServerMessage, { type: 'prediction_scored' }>) => void;
}

export function useMatchSocket(options: UseMatchSocketOptions): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>('Offline');

  const controllerRef = useRef<MatchSocketController | null>(null);
  const initialSeqRef = useRef(options.initialSeq);
  initialSeqRef.current = options.initialSeq;

  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    controllerRef.current?.updateInitialSeq(options.initialSeq);
  }, [options.initialSeq]);

  useEffect(() => {
    if (!options.enabled) {
      setStatus('Offline');
      return;
    }

    const controller = createMatchSocketController({
      initialSeq: initialSeqRef.current,
      isDev: import.meta.env.DEV,
      staleTimeoutMs: 15_000,
      buildUrl: (since) => {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
          callbacksRef.current.matchId,
        )}&since=${since}`;
      },
      onStatus: setStatus,
      onBall: (ball) => callbacksRef.current.onBall(ball),
      onCommentary: (seq, text, source) => callbacksRef.current.onCommentary(seq, text, source),
      onChat: (msg) => callbacksRef.current.onChat(msg),
      onLeaderboard: (msg) => callbacksRef.current.onLeaderboard(msg),
      onPredictionScored: (msg) => callbacksRef.current.onPredictionScored(msg),
    });

    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [options.enabled, options.matchId]);

  return status;
}
