interface ToastProps {
  message: string | null;
  variant?: 'error' | 'info';
  onDismiss: () => void;
}

export function Toast({ message, variant = 'info', onDismiss }: ToastProps) {
  if (!message) return null;

  const style =
    variant === 'error'
      ? 'bg-rose-950/95 text-rose-100 ring-rose-500/50'
      : 'bg-[#0e1522]/95 text-slate-100 ring-[#c4f53b]/40';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-2.5 text-xs font-medium shadow-2xl ring-1 lg:bottom-6 ${style}`}
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-bold hover:bg-white/20"
      >
        ×
      </button>
    </div>
  );
}
