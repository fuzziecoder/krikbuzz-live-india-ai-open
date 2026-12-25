import type { Scoreboard } from '../../../server/src/shared/types';
import { Badge } from './Badge';
import { OverChips } from './OverChips';
import { Skeleton } from './Skeleton';

interface ScoreCardProps {
  scoreboard: Scoreboard | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function TeamBadge({ code, gradient }: { code: string; gradient: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br ${gradient} text-xs font-black tracking-wider text-white shadow-lg ring-1 ring-white/20`}
    >
      {code}
    </span>
  );
}

export function ScoreCard({ scoreboard, loading, error, onRetry }: ScoreCardProps) {
  if (loading && !scoreboard) {
    return (
      <section
        aria-label="Live Scoreboard"
        className="rounded-3xl bg-[#0b101b] p-5 ring-1 ring-white/10"
      >
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-6 w-36" />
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
        className="rounded-3xl bg-rose-950/40 p-5 text-sm text-rose-100 ring-1 ring-rose-500/40"
      >
        <p>{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-xl bg-rose-500/25 px-3.5 py-1.5 text-xs font-bold hover:bg-rose-500/35"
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
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0e1726] via-[#090e18] to-[#0d1912] p-5 shadow-2xl ring-1 ring-white/10"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <TeamBadge
            code={battingCode}
            gradient={
              battingCode === 'IND'
                ? 'from-sky-500 to-indigo-700'
                : 'from-amber-400 to-emerald-700'
            }
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-white">{battingCode}</span>
              <span className="text-xs text-slate-400">vs</span>
              <span className="text-xs font-bold text-slate-300">{bowlingCode}</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Innings {scoreboard.innings} of 2
              {scoreboard.cycle ? ` • Match #${scoreboard.cycle}` : ''}
            </p>
          </div>
        </div>

        <Badge variant="lime">T20 LIVE</Badge>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div aria-live="polite" aria-atomic="true">
          <div className="flex items-baseline gap-2.5">
            <span className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl">
              {scoreboard.runs}/{scoreboard.wickets}
            </span>
            <span className="tabular-nums text-lg font-semibold text-slate-300">
              ({scoreboard.overs})
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
            <span className="tabular-nums">
              CRR <strong className="text-[#c4f53b]">{scoreboard.runRate.toFixed(2)}</strong>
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
          <div className="rounded-2xl bg-black/30 px-3 py-2 text-right text-xs ring-1 ring-white/5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Bowler</div>
            <div className="font-semibold text-slate-100">{currentBowler.name}</div>
            <div className="tabular-nums text-slate-300">
              {currentBowler.wickets}/{currentBowler.runsConceded} ({currentBowler.overs}) • Econ{' '}
              {currentBowler.economy.toFixed(1)}
            </div>
          </div>
        )}
      </div>

      {activeBatters.length > 0 && (
        <div className="mt-4 rounded-2xl bg-black/35 p-3 ring-1 ring-white/5">
          <div className="grid grid-cols-2 gap-3">
            {activeBatters.map((b, idx) => (
              <div key={b.name} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-semibold text-white">
                  {b.name}
                  {idx === 0 ? <span className="text-[#c4f53b]">*</span> : ''}
                </span>
                <span className="shrink-0 tabular-nums font-bold text-[#c4f53b]">
                  {b.runs}
                  <span className="font-normal text-slate-400">({b.ballsFaced})</span>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 border-t border-white/5 pt-1.5 text-[11px] text-slate-400 tabular-nums">
            Partnership: {partnershipRuns} runs ({partnershipBalls} balls)
          </div>
        </div>
      )}

      <div className="mt-4">
        <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          This Over
        </div>
        <OverChips balls={scoreboard.currentOver} />
      </div>
    </section>
  );
}
