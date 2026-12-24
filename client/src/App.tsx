import { useCallback, useEffect, useState } from 'react';
import { computeScoreboard } from '../../server/src/domain/scoreboard';
import type {
  AuthResponse,
  AuthUser,
  Ball,
  LeaderboardEntry,
  Scoreboard,
  WsServerMessage,
} from '../../server/src/shared/types';
import { fetchBalls, fetchLeaderboard, fetchScoreboard } from './api/client';
import { AuthBar } from './components/AuthBar';
import { BallFeed } from './components/BallFeed';
import { ChatAndAskPanel } from './components/ChatAndAskPanel';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ScoreboardHero } from './components/ScoreboardHero';
import { useMatchSocket } from './hooks/useMatchSocket';

const MATCH_ID = 'demo';
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;

function loadStoredAuth(): { token: string | null; user: AuthUser | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (token && rawUser) {
      return { token, user: JSON.parse(rawUser) as AuthUser };
    }
  } catch {
    // Ignore storage errors
  }
  return { token: null, user: null };
}

export function App() {
  const initialAuth = loadStoredAuth();
  const [token, setToken] = useState<string | null>(initialAuth.token);
  const [user, setUser] = useState<AuthUser | null>(initialAuth.user);

  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [readyForWs, setReadyForWs] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [lastScoredNotice, setLastScoredNotice] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLeaderboardLoading(true);
    setLeaderboardError(null);

    try {
      const [sb, fetchedBalls] = await Promise.all([
        fetchScoreboard(MATCH_ID),
        fetchBalls(MATCH_ID, 0),
      ]);
      setScoreboard(sb);
      setBalls(fetchedBalls);
      const maxSeq =
        fetchedBalls.length > 0 ? fetchedBalls[fetchedBalls.length - 1].seq : 0;
      setInitialSeq(maxSeq);
      setReadyForWs(true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load match data');
    } finally {
      setLoading(false);
    }

    try {
      const lb = await fetchLeaderboard(MATCH_ID);
      setLeaderboard(lb);
    } catch (err) {
      setLeaderboardError(err instanceof Error ? err.message : 'Failed to load leaderboard');
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleBall = useCallback((ball: Ball) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === ball.seq)) {
        return prev;
      }
      const nextBalls = [...prev, ball].sort((a, b) => a.seq - b.seq);
      const computed = computeScoreboard(nextBalls);
      setScoreboard((prevSb) => {
        if (
          computed.innings === 2 &&
          computed.target == null &&
          prevSb?.innings === 2 &&
          prevSb.target != null
        ) {
          return { ...computed, target: prevSb.target };
        }
        return computed;
      });
      return nextBalls;
    });
  }, []);

  const handleCommentary = useCallback((seq: number, text: string) => {
    setBalls((prev) => prev.map((b) => (b.seq === seq ? { ...b, commentary: text } : b)));
  }, []);

  const handleChat = useCallback((msg: ChatItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-50);
    });
  }, []);

  const handleLeaderboard = useCallback(
    (msg: Extract<WsServerMessage, { type: 'leaderboard' }>) => {
      setLeaderboard(msg.entries);
    },
    [],
  );

  const handlePredictionScored = useCallback(
    (msg: Extract<WsServerMessage, { type: 'prediction_scored' }>) => {
      setLastScoredNotice(
        `Over ${msg.over} (Inn ${msg.innings}) settled: ${msg.actualRuns} runs scored.`,
      );
    },
    [],
  );

  const status = useMatchSocket({
    matchId: MATCH_ID,
    initialSeq,
    enabled: readyForWs,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onLeaderboard: handleLeaderboard,
    onPredictionScored: handlePredictionScored,
  });

  function handleAuthSuccess(auth: AuthResponse) {
    setToken(auth.token);
    setUser(auth.user);
    try {
      localStorage.setItem(TOKEN_KEY, auth.token);
      localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
    } catch {
      // Ignore storage errors
    }
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-slate-950"
      >
        Skip to main content
      </a>

      <div className="mx-auto max-w-md space-y-4 px-3 py-4 lg:max-w-5xl lg:px-6 lg:py-6">
        <header>
          <AuthBar user={user} onAuthSuccess={handleAuthSuccess} onLogout={handleLogout} />
        </header>

        <main id="main-content" className="space-y-4 lg:grid lg:grid-cols-12 lg:gap-5 lg:space-y-0">
          <div className="space-y-4 lg:col-span-7">
            <ScoreboardHero
              scoreboard={scoreboard}
              status={status}
              loading={loading}
              error={loadError}
              onRetry={() => void loadInitialData()}
            />
            <BallFeed balls={balls} loading={loading} error={loadError} />
          </div>

          <div className="space-y-4 lg:col-span-5">
            <PredictionsPanel
              matchId={MATCH_ID}
              scoreboard={scoreboard}
              token={token}
              user={user}
              leaderboard={leaderboard}
              leaderboardLoading={leaderboardLoading}
              leaderboardError={leaderboardError}
              lastScoredNotice={lastScoredNotice}
            />
            <ChatAndAskPanel
              matchId={MATCH_ID}
              token={token}
              user={user}
              chatMessages={chatMessages}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
