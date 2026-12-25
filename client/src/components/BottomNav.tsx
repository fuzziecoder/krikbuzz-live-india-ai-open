import type { ReactNode } from 'react';
import { ChatIcon, HomeIcon, PlayIcon, SparkleIcon, TrophyIcon } from './Icons';

export type NavSection = 'home' | 'live' | 'predict' | 'chat' | 'ask';

interface BottomNavProps {
  active: NavSection;
  onChange: (section: NavSection) => void;
}

const ITEMS: Array<{
  id: NavSection;
  label: string;
  renderIcon: (cls: string) => ReactNode;
}> = [
  { id: 'home', label: 'Home', renderIcon: (c) => <HomeIcon className={c} /> },
  { id: 'live', label: 'Live', renderIcon: (c) => <PlayIcon className={c} /> },
  { id: 'predict', label: 'Predict', renderIcon: (c) => <TrophyIcon className={c} /> },
  { id: 'chat', label: 'Chat', renderIcon: (c) => <ChatIcon className={c} /> },
  { id: 'ask', label: 'Ask', renderIcon: (c) => <SparkleIcon className={c} /> },
];

export function BottomNav({ active, onChange }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-3 z-30 mx-auto max-w-[390px] px-4 lg:hidden"
    >
      <div className="grid grid-cols-5 items-center gap-1 rounded-full bg-[#1a1816]/95 p-1.5 shadow-2xl ring-1 ring-white/10 backdrop-blur">
        {ITEMS.map((item) => {
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(item.id)}
              className={`btn-press flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[10px] font-bold transition ${
                isActive ? 'bg-[#F2F25A] text-[#121110]' : 'text-white/60 hover:text-white'
              }`}
            >
              {item.renderIcon('h-4 w-4')}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
