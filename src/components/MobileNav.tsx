import {Home, Lock, MessageSquare, PlusCircle, LogIn} from 'lucide-react';
import type {AppScreen} from '../types/stealth.ts';

interface MobileNavProps {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
}

const MOBILE_TABS: ReadonlyArray<{
  id: AppScreen;
  label: string;
  Icon: typeof Home;
}> = [
  {id: 'landing', label: 'Home', Icon: Home},
  {id: 'create', label: 'Create', Icon: PlusCircle},
  {id: 'join', label: 'Join', Icon: LogIn},
  {id: 'chat', label: 'Chat', Icon: MessageSquare},
  {id: 'security', label: 'Security', Icon: Lock},
];

export function MobileNav({activeScreen, onNavigate}: MobileNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/80 bg-[#090D16]/95 backdrop-blur-md pb-safe md:hidden"
    >
      <div className="grid h-[52px] grid-cols-5 items-center">
        {MOBILE_TABS.map(({id, label, Icon}) => {
          const isActive = activeScreen === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
                isActive ? 'text-indigo-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
