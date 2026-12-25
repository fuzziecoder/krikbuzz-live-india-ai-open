import type { Ball } from '../../../server/src/shared/types';

interface OverChipsProps {
  balls: readonly Ball[];
}

function chipPresentation(ball: Ball): { label: string; ariaLabel: string; style: string } {
  if (ball.is_wicket) {
    return {
      label: 'W',
      ariaLabel: `Wicket, ${ball.dismissed_batter ?? ball.batter} out`,
      style: 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/70',
    };
  }
  if (ball.extra_type === 'wide') {
    const runs = Math.max(1, ball.runs_extras) + ball.runs_bat;
    return {
      label: `${runs}wd`,
      ariaLabel: `Wide, ${runs} extra${runs === 1 ? '' : 's'}`,
      style: 'bg-transparent text-amber-200 ring-1 ring-amber-400/60',
    };
  }
  if (ball.extra_type === 'noball') {
    const runs = ball.runs_bat + Math.max(1, ball.runs_extras);
    return {
      label: `${runs}nb`,
      ariaLabel: `No ball, ${runs} run${runs === 1 ? '' : 's'}`,
      style: 'bg-transparent text-amber-200 ring-1 ring-amber-400/60',
    };
  }
  if (ball.runs_bat === 6) {
    return {
      label: '6',
      ariaLabel: 'Six runs',
      style:
        'bg-amber-400/30 text-amber-100 ring-1 ring-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.45)]',
    };
  }
  if (ball.runs_bat === 4) {
    return {
      label: '4',
      ariaLabel: 'Four runs',
      style: 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/60',
    };
  }
  const total = ball.runs_bat + ball.runs_extras;
  return {
    label: total === 0 ? '•' : String(total),
    ariaLabel: total === 0 ? 'Dot ball' : `${total} run${total === 1 ? '' : 's'}`,
    style: 'bg-white/[0.06] text-slate-200 ring-1 ring-white/10',
  };
}

export function OverChips({ balls }: OverChipsProps) {
  if (balls.length === 0) {
    return <p className="text-xs text-slate-400">Waiting for first delivery…</p>;
  }

  return (
    <ul aria-label="Current over deliveries" className="flex flex-wrap items-center gap-2">
      {balls.map((ball) => {
        const chip = chipPresentation(ball);
        return (
          <li key={ball.seq}>
            <span
              aria-label={chip.ariaLabel}
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-extrabold tabular-nums ${chip.style}`}
            >
              {chip.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
