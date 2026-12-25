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
import { AskPanel } from './components/AskPanel';
import { AuthBar } from './components/AuthBar';
import { Badge } from './components/Badge';
import { BallFeed } from './components/BallFeed';
import { Chat } from './components/Chat';
import { Leaderboard } from './components/Leaderboard';
import { PredictionPanel, type PredictionHistoryItem } from './components/PredictionPanel';
import { ScoreCard } from './components/ScoreCard';
import { ScorecardTable } from './components/ScorecardTable';
import { Tabs, type TabOption } from './components/Tabs';
import { Toast } from './components/Toast';
import { useMatchSocket } from './hooks/useMatchSocket';

const MATCH_ID = 'demo';
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;
type MatchTab = 'live' | 'scorecard' | 'summary';
type MobileNavTab = 'live' | 'feed' | 'predict' | 'chat' | 'ask';

const MATCH_TABS: readonly TabOption<MatchTab>[] = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'summary', label: 'Summary' },
];

const MOBILE_NAV: readonly TabOption<MobileNavTab>[] = [
  { id: 'live', label: 'Live' },
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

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
  const [predictionHistory, setPredictionHistory] = useState<PredictionHistoryItem[]>([]);

  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [matchTab, setMatchTab] = useState<MatchTab>('live');
  const [mobileTab, setMobileTab] = useState<MobileNavTab>('live');
  const [toast, setToast] = useState<{ message: string; variant: 'error' | 'info' } | null>(null);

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
      if (prev.some((b) => b.seq === ball.seq)) return prev;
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
      return [...prev, msg].slice(-60);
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
      setToast({
        message: `Over ${msg.over} (Inn ${msg.innings}) settled: ${msg.actualRuns} runs.`,
        variant: 'info',
      });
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
    <div className="min-h-screen bg-[#05070b] pb-20 text-slate-100 lg:pb-8">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#c4f53b] focus:px-4 focus:py-2 focus:text-xs focus:font-black focus:text-[#05070b]"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#05070b]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-base font-black tracking-tight text-white sm:text-lg">
              Krikbuzz <span className="text-[#c4f53b]">Live</span>
            </h1>
            <Badge variant="live" ariaLabel="Match is live">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              LIVE
            </Badge>
            <Badge
              variant={
                status === 'Live' ? 'live' : status === 'Reconnecting' ? 'reconnecting' : 'offline'
              }
              ariaLabel={`WebSocket connection: ${status}`}
            >
              {status}
            </Badge>
          </div>

          <AuthBar user={user} onAuthSuccess={handleAuthSuccess} onLogout={handleLogout} />
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto max-w-7xl space-y-4 px-3 py-4 lg:grid lg:grid-cols-12 lg:gap-5 lg:space-y-0 lg:px-6 lg:py-6"
      >
        <div
          className={`space-y-4 lg:order-1 lg:col-span-3 lg:block ${
            mobileTab === 'predict' ? 'block' : 'hidden'
          }`}
        >
          <PredictionPanel
            matchId={MATCH_ID}
            scoreboard={scoreboard}
            token={token}
            user={user}
            history={predictionHistory}
            onPredicted={(item) => setPredictionHistory((prev) => [item, ...prev].slice(0, 10))}
            onRequireAuth={() => setToast({ message: 'Sign in using the top button.', variant: 'info' })}
          />
          <Leaderboard
            entries={leaderboard}
            currentUser={user}
            loading={leaderboardLoading}
            error={leaderboardError}
          />
        </div>

        <div
          className={`space-y-4 lg:order-2 lg:col-span-5 lg:block ${
            mobileTab === 'live' || mobileTab === 'feed' ? 'block' : 'hidden'
          }`}
        >
          <div className={mobileTab === 'feed' ? 'hidden lg:block' : 'block'}>
            <ScoreCard
              scoreboard={scoreboard}
              loading={loading}
              error={loadError}
              onRetry={() => void loadInitialData()}
            />
          </div>

          <Tabs
            tabs={MATCH_TABS}
            active={matchTab}
            onChange={setMatchTab}
            ariaLabel="Match views"
          />

          {matchTab === 'live' ? (
            <BallFeed balls={balls} loading={loading} error={loadError} />
          ) : (
            <ScorecardTable scoreboard={scoreboard} mode={matchTab} />
          )}
        </div>

        <div
          className={`space-y-4 lg:order-3 lg:col-span-4 lg:block ${
            mobileTab === 'chat' || mobileTab === 'ask' ? 'block' : 'hidden'
          }`}
        >
          <div className={mobileTab === 'chat' ? 'hidden lg:block' : 'block'}>
            <AskPanel matchId={MATCH_ID} />
          </div>
          <div className={mobileTab === 'ask' ? 'hidden lg:block' : 'block'}>
            <Chat
              matchId={MATCH_ID}
              token={token}
              user={user}
              messages={chatMessages}
              onRequireAuth={() =>
                setToast({ message: 'Sign in using the top button.', variant: 'info' })
              }
            />
          </div>
        </div>
      </main>

      <nav
        aria-label="Mobile sections"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#070b14]/95 px-2 py-2 backdrop-blur lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {MOBILE_NAV.map((item) => {
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setMobileTab(item.id)}
                className={`rounded-xl py-2 text-[11px] font-bold transition ${
                  active ? 'bg-[#c4f53b] text-[#05070b]' : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      <footer className="mx-auto max-w-7xl px-4 py-4 text-center text-[11px] text-slate-500">
        Krikbuzz Live • Match Centre
      </footer>

      <Toast
        message={toast?.message ?? null}
        variant={toast?.variant}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
