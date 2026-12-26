import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AiStatus,
  LeaderboardEntry,
  WsServerMessage,
} from '../../server/src/shared/types';
import { fetchAiStatus, fetchLeaderboard, fetchMatchStats } from './api/client';
import { AskPanel } from './components/AskPanel';
import { AuthPage } from './components/AuthPage';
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
import { useAuth } from './hooks/useAuth';
import { useMatchSocket } from './hooks/useMatchSocket';
import { useScoreboard } from './hooks/useScoreboard';

const MATCH_ID = 'demo';
const ONBOARDED_KEY = 'krikbuzz_onboarded';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;
type CentreTab = 'scorecard' | 'feed' | 'summary';

const CENTRE_TABS: readonly TabOption<CentreTab>[] = [
  { id: 'scorecard', label: 'Live' },
  { id: 'feed', label: 'Match Feed' },
  { id: 'summary', label: 'Highlights' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'KB';
}

export function App() {
  const {
    token,
    user,
    authOpen,
    openAuth,
    closeAuth,
    setAuth,
    logout,
    handleUnauthorized,
  } = useAuth();

  const [onboarded, setOnboarded] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === '1';
    } catch {
      return true;
    }
  });

  const [navSection, setNavSection] = useState<NavSection>('home');
  const [centreTab, setCentreTab] = useState<CentreTab>('scorecard');

  const {
    scoreboard,
    balls,
    initialSeq,
    readyForWs,
    loading,
    error: loadError,
    inningsBreak,
    dismissInningsBreak,
    reload: reloadScoreboard,
    applyLiveBall,
    applyCommentary,
  } = useScoreboard(MATCH_ID);

  const [watching, setWatching] = useState(0);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [predictionHistory, setPredictionHistory] = useState<PredictionHistoryItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [toast, setToast] = useState<{ message: string; variant: 'error' | 'info' } | null>(null);

  const feedAnchorRef = useRef<HTMLDivElement>(null);

  const loadSecondaryData = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const [lb, stats, ai] = await Promise.all([
        fetchLeaderboard(MATCH_ID),
        fetchMatchStats(MATCH_ID).catch(() => ({ matchId: MATCH_ID, watching: 0 })),
        fetchAiStatus().catch(() => null),
      ]);
      setLeaderboard(lb);
      setWatching(stats.watching);
      if (ai) setAiStatus(ai);
    } catch (err) {
      setLeaderboardError(err instanceof Error ? err.message : 'Failed to load leaderboard');
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSecondaryData();
  }, [loadSecondaryData]);

  const handleChat = useCallback((msg: ChatItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-60);
    });
  }, []);

  const handleHydrateChat = useCallback((history: ChatItem[]) => {
    setChatMessages((prev) => {
      const byId = new Map<number, ChatItem>();
      for (const item of history) byId.set(item.id, item);
      for (const item of prev) byId.set(item.id, item);
      return Array.from(byId.values())
        .sort((a, b) => a.id - b.id)
        .slice(-60);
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
    onBall: applyLiveBall,
    onCommentary: applyCommentary,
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

  if (authOpen) {
    return <AuthPage onAuthSuccess={setAuth} onContinueAsGuest={closeAuth} />;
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
            {user ? (
              <button
                type="button"
                onClick={logout}
                className="btn-press rounded-full bg-[#232120] px-3 py-1.5 text-xs font-bold text-white/80 ring-1 ring-white/[0.06] hover:text-white"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={openAuth}
                className="btn-press rounded-full bg-[#F2F25A] px-3.5 py-1.5 text-xs font-bold text-[#121110] hover:bg-[#ECEB4A]"
              >
                Sign in
              </button>
            )}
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
            onRequireAuth={openAuth}
            onUnauthorized={handleUnauthorized}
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
            onRetry={() => void reloadScoreboard()}
            onBack={() => setNavSection('home')}
            onWatchLive={handleWatchLive}
          />

          {inningsBreak && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 rounded-[22px] bg-[#232120] p-4 ring-1 ring-[#F2F25A]/50"
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#F2F25A]">
                  Innings Break
                </div>
                <p className="mt-0.5 text-xs text-white/85">
                  Innings {inningsBreak.completedInnings} finished at {inningsBreak.finalScore}
                  {inningsBreak.target != null ? ` • Target: ${inningsBreak.target}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={dismissInningsBreak}
                className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/20"
              >
                Dismiss
              </button>
            </div>
          )}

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
            <AskPanel matchId={MATCH_ID} token={token} />
          </div>
          <div className={navSection === 'ask' ? 'hidden lg:block' : 'block'}>
            <Chat
              matchId={MATCH_ID}
              token={token}
              user={user}
              messages={chatMessages}
              onHydrateHistory={handleHydrateChat}
              onRequireAuth={openAuth}
              onUnauthorized={handleUnauthorized}
            />
          </div>
        </div>
      </main>

      <BottomNav active={navSection} onChange={setNavSection} />

      <footer className="mx-auto max-w-7xl px-4 py-4 text-center text-[11px] text-white/45">
        {aiStatus ? (
          <span className="tabular-nums">
            AI: {aiStatus.provider.charAt(0).toUpperCase() + aiStatus.provider.slice(1)} •{' '}
            {aiStatus.llmCalls} calls • {aiStatus.fallbacks} fallbacks
          </span>
        ) : (
          <span>Krikbuzz Live • Match Centre</span>
        )}
      </footer>

      <Toast
        message={toast?.message ?? null}
        variant={toast?.variant}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
