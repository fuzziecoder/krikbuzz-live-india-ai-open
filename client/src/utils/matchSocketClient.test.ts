import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMatchSocketController,
  type WebSocketLike,
} from './matchSocketClient';

class FakeWebSocket implements WebSocketLike {
  public readyState = 1; // OPEN
  public onopen: (() => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onclose: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public closed = false;

  constructor(public readonly url: string) {}

  close() {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3; // CLOSED
    this.onclose?.();
  }
}

describe('matchSocketClient staleness watchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes and reconnects with since=<lastSeq> when open socket is silent for 15s', () => {
    const sockets: FakeWebSocket[] = [];
    const statuses: string[] = [];
    const balls: number[] = [];

    const controller = createMatchSocketController({
      initialSeq: 42,
      buildUrl: (since) => `ws://localhost/ws?matchId=demo&since=${since}`,
      createWebSocket: (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      minBackoffMs: 1000,
      staleTimeoutMs: 15_000,
      onStatus: (s) => statuses.push(s),
      onBall: (b) => balls.push(b.seq),
      onCommentary: vi.fn(),
      onChat: vi.fn(),
      onLeaderboard: vi.fn(),
      onPredictionScored: vi.fn(),
    });

    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toContain('since=42');

    // Open socket and receive one ball (seq 43)
    sockets[0].onopen?.();
    expect(statuses[statuses.length - 1]).toBe('Live');

    sockets[0].onmessage?.({
      data: JSON.stringify({
        type: 'ball',
        id: 1,
        match_id: 'demo',
        seq: 43,
        cycle: 1,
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
        created_at: new Date().toISOString(),
      }),
    });
    expect(balls).toEqual([43]);
    expect(controller.getLastSeq()).toBe(43);

    // Advance 14s — still alive, not closed yet
    vi.advanceTimersByTime(14_000);
    expect(sockets[0].closed).toBe(false);

    // Advance 1s more (15s total silence) -> watchdog closes socket
    vi.advanceTimersByTime(1_000);
    expect(sockets[0].closed).toBe(true);
    expect(statuses[statuses.length - 1]).toBe('Reconnecting');

    // Backoff timer (1s) reconnects with since=43
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toContain('since=43');

    controller.dispose();
  });
});
