import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface PillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  leadingHandle?: boolean;
  trailingChevrons?: boolean;
  variant?: 'yellow' | 'dark' | 'red';
}

export function PillButton({
  children,
  leadingHandle = false,
  trailingChevrons = false,
  variant = 'yellow',
  className = '',
  ...rest
}: PillButtonProps) {
  const palette =
    variant === 'yellow'
      ? 'bg-[#F2F25A] text-[#121110] hover:bg-[#ECEB4A]'
      : variant === 'red'
        ? 'bg-[#C4161C] text-white hover:bg-[#a91217]'
        : 'bg-[#232120] text-white ring-1 ring-white/10 hover:bg-[#2c2928]';

  return (
    <button
      {...rest}
      className={`btn-press inline-flex items-center justify-between gap-3 rounded-full px-4 py-3 text-sm font-bold disabled:opacity-50 ${palette} ${className}`}
    >
      {leadingHandle ? (
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#121110] text-[#F2F25A]"
        >
          ›
        </span>
      ) : (
        <span className="w-0" />
      )}
      <span className="flex-1 text-center">{children}</span>
      {trailingChevrons ? (
        <span aria-hidden="true" className="text-xs font-black tracking-widest opacity-80">
          ›››
        </span>
      ) : (
        <span className="w-0" />
      )}
    </button>
  );
}
