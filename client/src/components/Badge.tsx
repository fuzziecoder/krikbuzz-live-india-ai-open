import type { ReactNode } from 'react';

export type BadgeVariant =
  | 'live'
  | 'reconnecting'
  | 'offline'
  | 'lime'
  | 'gold'
  | 'wicket'
  | 'ai'
  | 'auto'
  | 'neutral';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  live: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40',
  reconnecting: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/40',
  offline: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/40',
  lime: 'bg-[#c4f53b]/15 text-[#c4f53b] ring-1 ring-[#c4f53b]/40',
  gold: 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/50',
  wicket: 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/50',
  ai: 'bg-[#c4f53b]/20 text-[#d9ff66] ring-1 ring-[#c4f53b]/50',
  auto: 'bg-slate-800 text-slate-300 ring-1 ring-white/15',
  neutral: 'bg-white/10 text-slate-200 ring-1 ring-white/10',
};

interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function Badge({
  variant = 'neutral',
  children,
  className = '',
  ariaLabel,
}: BadgeProps) {
  return (
    <span
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
