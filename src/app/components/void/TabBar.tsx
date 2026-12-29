import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CalendarDays, Moon, Plus, User } from 'lucide-react';
import { offerCapture } from '../../capture';

const TABS = [
  { path: '/', label: 'Tonight', Icon: Moon },
  { path: '/collection', label: 'Collection', Icon: CalendarDays },
  null, // the + button sits in the third slot
  { path: '/profile', label: 'Profile', Icon: User },
] as const;
const NEW_SLOT = 2;
/** The tabs in order, left to right, for swiping between them. */
export const TAB_PATHS = ['/', '/collection', '/profile'] as const;
/** A finger has to travel this far (px) before a touch counts as a swipe. */
const SWIPE_START = 12;

/** Which slot is lit: an entry's own page and the editor light none. */
function activeSlot(pathname: string) {
  return TABS.findIndex((t) => t !== null && t.path === pathname);
}

/**
 * The floating glass bar. Its highlight glides between tabs rather than
 * jumping, and you can slide it with your finger: let go over a tab to open
 * it. + always means "new entry" and opens the camera first.
 */
export default function TabBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = activeSlot(pathname);
  const camera = useRef<HTMLInputElement>(null);

  // While sliding, the highlight follows the finger (in slots, 0 to 3).
  const [dragSlot, setDragSlot] = useState<number | null>(null);
  const gesture = useRef<{ id: number; x: number; swiping: boolean } | null>(null);
  const swallowClick = useRef(false);

  const slotAt = (nav: HTMLElement, clientX: number) => {
    const r = nav.getBoundingClientRect();
    const inner = r.width - 16; // px-2 on each side
    return Math.min(3, Math.max(0, (clientX - r.left - 8) / (inner / 4) - 0.5));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    gesture.current = { id: e.pointerId, x: e.clientX, swiping: false };
    swallowClick.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.swiping && Math.abs(e.clientX - g.x) > SWIPE_START) {
      g.swiping = true;
      // Only now take the pointer, so plain taps still reach their button.
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (g.swiping) setDragSlot(slotAt(e.currentTarget, e.clientX));
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || !g.swiping) return;
    swallowClick.current = true;
    setDragSlot(null);
    let slot = Math.round(slotAt(e.currentTarget, e.clientX));
    // Sliding never opens the camera: landing on + goes on to the tab past it.
    if (slot === NEW_SLOT) slot = e.clientX > g.x ? 3 : 1;
    const tab = TABS[slot];
    if (tab && tab.path !== pathname) navigate(tab.path);
  };

  const openNew = () => {
    // The camera has to open inside the tap itself, or the phone blocks it.
    camera.current?.click();
    if (pathname !== '/create') navigate('/create');
  };

  const highlight = dragSlot ?? Math.max(active, 0);
  const lit = dragSlot !== null || active >= 0;

  return (
    <nav
      aria-label="Tabs"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (swallowClick.current) {
          e.stopPropagation();
          e.preventDefault();
          swallowClick.current = false;
        }
      }}
      className="glass fixed z-50 left-1/2 -translate-x-1/2 bottom-[calc(1rem+env(safe-area-inset-bottom))] w-[calc(100%-2.5rem)] max-w-[22rem] h-[66px] rounded-full px-2 flex items-center shadow-[0_0_40px_rgba(255,255,255,0.04)] touch-none select-none"
    >
      {/* The highlight is a quarter of the bar wide and slides by whole slots. */}
      <span
        aria-hidden="true"
        className={`absolute top-[9px] left-2 h-12 w-[calc((100%-1rem)/4)] rounded-full bg-white/12 shadow-[0_0_24px_rgba(255,255,255,0.10)] motion-reduce:transition-none ${
          dragSlot === null ? 'transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]' : ''
        }`}
        style={{ transform: `translateX(${highlight * 100}%)`, opacity: lit ? 1 : 0 }}
      />
      {TABS.map((tab, i) =>
        tab === null ? (
          <button key="new" onClick={openNew} aria-label="New entry" className="relative flex-1 h-14 flex items-center justify-center">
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
      {/* capture asks a phone for its camera rather than the photo library;
          the editor still offers the library for older photos. */}
      <input
        ref={camera}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        hidden
        data-testid="camera-input"
        onChange={(e) => {
          offerCapture(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </nav>
  );
}
