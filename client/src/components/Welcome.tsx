import { PillButton } from './PillButton';

interface WelcomeProps {
  onContinue: () => void;
}

export function Welcome({ onContinue }: WelcomeProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#121110] p-4">
      <section
        aria-label="Welcome to Krikbuzz Live"
        className="relative flex min-h-[680px] w-full max-w-[390px] flex-col justify-between overflow-hidden rounded-[28px] bg-gradient-to-b from-[#1a1816] via-[#141210] to-[#121110] p-6 shadow-2xl ring-1 ring-white/[0.08]"
      >
        {/* Warm atmospheric glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 top-24 h-64 w-64 rounded-full bg-[#C4161C]/25 blur-3xl"
        />

        <div className="relative z-10 flex items-start justify-between gap-2">
          <div>
            <h1 className="text-[36px] font-bold leading-[1.04] tracking-tight text-white">
              Daily Cricket{' '}
              <span className="inline-block rounded-xl bg-[#F2F25A] px-2 py-0.5 text-[#121110]">
                Thrills
              </span>
            </h1>
            <p className="mt-3 max-w-[230px] text-sm leading-snug text-white/60">
              Catch every score as it happens
            </p>
          </div>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/80 hover:bg-white/20"
          >
            Skip
          </button>
        </div>

        {/* Left feature list + CSS cricket silhouette illustration */}
        <div className="relative z-10 my-6 flex items-center justify-between gap-4">
          <ul className="space-y-4">
            <li>
              <div className="text-[11px] uppercase tracking-wider text-white/50">Video</div>
              <div className="text-sm font-bold text-white">Tutorials</div>
            </li>
            <li>
              <div className="text-[11px] uppercase tracking-wider text-white/50">Fantasy</div>
              <div className="text-sm font-bold text-white">Tips</div>
            </li>
            <li>
              <div className="text-[11px] uppercase tracking-wider text-white/50">Match</div>
              <div className="text-sm font-bold text-white">Recap</div>
            </li>
          </ul>

          {/* Pure CSS geometric cricket silhouette & pitch arc */}
          <div
            aria-hidden="true"
            className="relative flex h-56 w-44 items-end justify-center overflow-hidden rounded-[28px] bg-gradient-to-t from-[#8E0F14]/80 via-[#2a1515] to-[#1d1b1a] p-4 ring-1 ring-white/10"
          >
            {/* Stumps */}
            <div className="flex gap-1.5 pb-1">
              <div className="h-20 w-1.5 rounded-full bg-[#F2F25A]/80" />
              <div className="h-20 w-1.5 rounded-full bg-[#F2F25A]/80" />
              <div className="h-20 w-1.5 rounded-full bg-[#F2F25A]/80" />
            </div>
            {/* Cricket ball */}
            <div className="absolute right-5 top-8 h-9 w-9 rounded-full bg-gradient-to-br from-[#ff4d54] to-[#8E0F14] shadow-[0_0_24px_rgba(196,22,28,0.8)] ring-1 ring-white/30" />
            {/* Bat silhouette */}
            <div className="absolute bottom-8 left-7 h-28 w-4 -rotate-12 rounded-t-md rounded-b-xl bg-gradient-to-b from-[#F2F25A] to-[#b8b732] opacity-90 shadow-lg" />
          </div>
        </div>

        <div className="relative z-10">
          <PillButton
            type="button"
            variant="yellow"
            leadingHandle
            trailingChevrons
            onClick={onContinue}
            className="w-full"
          >
            Continue
          </PillButton>
        </div>
      </section>
    </div>
  );
}
