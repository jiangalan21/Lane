import { useLocation, useNavigate } from 'react-router';
import { CalendarDays, Moon, Plus, User } from 'lucide-react';

const TABS = [
  { path: '/', label: 'Tonight', Icon: Moon },
  { path: '/collection', label: 'Collection', Icon: CalendarDays },
  null, // the + button sits in the third slot
  { path: '/profile', label: 'Profile', Icon: User },
] as const;

/** Which slot is lit: an entry's own page and the editor light none. */
function activeSlot(pathname: string) {
  return TABS.findIndex((t) => t !== null && t.path === pathname);
}

/**
 * The floating glass bar. Its highlight glides between tabs rather than
 * jumping; + always means "new entry", on every screen.
 */
export default function TabBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = activeSlot(pathname);

  return (
    <nav
      aria-label="Tabs"
      className="glass fixed z-50 left-1/2 -translate-x-1/2 bottom-[calc(1rem+env(safe-area-inset-bottom))] w-[calc(100%-2.5rem)] max-w-[22rem] h-[66px] rounded-full px-2 flex items-center shadow-[0_0_40px_rgba(255,255,255,0.04)]"
    >
      {/* The highlight is a quarter of the bar wide and slides by whole slots. */}
      <span
        aria-hidden="true"
        className="absolute top-[9px] left-2 h-12 w-[calc((100%-1rem)/4)] rounded-full bg-white/12 shadow-[0_0_24px_rgba(255,255,255,0.10)] transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{ transform: `translateX(${Math.max(active, 0) * 100}%)`, opacity: active < 0 ? 0 : 1 }}
      />
      {TABS.map((tab, i) =>
        tab === null ? (
          <button
            key="new"
            onClick={() => navigate('/create')}
            aria-label="New entry"
            className="relative flex-1 h-14 flex items-center justify-center"
          >
            <span className="w-[46px] h-[46px] rounded-full bg-white/85 text-[#111214] flex items-center justify-center shadow-[0_0_26px_rgba(255,255,255,0.25)]">
              <Plus className="w-5 h-5" strokeWidth={1.6} />
            </span>
          </button>
        ) : (
          <button
            key={tab.path}
            onClick={() => navigate(tab.path)}
            aria-current={active === i ? 'page' : undefined}
            className={`relative flex-1 h-14 flex flex-col items-center justify-center gap-1 text-[10px] tracking-[0.08em] transition-colors ${
              active === i ? 'text-white' : 'text-white/55'
            }`}
          >
            <tab.Icon className="w-[22px] h-[22px]" strokeWidth={1.4} />
            {tab.label}
          </button>
        ),
      )}
    </nav>
  );
}
