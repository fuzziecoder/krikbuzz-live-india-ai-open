import { useCallback, useEffect, useRef, useState } from 'react';
import { computeScoreboard } from '../../server/src/domain/scoreboard';
import type {
  AuthResponse,
  AuthUser,
  Ball,
  LeaderboardEntry,
  Scoreboard,
  WsServerMessage,
} from '../../server/src/shared/types';
import { fetchBalls, fetchLeaderboard, fetchMatchStats, fetchScoreboard } from './api/client';
import { AskPanel } from './components/AskPanel';
import { AuthBar } from './components/AuthBar';
import { Badge } from './components/Badge';
import { BallFeed } from './components/BallFeed';
import { BottomNav, type NavSection } from './components/BottomNav';
import { Chat } from './components/Chat';
import { GridIcon } from './components/Icons';
import { Leaderboard } from './components/Leaderboard';
import { ComingSoonSection, MatchCard } from './components/MatchCard';
import { PredictionPanel, type PredictionHistoryItem } from './components/PredictionPanel';
import { ScoreCard } from './components/ScoreCard';
import { ScorecardTable } from './components/ScorecardTable';
import { Tabs, type TabOption } from './components/Tabs';
import { Toast } from './components/Toast';
import { Welcome } from './components/Welcome';
import { useMatchSocket } from './hooks/useMatchSocket';

const MATCH_ID = 'demo';
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const ONBOARDED_KEY = 'krikbuzz_onboarded';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;
type CentreTab = 'scorecard' | 'feed' | 'summary';

const CENTRE_TABS: readonly TabOption<CentreTab>[] = [
  { id: 'scorecard', label: 'Live' },
  { id: 'feed', label: 'Match Feed' },
  { id: 'summary', label: 'Highlights' },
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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'KB';
}

export function App() {
  const initialAuth = loadStoredAuth();
  const [token, setToken] = useState<string | null>(initialAuth.token);
  const [user, setUser] = useState<AuthUser | null>(initialAuth.user);

  const [onboarded, setOnboarded] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === '1';
    } catch {
      return true;
    }
  });

  const [navSection, setNavSection] = useState<NavSection>('home');
  const [centreTab, setCentreTab] = useState<CentreTab>('scorecard');

  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [readyForWs, setReadyForWs] = useState(false);
  const [watching, setWatching] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [predictionHistory, setPredictionHistory] = useState<PredictionHistoryItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [toast, setToast] = useState<{ message: string; variant: 'error' | 'info' } | null>(null);

  const feedAnchorRef = useRef<HTMLDivElement>(null);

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
      const [lb, stats] = await Promise.all([
        fetchLeaderboard(MATCH_ID),
        fetchMatchStats(MATCH_ID).catch(() => ({ matchId: MATCH_ID, watching: 0 })),
      ]);
      setLeaderboard(lb);
      setWatching(stats.watching);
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

  function completeOnboarding() {
    setOnboarded(true);
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }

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

  function openMatchCentre(tab: CentreTab = 'scorecard') {
    setCentreTab(tab);
    setNavSection('live');
  }

  function handleWatchLive() {
    setCentreTab('feed');
    setTimeout(() => {
      feedAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  }

  if (!onboarded) {
    return <Welcome onContinue={completeOnboarding} />;
  }

  const userPoints = leaderboard.find((e) => e.userId === user?.id)?.points ?? 0;

  return (
    <div className="min-h-screen bg-[#121110] pb-24 text-white lg:pb-8">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-[#F2F25A] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-[#121110]"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#121110]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            {user ? (
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F25A] text-xs font-black text-[#121110]"
                >
                  {getInitials(user.name || user.email)}
                </span>
                <span className="hidden text-xs font-bold text-white sm:inline">
                  {user.name || user.email}
                </span>
                <span className="rounded-full bg-[#232120] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[#F2F25A] ring-1 ring-white/[0.06]">
                  {userPoints} pts
                </span>
              </div>
            ) : (
              <span className="text-base font-bold tracking-tight text-white">
                Krikbuzz <span className="text-[#F2F25A]">Live</span>
              </span>
            )}

            <Badge
              variant={
                status === 'Live' ? 'live' : status === 'Reconnecting' ? 'reconnecting' : 'offline'
              }
              ariaLabel={`WebSocket connection: ${status}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status === 'Live'
                    ? 'animate-pulse bg-[#22c55e]'
                    : status === 'Reconnecting'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
              />
              {status}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <AuthBar user={user} onAuthSuccess={handleAuthSuccess} onLogout={handleLogout} />
            <button
              type="button"
              onClick={() => openMatchCentre('scorecard')}
              aria-label="Open Match Centre"
              className="btn-press hidden h-8 w-8 items-center justify-center rounded-full bg-[#232120] text-white/80 ring-1 ring-white/[0.06] hover:text-white lg:inline-flex"
            >
              <GridIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto max-w-[430px] space-y-5 px-4 py-4 lg:max-w-7xl lg:grid lg:grid-cols-12 lg:gap-5 lg:space-y-0 lg:px-6 lg:py-6"
      >
        {/* Mobile Home ("Live Action" + "Coming Soon") */}
        {navSection === 'home' && (
          <div className="space-y-5 lg:hidden">
            <h1 className="text-[22px] font-bold tracking-tight text-white">Live Action</h1>
            <MatchCard
              scoreboard={scoreboard}
              watching={watching}
              onOpenMatch={() => openMatchCentre('scorecard')}
            />
            <ComingSoonSection onJoinLive={() => openMatchCentre('feed')} />
          </div>
        )}

        {/* Left Column on Desktop / Predict Tab on Mobile */}
        <div
          className={`space-y-4 lg:order-1 lg:col-span-3 lg:block ${
            navSection === 'predict' ? 'block' : 'hidden'
          }`}
        >
          {navSection === 'predict' && (
            <h1 className="text-[22px] font-bold tracking-tight text-white lg:hidden">
              Predictions
            </h1>
          )}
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

        {/* Center Column on Desktop / Live Match Centre on Mobile */}
        <div
          className={`space-y-4 lg:order-2 lg:col-span-5 lg:block ${
            navSection === 'live' ? 'block' : 'hidden'
          }`}
        >
          {navSection === 'live' && (
            <h1 className="sr-only lg:not-sr-only lg:text-[22px] lg:font-bold lg:tracking-tight lg:text-white">
              Live Match Centre
            </h1>
          )}
          {navSection !== 'live' && (
            <h1 className="hidden text-[22px] font-bold tracking-tight text-white lg:block">
              Live Action
            </h1>
          )}

          <ScoreCard
            scoreboard={scoreboard}
            loading={loading}
            error={loadError}
            onRetry={() => void loadInitialData()}
            onBack={() => setNavSection('home')}
            onWatchLive={handleWatchLive}
          />

          <div ref={feedAnchorRef}>
            <Tabs
              tabs={CENTRE_TABS}
              active={centreTab}
              onChange={setCentreTab}
              ariaLabel="Match views"
            />
          </div>

          {centreTab === 'feed' ? (
            <BallFeed balls={balls} loading={loading} error={loadError} />
          ) : (
            <ScorecardTable scoreboard={scoreboard} mode={centreTab} />
          )}
        </div>

        {/* Right Column on Desktop / Chat & Ask Tabs on Mobile */}
        <div
          className={`space-y-4 lg:order-3 lg:col-span-4 lg:block ${
            navSection === 'chat' || navSection === 'ask' ? 'block' : 'hidden'
          }`}
        >
          {navSection === 'chat' && (
            <h1 className="text-[22px] font-bold tracking-tight text-white lg:hidden">Fan Chat</h1>
          )}
          {navSection === 'ask' && (
            <h1 className="text-[22px] font-bold tracking-tight text-white lg:hidden">
              Ask the Match
            </h1>
          )}
          <div className={navSection === 'chat' ? 'hidden lg:block' : 'block'}>
            <AskPanel matchId={MATCH_ID} />
          </div>
          <div className={navSection === 'ask' ? 'hidden lg:block' : 'block'}>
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

      <BottomNav active={navSection} onChange={setNavSection} />

      <footer className="mx-auto max-w-7xl px-4 py-4 text-center text-[11px] text-white/45">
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
