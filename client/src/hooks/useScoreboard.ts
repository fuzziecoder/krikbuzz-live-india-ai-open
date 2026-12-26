import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ball, Scoreboard } from '../../../server/src/shared/types';
import { fetchBalls, fetchScoreboard } from '../api/client';

export interface InningsBreakInfo {
  completedInnings: 1 | 2;
  finalScore: string;
  target?: number | null;
}

const LAST_SCORE_AT_KEY = 'krikbuzz_last_score_at';

function readLastScoreAt(): string | null {
  try {
    return localStorage.getItem(LAST_SCORE_AT_KEY);
  } catch {
    return null;
  }
}

function writeLastScoreAt(iso: string): void {
  try {
    localStorage.setItem(LAST_SCORE_AT_KEY, iso);
  } catch {
    // Ignore storage errors
  }
}

export function useScoreboard(matchId: string) {
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [readyForWs, setReadyForWs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inningsBreak, setInningsBreak] = useState<InningsBreakInfo | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [lastKnownAt, setLastKnownAt] = useState<string | null>(() => readLastScoreAt());

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }
    function handleOffline() {
      setIsOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const lastAppliedSeqRef = useRef(0);
  const scoreboardRef = useRef<Scoreboard | null>(null);
  const resyncTimerRef = useRef<number | null>(null);

  const syncScoreboard = useCallback(async () => {
    try {
      const fresh = await fetchScoreboard(matchId);
      const prev = scoreboardRef.current;

      // Detect innings or cycle transition and show an Innings break card
      if (
        prev &&
        (prev.innings !== fresh.innings || (prev.cycle ?? 1) !== (fresh.cycle ?? 1))
      ) {
        setInningsBreak({
          completedInnings: prev.innings,
          finalScore: `${prev.runs}/${prev.wickets} (${prev.overs})`,
          target: fresh.innings === 2 && fresh.target != null ? fresh.target + 1 : null,
        });
        // Reset ball feed to only the new innings' balls
        const freshBalls = await fetchBalls(matchId, Math.max(0, fresh.lastSeq - 60));
        const scoped = freshBalls.filter(
          (b) => (b.cycle ?? 1) === (fresh.cycle ?? 1) && b.innings === fresh.innings,
        );
        setBalls(scoped);
      }

      scoreboardRef.current = fresh;
      setScoreboard(fresh);
      if (navigator.onLine) {
        const now = new Date().toISOString();
        setLastKnownAt(now);
        writeLastScoreAt(now);
      }
      if (fresh.lastSeq > lastAppliedSeqRef.current) {
        lastAppliedSeqRef.current = fresh.lastSeq;
      }
    } catch {
      // Keep last good scoreboard on screen if resync fails
    }
  }, [matchId]);

  const scheduleResync = useCallback(() => {
    if (resyncTimerRef.current !== null) return;
    resyncTimerRef.current = window.setTimeout(() => {
      resyncTimerRef.current = null;
      void syncScoreboard();
    }, 1000);
  }, [syncScoreboard]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Step 1: Server scoreboard is the single source of truth
      const sb = await fetchScoreboard(matchId);
      scoreboardRef.current = sb;
      setScoreboard(sb);
      if (navigator.onLine) {
        const now = new Date().toISOString();
        setLastKnownAt(now);
        writeLastScoreAt(now);
      }

      // Step 2: Fetch only recent balls (~60) of the current cycle & innings
      const since = Math.max(0, (sb.lastSeq ?? 0) - 60);
      const recentBalls = await fetchBalls(matchId, since);
      const currentInningsBalls = recentBalls.filter(
        (b) => (b.cycle ?? 1) === (sb.cycle ?? 1) && b.innings === sb.innings,
      );

      setBalls(currentInningsBalls);
      const highestSeq = Math.max(
        sb.lastSeq ?? 0,
        currentInningsBalls.length > 0
          ? currentInningsBalls[currentInningsBalls.length - 1].seq
          : 0,
      );
      lastAppliedSeqRef.current = highestSeq;
      setInitialSeq(highestSeq);
      // Step 3: Open WebSocket from highest loaded seq
      setReadyForWs(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match data');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void loadInitial();
    return () => {
      if (resyncTimerRef.current !== null) {
        window.clearTimeout(resyncTimerRef.current);
      }
    };
  }, [loadInitial]);

  const applyLiveBall = useCallback(
    (ball: Ball) => {
      if (ball.seq <= lastAppliedSeqRef.current) {
        return;
      }
      lastAppliedSeqRef.current = ball.seq;
      scheduleResync();

      const active = scoreboardRef.current;
      if (
        active &&
        ((ball.cycle ?? 1) !== (active.cycle ?? 1) || ball.innings !== active.innings)
      ) {
        // Ignore balls from a new cycle/innings until server /scoreboard confirms the transition
        return;
      }

      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].sort((a, b) => a.seq - b.seq);
      });
    },
    [scheduleResync],
  );

  const applyCommentary = useCallback((seq: number, text: string, source?: 'llm' | 'template') => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === seq ? { ...b, commentary: text, ...(source ? { commentary_source: source } : {}) } : b,
      ),
    );
  }, []);

  return {
    scoreboard,
    balls,
    initialSeq,
    readyForWs,
    loading,
    error,
    inningsBreak,
    isOffline,
    lastKnownAt,
    dismissInningsBreak: () => setInningsBreak(null),
    reload: loadInitial,
    applyLiveBall,
    applyCommentary,
  };
}
