interface TeamBadgeProps {
  code: string;
  size?: 'sm' | 'md' | 'lg';
}

const TEAM_GRADIENTS: Record<string, string> = {
  IND: 'from-sky-500 via-blue-600 to-indigo-800',
  AUS: 'from-amber-400 via-amber-500 to-emerald-700',
  ENG: 'from-rose-500 via-red-600 to-blue-800',
  SA: 'from-emerald-500 via-green-600 to-amber-500',
  NZ: 'from-slate-600 via-slate-800 to-black',
  PAK: 'from-emerald-600 via-green-700 to-emerald-950',
};

export function TeamBadge({ code, size = 'md' }: TeamBadgeProps) {
  const dims =
    size === 'lg'
      ? 'h-14 w-14 text-sm'
      : size === 'sm'
        ? 'h-7 w-7 text-[10px]'
        : 'h-10 w-10 text-xs';
  const gradient = TEAM_GRADIENTS[code.toUpperCase()] ?? 'from-slate-500 to-slate-800';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${gradient} ${dims} font-black tracking-wider text-white shadow-lg ring-2 ring-white/20`}
    >
      {code.toUpperCase()}
    </span>
  );
}
