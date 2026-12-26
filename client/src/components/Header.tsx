import { useEffect, useRef, useState } from 'react';
import type { AiStatus, AuthUser } from '../../../server/src/shared/types';
import type { ConnectionStatus } from '../hooks/useMatchSocket';
import { Badge } from './Badge';
import type { NavSection } from './BottomNav';
import { GridIcon } from './Icons';

interface HeaderProps {
  user: AuthUser | null;
  userPoints: number;
  status: ConnectionStatus;
  aiStatus: AiStatus | null;
  onGoHome: () => void;
  onNavigate: (section: NavSection) => void;
  onRefreshAiStatus: () => Promise<AiStatus | null>;
  onOpenAuth: () => void;
  onLogout: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'KB';
}

function formatAiStatus(aiStatus: AiStatus | null): string {
  if (!aiStatus) return 'AI: Loading…';
  const provider = aiStatus.provider.charAt(0).toUpperCase() + aiStatus.provider.slice(1);
  return `AI: ${provider} • ${aiStatus.llmCalls} calls • ${aiStatus.fallbacks} fallbacks`;
}

const MENU_NAV_ITEMS: ReadonlyArray<{ id: NavSection; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'live', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

export function Header({
  user,
  userPoints,
  status,
  aiStatus,
  onGoHome,
  onNavigate,
  onRefreshAiStatus,
  onOpenAuth,
  onLogout,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshingAi, setRefreshingAi] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    }

    function handlePointerDown(e: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [menuOpen]);

  function handleSelectNav(section: NavSection) {
    setMenuOpen(false);
    onNavigate(section);
  }

  async function handleRefreshAi() {
    setRefreshingAi(true);
    try {
      await onRefreshAiStatus();
    } finally {
      setRefreshingAi(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#121110]/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Krikbuzz Live Home"
            className="btn-press shrink-0 whitespace-nowrap rounded-lg text-sm font-bold tracking-tight text-white hover:opacity-90 sm:text-base"
          >
            Krikbuzz <span className="text-[#F2F25A]">Live</span>
          </button>

          {user && (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F2F25A] text-[11px] font-black text-[#121110] sm:h-8 sm:w-8 sm:text-xs"
              >
                {getInitials(user.name || user.email)}
              </span>
              <span className="hidden max-w-[110px] truncate text-xs font-bold text-white min-[400px]:inline">
                {user.name || user.email}
              </span>
              <span className="whitespace-nowrap rounded-full bg-[#232120] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#F2F25A] ring-1 ring-white/[0.06]">
                {userPoints} pts
              </span>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Badge
              variant={
                status === 'Live' ? 'live' : status === 'Reconnecting' ? 'reconnecting' : 'offline'
              }
              ariaLabel={`WebSocket connection: ${status}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status === 'Live'
                    ? 'animate-pulse bg-[#22c55e]'
                    : status === 'Reconnecting'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
              />
              {status}
            </Badge>
          </div>
        </div>

        <div ref={menuContainerRef} className="relative flex shrink-0 items-center gap-2">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              className="btn-press hidden rounded-full bg-[#232120] px-3 py-1.5 text-xs font-bold text-white/80 ring-1 ring-white/[0.06] hover:text-white sm:inline-flex"
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="btn-press hidden rounded-full bg-[#F2F25A] px-3.5 py-1.5 text-xs font-bold text-[#121110] hover:bg-[#ECEB4A] sm:inline-flex"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-controls="header-nav-menu"
            aria-label="Open navigation menu"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#232120] text-white/80 ring-1 ring-white/[0.06] hover:text-white"
          >
            <GridIcon className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              id="header-nav-menu"
              role="menu"
              aria-label="Navigation menu"
              className="absolute right-0 top-10 z-50 w-60 overflow-hidden rounded-[20px] bg-[#232120] p-1.5 shadow-2xl ring-1 ring-white/10"
            >
              {MENU_NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelectNav(item.id)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold text-white/90 hover:bg-white/10 hover:text-white"
                >
                  <span>{item.label}</span>
                </button>
              ))}

              <div className="my-1 border-t border-white/[0.08]" />

              <button
                type="button"
                role="menuitem"
                onClick={() => void handleRefreshAi()}
                className="flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-left hover:bg-white/10"
              >
                <span className="text-xs font-bold text-white/90">
                  AI status {refreshingAi ? '…' : ''}
                </span>
                <span className="text-[11px] tabular-nums text-white/60">
                  {formatAiStatus(aiStatus)}
                </span>
              </button>

              <div className="my-1 border-t border-white/[0.08]" />

              {user ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-300 hover:bg-white/10"
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAuth();
                  }}
                  className="flex w-full items-center rounded-xl px-3 py-2 text-left text-xs font-bold text-[#F2F25A] hover:bg-white/10"
                >
                  Sign in
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
