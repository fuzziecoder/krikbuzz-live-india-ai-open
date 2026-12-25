import { useEffect, useRef, useState } from 'react';
import type { Ball, WsServerMessage } from '../../../server/src/shared/types';

export type ConnectionStatus = 'Live' | 'Reconnecting' | 'Offline';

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

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15_000;

export function useMatchSocket(options: UseMatchSocketOptions): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>('Offline');

  const lastSeqRef = useRef(options.initialSeq);
  const seenSeqsRef = useRef(new Set<number>());
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    if (options.initialSeq > lastSeqRef.current) {
      lastSeqRef.current = options.initialSeq;
    }
  }, [options.initialSeq]);

  useEffect(() => {
    if (!options.enabled) {
      setStatus('Offline');
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let backoffMs = MIN_BACKOFF_MS;

    const connect = () => {
      if (disposed) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        callbacksRef.current.matchId,
      )}&since=${lastSeqRef.current}`;

      setStatus((prev) => (prev === 'Live' ? 'Live' : 'Reconnecting'));
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (disposed) return;
        backoffMs = MIN_BACKOFF_MS;
        setStatus('Live');
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(event.data)) as WsServerMessage;
          if (msg.type === 'ball') {
            if (seenSeqsRef.current.has(msg.seq)) {
              return;
            }
            seenSeqsRef.current.add(msg.seq);
            if (msg.seq > lastSeqRef.current) {
              lastSeqRef.current = msg.seq;
            }
            callbacksRef.current.onBall(msg);
          } else if (msg.type === 'commentary') {
            callbacksRef.current.onCommentary(msg.seq, msg.text, msg.source);
          } else if (msg.type === 'chat') {
            callbacksRef.current.onChat(msg);
          } else if (msg.type === 'leaderboard') {
            callbacksRef.current.onLeaderboard(msg);
          } else if (msg.type === 'prediction_scored') {
            callbacksRef.current.onPredictionScored(msg);
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setStatus('Reconnecting');
        const delay = backoffMs;
        backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
        retryTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
      setStatus('Offline');
    };
  }, [options.enabled, options.matchId]);

  return status;
}
