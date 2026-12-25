import { useState, type KeyboardEvent } from 'react';
import type { Scoreboard } from '../../../server/src/shared/types';
import { BellIcon, StarIcon } from './Icons';
import { PillButton } from './PillButton';
import { TeamBadge } from './TeamBadge';

interface MatchCardProps {
  scoreboard: Scoreboard | null;
  watching: number;
  onOpenMatch: () => void;
}

export function MatchCard({ scoreboard, watching, onOpenMatch }: MatchCardProps) {
  const [reminded, setReminded] = useState(false);
  const [starred, setStarred] = useState(false);

  const indLine =
    scoreboard && scoreboard.innings === 1
      ? `${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs} ov)`
      : scoreboard && scoreboard.innings === 2 && scoreboard.target != null
        ? `${scoreboard.target} (1st Inn)`
        : 'Live';

  const ausLine =
    scoreboard && scoreboard.innings === 2
      ? `${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs} ov)`
      : 'Yet to bat';

  function handleCardKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenMatch();
    }
  }

  return (
    <article
      tabIndex={0}
      role="button"
      aria-label="Open India vs Australia Live Match Centre"
      onClick={onOpenMatch}
      onKeyDown={handleCardKeyDown}
      className="btn-press relative cursor-pointer overflow-hidden rounded-[28px] bg-gradient-to-br from-[#C4161C] via-[#a91318] to-[#8E0F14] p-5 text-white shadow-[0_18px_45px_rgba(196,22,28,0.35)] ring-1 ring-white/15"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-white/90">India vs Australia</div>
          <span className="mt-1 inline-block rounded-full bg-black/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/80">
            T20
          </span>
        </div>

        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            aria-label={reminded ? 'Mute match alerts' : 'Enable match alerts'}
            aria-pressed={reminded}
            onClick={() => setReminded((v) => !v)}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
              reminded ? 'bg-[#F2F25A] text-[#121110]' : 'bg-black/30 text-white hover:bg-black/45'
            }`}
          >
            <BellIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={starred ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={starred}
            onClick={() => setStarred((v) => !v)}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
              starred ? 'bg-[#F2F25A] text-[#121110]' : 'bg-black/30 text-white hover:bg-black/45'
            }`}
          >
            <StarIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Team badges & VS */}
      <div className="my-5 flex items-center justify-center gap-5">
        <TeamBadge code="IND" size="lg" />
        <div className="flex flex-col items-center gap-1.5">
          <span className="text-xs font-black tracking-widest text-white/80">VS</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2.5 py-0.5 text-[10px] font-bold text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#22c55e]" />
            Live
          </span>
        </div>
        <TeamBadge code="AUS" size="lg" />
      </div>

      {/* Two score rows */}
      <div className="space-y-2 rounded-[14px] bg-black/20 px-3.5 py-2.5 text-xs ring-1 ring-white/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <TeamBadge code="IND" size="sm" />
            <span>India</span>
          </div>
          <span className="tabular-nums font-extrabold text-white">{indLine}</span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <TeamBadge code="AUS" size="sm" />
            <span>Australia</span>
          </div>
          <span className="tabular-nums font-bold text-white/85">{ausLine}</span>
        </div>
      </div>

      {/* Bottom watching pill + chevron handle */}
      <div className="mt-4 flex items-center justify-between gap-2">
        {watching > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 text-[11px] font-semibold text-white/90">
            <span className="h-2 w-2 rounded-full bg-[#F2F25A]" />
            <span className="tabular-nums">{watching} watching</span>
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-white/75">Tap to open Match Centre</span>
        )}
        <span
          aria-hidden="true"
          className="inline-flex items-center gap-1 rounded-full bg-black/30 px-3 py-1 text-xs font-black tracking-widest text-white"
        >
          ›››
        </span>
      </div>
    </article>
  );
}

const UPCOMING_FIXTURES = [
  { id: 'u1', title: 'ENG vs SA', subtitle: '2nd T20I • Tomorrow 19:30', teamA: 'ENG', teamB: 'SA' },
  { id: 'u2', title: 'NZ vs PAK', subtitle: '1st T20I • Fri 18:00', teamA: 'NZ', teamB: 'PAK' },
] as const;

export function ComingSoonSection({ onJoinLive }: { onJoinLive: () => void }) {
  return (
    <section aria-label="Coming Soon" className="space-y-3">
      <h2 className="text-[22px] font-bold tracking-tight text-white">Coming Soon</h2>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {UPCOMING_FIXTURES.map((f) => (
          <div
            key={f.id}
            className="min-w-[210px] flex-1 rounded-[22px] bg-[#232120] p-3.5 ring-1 ring-white/[0.06]"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/70">
                Upcoming
              </span>
              <div className="flex -space-x-1.5">
                <TeamBadge code={f.teamA} size="sm" />
                <TeamBadge code={f.teamB} size="sm" />
              </div>
            </div>
            <div className="mt-3 text-sm font-bold text-white">{f.title}</div>
            <div className="mt-0.5 text-[11px] text-white/60">{f.subtitle}</div>
          </div>
        ))}
      </div>

      <PillButton type="button" variant="yellow" onClick={onJoinLive} className="w-full">
        Join Live Match
      </PillButton>
    </section>
  );
}
