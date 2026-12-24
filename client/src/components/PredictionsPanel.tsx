import { useState } from 'react';
import type {
  AuthUser,
  LeaderboardEntry,
  PredictionBucket,
  Scoreboard,
} from '../../../server/src/shared/types';
import { ApiError, submitPrediction } from '../api/client';

interface PredictionsPanelProps {
  matchId: string;
  scoreboard: Scoreboard | null;
  token: string | null;
  user: AuthUser | null;
  leaderboard: LeaderboardEntry[];
  leaderboardLoading: boolean;
  leaderboardError: string | null;
  lastScoredNotice: string | null;
}

const BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

export function PredictionsPanel({
  matchId,
  scoreboard,
  token,
  user,
  leaderboard,
  leaderboardLoading,
  leaderboardError,
  lastScoredNotice,
}: PredictionsPanelProps) {
  const [predictedKey, setPredictedKey] = useState<string | null>(null);
  const [predictedBucket, setPredictedBucket] = useState<PredictionBucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const innings: 1 | 2 = scoreboard?.innings ?? 1;
  const currentOver =
    scoreboard && scoreboard.currentOver.length > 0
      ? scoreboard.currentOver[0].over_num
      : -1;
  const targetOver = currentOver + 1;
  const currentKey = `${innings}:${targetOver}`;
  const isLocked = predictedKey === currentKey || !scoreboard || currentOver < 0;

  async function handlePredict(bucket: PredictionBucket) {
    if (!token || !user) {
      setError('Sign in above to submit an over prediction.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await submitPrediction(matchId, token, { innings, over: targetOver, bucket });
      setPredictedKey(currentKey);
      setPredictedBucket(bucket);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setPredictedKey(currentKey);
      }
      setError(err instanceof Error ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Over predictions and leaderboard"
      className="space-y-4 rounded-3xl bg-slate-900/60 p-4 ring-1 ring-white/10"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
            Predict Next Over
          </h2>
          <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-400/30">
            {currentOver >= 0 ? `Inn ${innings} • Over ${targetOver}` : 'Waiting'}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Exact bucket = 10 pts • Adjacent = 3 pts. Locks when Over {targetOver} begins.
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Over run buckets">
          {BUCKETS.map((bucket) => {
            const chosen = predictedKey === currentKey && predictedBucket === bucket;
            return (
              <button
                key={bucket}
                type="button"
                disabled={submitting || isLocked}
                onClick={() => void handlePredict(bucket)}
                className={`rounded-2xl py-2.5 text-sm font-bold tabular-nums transition ${
                  chosen
                    ? 'bg-emerald-500 text-slate-950 ring-2 ring-emerald-300'
                    : isLocked
                      ? 'cursor-not-allowed bg-slate-800/60 text-slate-500 ring-1 ring-white/5'
                      : 'bg-slate-800 text-slate-100 ring-1 ring-white/10 hover:bg-indigo-500/20 hover:ring-indigo-400/50'
                }`}
              >
                {bucket} runs
              </button>
            );
          })}
        </div>

        {predictedKey === currentKey && (
          <p className="mt-2 text-xs font-medium text-emerald-300">
            Locked in{predictedBucket ? `: ${predictedBucket} runs` : ''} for Over {targetOver}.
          </p>
        )}
        {!user && (
          <p className="mt-2 text-xs text-slate-400">Sign in to predict and appear on the leaderboard.</p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs text-rose-300">
            {error}
          </p>
        )}
        {lastScoredNotice && (
          <p className="mt-2 rounded-xl bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300 ring-1 ring-emerald-400/30">
            {lastScoredNotice}
          </p>
        )}
      </div>

      <div className="border-t border-white/10 pt-3">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          Leaderboard
        </h3>
        {leaderboardLoading && leaderboard.length === 0 ? (
          <div className="h-16 animate-pulse rounded-2xl bg-white/5" />
        ) : leaderboardError ? (
          <p className="text-xs text-rose-300">{leaderboardError}</p>
        ) : leaderboard.length === 0 ? (
          <p className="text-xs text-slate-400">No scored predictions yet.</p>
        ) : (
          <ol className="space-y-1.5">
            {leaderboard.slice(0, 8).map((entry) => (
              <li
                key={entry.userId}
                className="flex items-center justify-between rounded-xl bg-slate-950/60 px-3 py-2 text-xs ring-1 ring-white/5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold tabular-nums text-slate-200">
                    {entry.rank}
                  </span>
                  <span className="font-medium text-slate-100">{entry.name}</span>
                </div>
                <span className="tabular-nums font-bold text-emerald-300">
                  {entry.points} pts
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
