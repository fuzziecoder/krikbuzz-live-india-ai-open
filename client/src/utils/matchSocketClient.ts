import type { Ball, WsServerMessage } from '../../../server/src/shared/types';

export type ConnectionStatus = 'Live' | 'Reconnecting' | 'Offline';

export interface WebSocketLike {
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close: () => void;
}

export interface MatchSocketControllerOptions {
  buildUrl: (since: number) => string;
  initialSeq: number;
  createWebSocket?: (url: string) => WebSocketLike;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  staleTimeoutMs?: number;
  isDev?: boolean;
  onStatus: (status: ConnectionStatus) => void;
  onBall: (ball: Ball) => void;
  onCommentary: (seq: number, text: string, source?: 'llm' | 'template') => void;
  onChat: (msg: Extract<WsServerMessage, { type: 'chat' }>) => void;
  onLeaderboard: (msg: Extract<WsServerMessage, { type: 'leaderboard' }>) => void;
  onPredictionScored: (msg: Extract<WsServerMessage, { type: 'prediction_scored' }>) => void;
}

export interface MatchSocketController {
  updateInitialSeq: (seq: number) => void;
  dispose: () => void;
  getLastSeq: () => number;
}

const WS_OPEN_STATE = 1;

export function createMatchSocketController(
  options: MatchSocketControllerOptions,
): MatchSocketController {
  const minBackoffMs = options.minBackoffMs ?? 1000;
  const maxBackoffMs = options.maxBackoffMs ?? 15_000;
  const staleTimeoutMs = options.staleTimeoutMs ?? 15_000;
  const createWs =
    options.createWebSocket ?? ((url: string) => new WebSocket(url) as unknown as WebSocketLike);

  let disposed = false;
  let lastSeq = options.initialSeq;
  const seenSeqs = new Set<number>();
  let ws: WebSocketLike | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let staleTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffMs = minBackoffMs;
  let currentStatus: ConnectionStatus = 'Offline';

  const setStatus = (next: ConnectionStatus) => {
    currentStatus = next;
    options.onStatus(next);
  };

  const clearStaleTimer = () => {
    if (staleTimer !== null) {
      clearTimeout(staleTimer);
      staleTimer = null;
    }
  };

  const resetStaleTimer = (activeWs: WebSocketLike) => {
    clearStaleTimer();
    staleTimer = setTimeout(() => {
      if (disposed || ws !== activeWs) return;
      if (activeWs.readyState === WS_OPEN_STATE) {
        if (options.isDev) {
          console.debug('[ws] stale open socket (no messages for 15s), reconnecting', {
            since: lastSeq,
          });
        }
        activeWs.close();
      }
    }, staleTimeoutMs);
  };

  const connect = () => {
    if (disposed) return;

    const url = options.buildUrl(lastSeq);
    setStatus(currentStatus === 'Live' ? 'Live' : 'Reconnecting');
    const activeWs = createWs(url);
    ws = activeWs;

    activeWs.onopen = () => {
      if (disposed || ws !== activeWs) return;
      backoffMs = minBackoffMs;
      setStatus('Live');
      resetStaleTimer(activeWs);
    };

    activeWs.onmessage = (event) => {
      if (disposed || ws !== activeWs) return;
      resetStaleTimer(activeWs);

      try {
        const msg = JSON.parse(String(event.data)) as WsServerMessage;
        if (msg.type === 'ball') {
          if (seenSeqs.has(msg.seq)) {
            if (options.isDev) {
              console.debug('[ws] ignored duplicate ball', {
                seq: msg.seq,
                cycle: msg.cycle,
                innings: msg.innings,
              });
            }
            return;
          }
          seenSeqs.add(msg.seq);
          if (msg.seq > lastSeq) {
            lastSeq = msg.seq;
          }
          options.onBall(msg);
        } else if (msg.type === 'commentary') {
          options.onCommentary(msg.seq, msg.text, msg.source);
        } else if (msg.type === 'chat') {
          options.onChat(msg);
        } else if (msg.type === 'leaderboard') {
          options.onLeaderboard(msg);
        } else if (msg.type === 'prediction_scored') {
          options.onPredictionScored(msg);
        }
      } catch {
        // Ignore malformed WS payloads
      }
    };

    activeWs.onclose = () => {
      clearStaleTimer();
      if (disposed || ws !== activeWs) return;
      setStatus('Reconnecting');
      const delay = backoffMs;
      backoffMs = Math.min(maxBackoffMs, backoffMs * 2);
      retryTimer = setTimeout(connect, delay);
    };

    activeWs.onerror = () => {
      activeWs.close();
    };
  };

  connect();

  return {
    updateInitialSeq: (seq: number) => {
      if (seq > lastSeq) {
        lastSeq = seq;
      }
    },
    getLastSeq: () => lastSeq,
    dispose: () => {
      disposed = true;
      clearStaleTimer();
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      ws?.close();
      ws = null;
      setStatus('Offline');
    },
  };
}
