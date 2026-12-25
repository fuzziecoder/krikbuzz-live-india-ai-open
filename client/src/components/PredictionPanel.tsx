import { useState, type KeyboardEvent } from 'react';
import type {
  AuthUser,
  PredictionBucket,
  Scoreboard,
} from '../../../server/src/shared/types';
import { ApiError, submitPrediction } from '../api/client';
import { Badge } from './Badge';

export interface PredictionHistoryItem {
  key: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  points?: number;
}

interface PredictionPanelProps {
  matchId: string;
  scoreboard: Scoreboard | null;
  token: string | null;
  user: AuthUser | null;
  history: PredictionHistoryItem[];
  onPredicted: (item: PredictionHistoryItem) => void;
  onRequireAuth: () => void;
  onUnauthorized?: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; hint: string }> = [
  { value: '0-5', hint: 'Quiet over' },
  { value: '6-10', hint: 'Steady' },
  { value: '11+', hint: 'Big over' },
];

export function PredictionPanel({
  matchId,
  scoreboard,
  token,
  user,
  history,
  onPredicted,
  onRequireAuth,
  onUnauthorized,
}: PredictionPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const innings: 1 | 2 = scoreboard?.innings ?? 1;
  const currentOver =
    scoreboard && scoreboard.currentOver.length > 0
      ? scoreboard.currentOver[0].over_num
      : -1;
  const legalInCurrentOver =
    scoreboard?.currentOver.filter(
      (b) => b.extra_type !== 'wide' && b.extra_type !== 'noball',
    ).length ?? 0;
  const ballsLeftToLock = Math.max(0, 6 - legalInCurrentOver);
  const targetOver = currentOver + 1;
  const currentKey = `${innings}:${targetOver}`;
  const currentPick = history.find((h) => h.key === currentKey);
  const isLocked = Boolean(currentPick) || !scoreboard || currentOver < 0;

  async function handlePredict(bucket: PredictionBucket) {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await submitPrediction(matchId, token, { innings, over: targetOver, bucket });
      onPredicted({ key: currentKey, innings, over: targetOver, bucket });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        onPredicted({ key: currentKey, innings, over: targetOver, bucket });
      }
      setError(err instanceof Error ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCardKeyDown(e: KeyboardEvent<HTMLButtonElement>, bucket: PredictionBucket) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void handlePredict(bucket);
    }
  }

  return (
    <section
      aria-label="Over predictions"
      className="rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
          Predict Next Over
        </h2>
        <Badge variant="lime">
          {currentOver >= 0 ? `Inn ${innings} • Over ${targetOver}` : 'Waiting'}
        </Badge>
      </div>

      <p className="mt-1 text-xs text-slate-400">
        {currentPick
          ? `Locked for Over ${targetOver}`
          : currentOver >= 0
            ? `Locks in ${ballsLeftToLock} legal ball${ballsLeftToLock === 1 ? '' : 's'} • +10 exact / +3 adjacent`
            : 'Waiting for over to begin'}
      </p>

      <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Over run buckets">
        {BUCKETS.map(({ value, hint }) => {
          const picked = currentPick?.bucket === value;
          return (
            <button
              key={value}
              type="button"
              disabled={submitting || isLocked}
              onClick={() => void handlePredict(value)}
              onKeyDown={(e) => handleCardKeyDown(e, value)}
              aria-pressed={picked}
              className={`flex flex-col items-center justify-center rounded-2xl px-2 py-3 text-center transition ${
                picked
                  ? 'bg-[#c4f53b] text-[#05070b] ring-2 ring-white/70'
                  : isLocked
                    ? 'cursor-not-allowed bg-white/[0.03] text-slate-500 ring-1 ring-white/5'
                    : 'bg-white/[0.06] text-white ring-1 ring-white/10 hover:bg-[#c4f53b]/20 hover:ring-[#c4f53b]/60'
              }`}
            >
              <span className="tabular-nums text-sm font-black">{value}</span>
              <span
                className={`mt-0.5 text-[10px] font-medium ${
                  picked ? 'text-[#05070b]/80' : 'text-slate-400'
                }`}
              >
                {hint}
              </span>
            </button>
          );
        })}
      </div>

      {!user ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[14px] bg-[#1a1816] px-3.5 py-2.5 ring-1 ring-white/[0.06]">
          <span className="text-xs text-white/70">Sign in to predict and chat</span>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-full bg-[#F2F25A] px-3 py-1 text-[11px] font-bold text-[#121110]"
          >
            Sign in
          </button>
        </div>
      ) : null}

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {history.length > 0 && (
        <div className="mt-3 border-t border-white/10 pt-3">
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Your Recent Picks
          </div>
          <ul className="space-y-1.5">
            {history.slice(0, 5).map((item) => (
              <li
                key={item.key}
                className="flex items-center justify-between rounded-xl bg-black/30 px-3 py-1.5 text-xs ring-1 ring-white/5"
              >
                <span className="text-slate-300 tabular-nums">
                  Inn {item.innings} • Over {item.over} ({item.bucket})
                </span>
                {item.points !== undefined ? (
                  <Badge variant={item.points === 10 ? 'lime' : item.points === 3 ? 'gold' : 'neutral'}>
                    +{item.points}
                  </Badge>
                ) : (
                  <Badge variant="neutral">Pending</Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
