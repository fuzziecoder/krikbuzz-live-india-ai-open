import type { Ball } from '../../../server/src/shared/types';

interface BallFeedProps {
  balls: Ball[];
  loading: boolean;
  error: string | null;
}

function getBallHighlight(ball: Ball): {
  badge: string;
  badgeClass: string;
  cardClass: string;
} {
  if (ball.is_wicket) {
    return {
      badge: 'W',
      badgeClass: 'bg-rose-500 text-white',
      cardClass: 'border-rose-500/40 bg-rose-950/25',
    };
  }
  if (ball.runs_bat === 6) {
    return {
      badge: '6',
      badgeClass: 'bg-emerald-500 text-slate-950',
      cardClass: 'border-emerald-500/40 bg-emerald-950/25',
    };
  }
  if (ball.runs_bat === 4) {
    return {
      badge: '4',
      badgeClass: 'bg-sky-500 text-slate-950',
      cardClass: 'border-sky-500/40 bg-sky-950/25',
    };
  }
  if (ball.extra_type) {
    return {
      badge: ball.extra_type === 'wide' ? 'WD' : 'NB',
      badgeClass: 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40',
      cardClass: 'border-white/5 bg-slate-900/70',
    };
  }
  return {
    badge: String(ball.runs_bat),
    badgeClass: 'bg-slate-800 text-slate-200',
    cardClass: 'border-white/5 bg-slate-900/70',
  };
}

export function BallFeed({ balls, loading, error }: BallFeedProps) {
  const newestFirst = [...balls].sort((a, b) => b.seq - a.seq).slice(0, 40);

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="rounded-3xl bg-slate-900/60 p-4 ring-1 ring-white/10"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
          Ball-by-Ball Feed
        </h2>
        <span className="text-xs text-slate-400 tabular-nums">{balls.length} balls</span>
      </div>

      {loading && balls.length === 0 ? (
        <div className="space-y-2.5 animate-pulse" aria-busy="true">
          <div className="h-14 rounded-2xl bg-white/5" />
          <div className="h-14 rounded-2xl bg-white/5" />
          <div className="h-14 rounded-2xl bg-white/5" />
        </div>
      ) : error && balls.length === 0 ? (
        <p className="rounded-2xl bg-rose-950/40 p-3 text-xs text-rose-200 ring-1 ring-rose-500/30">
          {error}
        </p>
      ) : newestFirst.length === 0 ? (
        <p className="rounded-2xl bg-slate-950/50 p-4 text-center text-xs text-slate-400">
          No deliveries yet. Waiting for the next ball…
        </p>
      ) : (
        <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
          {newestFirst.map((ball) => {
            const hl = getBallHighlight(ball);
            return (
              <li
                key={ball.seq}
                className={`flex items-start gap-3 rounded-2xl border p-3 transition-colors ${hl.cardClass}`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums ${hl.badgeClass}`}
                >
                  {hl.badge}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-100">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                      Inn {ball.innings} • {ball.over_num}.{ball.ball_in_over}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {ball.commentary ??
                      (ball.is_wicket
                        ? `Wicket! ${ball.dismissed_batter ?? ball.batter} (${ball.wicket_kind ?? 'out'}).`
                        : ball.extra_type
                          ? `${ball.extra_type} (+${Math.max(1, ball.runs_extras) + ball.runs_bat} runs).`
                          : `${ball.runs_bat} run${ball.runs_bat === 1 ? '' : 's'}.`)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
