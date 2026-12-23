import type { Ball } from '../shared/types';

export interface ReplayableSocket {
  send(data: string): void;
  readyState: number;
}

export interface BufferedEntry {
  payload: string;
  seq?: number;
}

export interface SocketSubscriptionState {
  mode: 'buffering' | 'live';
  buffer: BufferedEntry[];
}

/**
 * Attaches a socket with gapless, duplicate-free reconnect replay:
 * (a) starts buffering live messages immediately,
 * (b) fetches persisted balls with seq > since and sends them in order,
 * (c) flushes buffered live messages skipping any seq already sent,
 * (d) switches the socket to direct live mode.
 */
export async function attachSocketWithReplay(params: {
  socket: ReplayableSocket;
  openReadyState: number;
  since: number;
  fetchBallsSince: (since: number) => Promise<Ball[]>;
  registerBuffering: () => SocketSubscriptionState;
}): Promise<void> {
  const { socket, openReadyState, since, fetchBallsSince, registerBuffering } = params;

  // (a) Subscribe and buffer live messages before querying the DB.
  const subState = registerBuffering();

  // (b) Fetch historical balls with seq > since and send them in ascending order.
  const missedBalls = await fetchBallsSince(since);
  let lastSentSeq = since;

  for (const ball of missedBalls) {
    if (socket.readyState !== openReadyState) return;
    socket.send(JSON.stringify({ type: 'ball', ...ball }));
    if (ball.seq > lastSentSeq) {
      lastSentSeq = ball.seq;
    }
  }

  // (c) Flush buffered live messages, skipping any ball already sent in step (b).
  for (const item of subState.buffer) {
    if (socket.readyState !== openReadyState) return;
    if (item.seq !== undefined && item.seq <= lastSentSeq) {
      continue;
    }
    socket.send(item.payload);
    if (item.seq !== undefined && item.seq > lastSentSeq) {
      lastSentSeq = item.seq;
    }
  }

  subState.buffer.length = 0;
  // (d) Switch to direct live mode.
  subState.mode = 'live';
}
