import type {AppScreen} from '../types/stealth.ts';

interface NavbarProps {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
}

const NAV_ITEMS: ReadonlyArray<{id: AppScreen; label: string}> = [
  {id: 'landing', label: 'Overview'},
  {id: 'create', label: 'Create Room'},
  {id: 'join', label: 'Join Room'},
  {id: 'chat', label: 'Chat'},
  {id: 'security', label: 'Security'},
];

export function Navbar({activeScreen, onNavigate}: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 h-12 md:h-16 border-b border-slate-800/80 bg-[#090D16]/95">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="group flex items-center gap-2 text-left font-display text-base font-bold uppercase tracking-[0.18em] text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm"
        >
          <span className="inline-block h-2.5 w-2.5 border border-indigo-400 transition-transform duration-160 group-hover:rotate-45" aria-hidden="true" />
          <span>STEALTH</span>
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const isActive = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive
                    ? 'border-indigo-500 text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-100 hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="min-h-[36px] md:min-h-[40px] rounded-lg bg-indigo-600 px-3.5 md:px-4 py-1.5 md:py-2 text-xs md:text-sm font-medium text-white transition-colors hover:bg-indigo-500 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            New Room
          </button>
        </div>
      </div>
    </header>
  );
}
