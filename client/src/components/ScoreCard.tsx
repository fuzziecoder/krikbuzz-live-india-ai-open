import type { Scoreboard } from '../../../server/src/shared/types';
import { BackArrowIcon, GridIcon, PlayIcon } from './Icons';
import { OverChips } from './OverChips';
import { Skeleton } from './Skeleton';
import { TeamBadge } from './TeamBadge';

interface ScoreCardProps {
  scoreboard: Scoreboard | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onBack?: () => void;
  onWatchLive?: () => void;
}

export function ScoreCard({
  scoreboard,
  loading,
  error,
  onRetry,
  onBack,
  onWatchLive,
}: ScoreCardProps) {
  if (loading && !scoreboard) {
    return (
      <section
        aria-label="Live Scoreboard"
        className="rounded-[28px] bg-[#232120] p-5 ring-1 ring-white/[0.06]"
      >
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-52" />
          <Skeleton className="h-14 w-full" />
        </div>
      </section>
    );
  }

  if (error && !scoreboard) {
    return (
      <section
        aria-label="Live Scoreboard"
        className="rounded-[28px] bg-rose-950/40 p-5 text-sm text-rose-100 ring-1 ring-rose-500/40"
      >
        <p>{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-full bg-rose-500/25 px-4 py-1.5 text-xs font-bold hover:bg-rose-500/35"
        >
          Retry
        </button>
      </section>
    );
  }

  if (!scoreboard) return null;

  const isChasing = scoreboard.innings === 2 && scoreboard.target != null;
  const targetScore = isChasing ? scoreboard.target! + 1 : null;
  const runsNeeded = targetScore != null ? Math.max(0, targetScore - scoreboard.runs) : null;
  const ballsRemaining = Math.max(0, 120 - scoreboard.legalBalls);
  const requiredRate =
    runsNeeded != null && ballsRemaining > 0
      ? (runsNeeded / (ballsRemaining / 6)).toFixed(2)
      : '0.00';

  const battingCode = scoreboard.innings === 2 ? 'AUS' : 'IND';
  const bowlingCode = scoreboard.innings === 2 ? 'IND' : 'AUS';
  const activeBatters = scoreboard.batters.filter((b) => !b.out).slice(-2);
  const currentBowler = scoreboard.bowlers[scoreboard.bowlers.length - 1];
  const partnershipRuns = activeBatters.reduce((sum, b) => sum + b.runs, 0);
  const partnershipBalls = activeBatters.reduce((sum, b) => sum + b.ballsFaced, 0);

  return (
    <section
      aria-label="Live Scoreboard"
      className="overflow-hidden rounded-[28px] bg-[#232120] shadow-2xl ring-1 ring-white/[0.06]"
    >
      {/* Hero pitch band (inspired by Screen 3 top header) */}
      <div className="relative h-32 overflow-hidden bg-gradient-to-b from-[#1c3b2a] via-[#172e21] to-[#1a1816] p-4">
        {/* CSS Pitch & Stumps */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 mx-auto h-20 w-28 rounded-t-xl bg-gradient-to-t from-[#3a3324] to-[#584e38]/40 opacity-65"
        />
        <div
          aria-hidden="true"
          className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 opacity-80"
        >
          <span className="h-9 w-1 rounded-full bg-[#F2F25A]" />
          <span className="h-9 w-1 rounded-full bg-[#F2F25A]" />
          <span className="h-9 w-1 rounded-full bg-[#F2F25A]" />
        </div>

        <div className="relative z-10 flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Home"
              className="btn-press inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/15 hover:bg-black/65"
            >
              <BackArrowIcon className="h-4 w-4" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-[11px] font-bold text-white">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#22c55e]" />
              LIVE
            </span>
          )}

          <div className="flex items-center gap-2">
            {onWatchLive && (
              <button
                type="button"
                onClick={onWatchLive}
                className="btn-press inline-flex items-center gap-1.5 rounded-full bg-[#C4161C] px-3.5 py-1.5 text-xs font-bold text-white shadow-lg hover:bg-[#a91217]"
              >
                <PlayIcon className="h-3 w-3" />
                Watch Live
              </button>
            )}
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white/80 ring-1 ring-white/15"
            >
              <GridIcon className="h-4 w-4" />
            </span>
          </div>
        </div>
      </div>

      {/* Main score body */}
      <div className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <TeamBadge code={battingCode} size="md" />
            <div>
              <div className="text-sm font-bold text-white">
                {battingCode} <span className="text-white/50">vs</span> {bowlingCode}
              </div>
              <div className="text-[11px] uppercase tracking-wider text-white/50">
                Innings {scoreboard.innings} of 2
                {scoreboard.cycle ? ` • Match #${scoreboard.cycle}` : ''}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div aria-live="polite" aria-atomic="true">
            <div className="flex items-baseline gap-2">
              <span className="tabular-nums text-[40px] font-bold leading-none tracking-tight text-white">
                {scoreboard.runs}/{scoreboard.wickets}
              </span>
              <span className="tabular-nums text-lg font-semibold text-white/60">
                ({scoreboard.overs})
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
              <span className="tabular-nums">
                CRR <strong className="text-[#F2F25A]">{scoreboard.runRate.toFixed(2)}</strong>
              </span>
              {isChasing && targetScore != null && runsNeeded != null && (
                <span className="tabular-nums font-semibold text-amber-200">
                  Target {targetScore} • Needs {runsNeeded} from {ballsRemaining} balls (RRR{' '}
                  {requiredRate})
                </span>
              )}
            </div>
          </div>

          {currentBowler && (
            <div className="rounded-[14px] bg-[#1a1816] px-3 py-2 text-right text-xs ring-1 ring-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-white/50">Bowler</div>
              <div className="font-bold text-white">{currentBowler.name}</div>
              <div className="tabular-nums text-white/70">
                {currentBowler.wickets}/{currentBowler.runsConceded} ({currentBowler.overs})
              </div>
            </div>
          )}
        </div>

        {activeBatters.length > 0 && (
          <div className="mt-4 rounded-[14px] bg-[#1a1816] p-3 ring-1 ring-white/[0.06]">
            <div className="grid grid-cols-2 gap-3">
              {activeBatters.map((b, idx) => (
                <div key={b.name} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-white">
                    {b.name}
                    {idx === 0 ? <span className="text-[#F2F25A]">*</span> : ''}
                  </span>
                  <span className="shrink-0 tabular-nums font-bold text-[#F2F25A]">
                    {b.runs}
                    <span className="font-normal text-white/50">({b.ballsFaced})</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2 border-t border-white/[0.06] pt-1.5 text-[11px] text-white/55 tabular-nums">
              Partnership: {partnershipRuns} runs ({partnershipBalls} balls)
            </div>
          </div>
        )}

        <div className="mt-4">
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-white/50">
            This Over
          </div>
          <OverChips balls={scoreboard.currentOver} />
        </div>
      </div>
    </section>
  );
}
