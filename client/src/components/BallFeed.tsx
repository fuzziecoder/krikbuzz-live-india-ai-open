import { useState } from 'react';
import type { Ball } from '../../../server/src/shared/types';
import { Badge } from './Badge';
import { Skeleton } from './Skeleton';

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
      badgeClass: 'bg-amber-400 text-[#05070b] shadow-[0_0_12px_rgba(251,191,36,0.45)]',
      cardClass: 'border-amber-400/40 bg-amber-950/20',
    };
  }
  if (ball.runs_bat === 4) {
    return {
      badge: '4',
      badgeClass: 'bg-amber-300 text-[#05070b]',
      cardClass: 'border-amber-400/30 bg-amber-950/10',
    };
  }
  if (ball.extra_type) {
    return {
      badge: ball.extra_type === 'wide' ? 'WD' : 'NB',
      badgeClass: 'bg-transparent text-amber-200 ring-1 ring-amber-400/50',
      cardClass: 'border-white/10 bg-[#0b101b]',
    };
  }
  return {
    badge: String(ball.runs_bat),
    badgeClass: 'bg-white/10 text-slate-100',
    cardClass: 'border-white/5 bg-[#0b101b]',
  };
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function BallFeed({ balls, loading, error }: BallFeedProps) {
  const [limit, setLimit] = useState(60);
  const newestFirst = [...balls].sort((a, b) => b.seq - a.seq);
  const visibleBalls = newestFirst.slice(0, limit);
  const hasMore = newestFirst.length > limit;

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
          Ball-by-Ball Feed
        </h2>
        <span className="tabular-nums text-xs text-slate-400">{balls.length} balls</span>
      </div>

      {loading && balls.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : error && balls.length === 0 ? (
        <p className="rounded-2xl bg-rose-950/40 p-3 text-xs text-rose-200 ring-1 ring-rose-500/30">
          {error}
        </p>
      ) : visibleBalls.length === 0 ? (
        <p className="rounded-2xl bg-black/30 p-4 text-center text-xs text-slate-400">
          No deliveries yet. Waiting for the next ball…
        </p>
      ) : (
        <>
          <ul className="max-h-[32rem] space-y-2 overflow-y-auto pr-1">
            {visibleBalls.map((ball, idx) => {
              const hl = getBallHighlight(ball);
              const commentaryText =
                ball.commentary ??
                (ball.is_wicket
                  ? `Wicket! ${ball.dismissed_batter ?? ball.batter} (${ball.wicket_kind ?? 'out'}).`
                  : ball.extra_type
                    ? `${ball.extra_type} (+${Math.max(1, ball.runs_extras) + ball.runs_bat} runs).`
                    : `${ball.runs_bat} run${ball.runs_bat === 1 ? '' : 's'}.`);

              return (
                <li
                  key={ball.seq}
                  className={`animate-ball-in flex items-start gap-3 rounded-2xl border p-3 ${hl.cardClass}`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black tabular-nums ${hl.badgeClass}`}
                  >
                    {hl.badge}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">
                        {ball.over_num}.{ball.ball_in_over} • {ball.bowler} to {ball.batter}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {ball.commentary_source === 'llm' ? (
                          <Badge variant="ai">AI</Badge>
                        ) : ball.commentary_source === 'template' ? (
                          <Badge variant="auto">Auto</Badge>
                        ) : null}
                        {ball.created_at && (
                          <span className="tabular-nums text-[11px] text-slate-400">
                            {formatTime(ball.created_at)}
                          </span>
                        )}
                      </div>
                    </div>
                    <p
                      aria-live={idx === 0 ? 'polite' : undefined}
                      className="mt-1 text-xs leading-relaxed text-slate-300"
                    >
                      {commentaryText}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          {hasMore && (
            <button
              type="button"
              onClick={() => setLimit((prev) => prev + 60)}
              className="mt-3 w-full rounded-2xl bg-white/5 py-2 text-xs font-bold text-slate-200 ring-1 ring-white/10 hover:bg-white/10"
            >
              Load earlier deliveries
            </button>
          )}
        </>
      )}
    </section>
  );
}
