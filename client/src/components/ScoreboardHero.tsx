import type { Ball, Scoreboard } from '../../../server/src/shared/types';
import type { ConnectionStatus } from '../hooks/useMatchSocket';

interface ScoreboardHeroProps {
  scoreboard: Scoreboard | null;
  status: ConnectionStatus;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function describeBallChip(ball: Ball): { label: string; ariaLabel: string; style: string } {
  if (ball.is_wicket) {
    return {
      label: 'W',
      ariaLabel: `Over ${ball.over_num} ball ${ball.ball_in_over}: Wicket, ${ball.dismissed_batter ?? ball.batter} out`,
      style: 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/50',
    };
  }
  if (ball.extra_type === 'wide') {
    const runs = Math.max(1, ball.runs_extras) + ball.runs_bat;
    return {
      label: `${runs}wd`,
      ariaLabel: `Over ${ball.over_num} delivery ${ball.ball_in_over}: Wide, ${runs} extra`,
      style: 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40',
    };
  }
  if (ball.extra_type === 'noball') {
    const runs = ball.runs_bat + Math.max(1, ball.runs_extras);
    return {
      label: `${runs}nb`,
      ariaLabel: `Over ${ball.over_num} delivery ${ball.ball_in_over}: No ball, ${runs} runs`,
      style: 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40',
    };
  }
  if (ball.runs_bat === 6) {
    return {
      label: '6',
      ariaLabel: `Over ${ball.over_num} ball ${ball.ball_in_over}: Six runs`,
      style: 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/60',
    };
  }
  if (ball.runs_bat === 4) {
    return {
      label: '4',
      ariaLabel: `Over ${ball.over_num} ball ${ball.ball_in_over}: Four runs`,
      style: 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/60',
    };
  }
  const total = ball.runs_bat + ball.runs_extras;
  return {
    label: total === 0 ? '•' : String(total),
    ariaLabel: `Over ${ball.over_num} ball ${ball.ball_in_over}: ${total === 0 ? 'Dot ball' : `${total} run${total === 1 ? '' : 's'}`}`,
    style: 'bg-slate-800/80 text-slate-200 ring-1 ring-white/10',
  };
}

function statusPillClasses(status: ConnectionStatus): string {
  if (status === 'Live') {
    return 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40';
  }
  if (status === 'Reconnecting') {
    return 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/40';
  }
  return 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/40';
}

export function ScoreboardHero({
  scoreboard,
  status,
  loading,
  error,
  onRetry,
}: ScoreboardHeroProps) {
  const activeBatters = scoreboard?.batters.filter((b) => !b.out).slice(-2) ?? [];
  const currentBowler = scoreboard?.bowlers[scoreboard.bowlers.length - 1];
  const battingTeam = scoreboard?.innings === 2 ? 'AUS' : 'IND';
  const bowlingTeam = scoreboard?.innings === 2 ? 'IND' : 'AUS';

  return (
    <section
      aria-label="Live Scoreboard"
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0f1c33] via-[#0c1424] to-[#0a221c] p-5 shadow-2xl ring-1 ring-white/10"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 items-center rounded-full bg-white/10 px-2.5 text-xs font-semibold tracking-wide text-slate-100">
            IND vs AUS • T20
          </span>
          {scoreboard && (
            <span className="text-xs font-medium text-slate-400">
              Innings {scoreboard.innings}
              {scoreboard.cycle ? ` • Match #${scoreboard.cycle}` : ''}
            </span>
          )}
        </div>

        <span
          role="status"
          aria-label={`Connection status: ${status}`}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${statusPillClasses(status)}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              status === 'Live'
                ? 'animate-pulse bg-emerald-400'
                : status === 'Reconnecting'
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
            }`}
          />
          {status}
        </span>
      </div>

      {loading && !scoreboard ? (
        <div className="mt-5 animate-pulse space-y-3" aria-busy="true">
          <div className="h-10 w-40 rounded-xl bg-white/10" />
          <div className="h-4 w-56 rounded bg-white/10" />
        </div>
      ) : error && !scoreboard ? (
        <div className="mt-4 rounded-2xl bg-rose-950/50 p-4 text-sm text-rose-200 ring-1 ring-rose-500/30">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      ) : scoreboard ? (
        <>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div aria-live="polite" aria-atomic="true">
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  {battingTeam}
                </span>
                <span className="tabular-nums text-4xl font-extrabold tracking-tight text-white">
                  {scoreboard.runs}/{scoreboard.wickets}
                </span>
                <span className="tabular-nums text-base font-semibold text-slate-300">
                  ({scoreboard.overs} ov)
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <span className="tabular-nums">
                  CRR <strong className="text-white">{scoreboard.runRate.toFixed(2)}</strong>
                </span>
                {scoreboard.innings === 2 && scoreboard.target != null && (
                  <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 font-semibold text-amber-300 ring-1 ring-amber-400/30">
                    Target {scoreboard.target + 1} (1st Inn: {scoreboard.target})
                  </span>
                )}
              </div>
            </div>

            <div className="text-right text-xs text-slate-400">
              <div>Bowling: <span className="font-semibold text-slate-200">{bowlingTeam}</span></div>
              {currentBowler && (
                <div className="mt-0.5 tabular-nums text-slate-300">
                  {currentBowler.name} • {currentBowler.wickets}/{currentBowler.runsConceded} ({currentBowler.overs})
                </div>
              )}
            </div>
          </div>

          {activeBatters.length > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-black/25 p-3 ring-1 ring-white/5">
              {activeBatters.map((b, idx) => (
                <div key={b.name} className="flex items-center justify-between text-xs">
                  <span className="truncate font-medium text-slate-100">
                    {b.name}
                    {idx === 0 ? '*' : ''}
                  </span>
                  <span className="tabular-nums font-semibold text-emerald-300">
                    {b.runs}({b.ballsFaced})
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              This Over
            </div>
            {scoreboard.currentOver.length === 0 ? (
              <p className="text-xs text-slate-400">Waiting for first delivery…</p>
            ) : (
              <ul
                aria-label="Current over deliveries"
                className="flex flex-wrap items-center gap-2"
              >
                {scoreboard.currentOver.map((ball) => {
                  const chip = describeBallChip(ball);
                  return (
                    <li key={ball.seq}>
                      <span
                        aria-label={chip.ariaLabel}
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-bold tabular-nums ${chip.style}`}
                      >
                        {chip.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
