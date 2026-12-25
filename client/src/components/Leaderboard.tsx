import type { AuthUser, LeaderboardEntry } from '../../../server/src/shared/types';
import { Skeleton } from './Skeleton';

interface LeaderboardProps {
  entries: LeaderboardEntry[];
  currentUser: AuthUser | null;
  loading: boolean;
  error: string | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'FN';
}

export function Leaderboard({ entries, currentUser, loading, error }: LeaderboardProps) {
  return (
    <section
      aria-label="Prediction leaderboard"
      className="rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <h2 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-200">
        Leaderboard
      </h2>

      {loading && entries.length === 0 ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : error ? (
        <p className="text-xs text-rose-300">{error}</p>
      ) : entries.length === 0 ? (
        <p className="rounded-2xl bg-black/30 p-4 text-center text-xs text-slate-400">
          No scored predictions yet
        </p>
      ) : (
        <ol className="space-y-1.5">
          {entries.slice(0, 10).map((entry) => {
            const isCurrent = currentUser?.id === entry.userId;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between rounded-2xl px-3 py-2 text-xs ring-1 ${
                  isCurrent
                    ? 'bg-[#c4f53b]/15 ring-[#c4f53b]/50'
                    : 'bg-black/30 ring-white/5'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="tabular-nums text-[11px] font-black text-slate-400 w-4">
                    #{entry.rank}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${
                      isCurrent
                        ? 'bg-[#c4f53b] text-[#05070b]'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {getInitials(entry.name)}
                  </span>
                  <span className="truncate font-semibold text-white">
                    {entry.name}
                    {isCurrent ? ' (You)' : ''}
                  </span>
                </div>
                <span className="shrink-0 tabular-nums font-black text-[#c4f53b]">
                  {entry.points} pts
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
