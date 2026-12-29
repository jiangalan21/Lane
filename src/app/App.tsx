import { BrowserRouter, Routes, Route, useLocation, useNavigate, useNavigationType } from 'react-router';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m, type Variants } from 'motion/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api/entries';
import TonightPage from './components/TonightPage';
import CollectionPage from './components/CollectionPage';
import ProfilePage from './components/ProfilePage';
import CreatePostPage from './components/CreatePostPage';
import PostDetailPage from './components/PostDetailPage';
import SignInPage from './components/SignInPage';
import VoidBackground from './components/void/VoidBackground';
import TabBar from './components/void/TabBar';
import { useSignedIn } from './auth/useAuth';
import { TAB_PATHS, scrollMemory, tabIndex, takeButtonBack } from './nav';

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * How a page arrives and leaves.
 * - Between tabs (dir ±1) it slides the way your finger went, through a soft blur.
 * - Anywhere else (dir 0) it dissolves into the void and surfaces again.
 * - After the phone's own back gesture (instant) it just swaps: the phone has
 *   already animated the old page away, so animating it again would flash it.
 */
type Move = { dir: number; instant: boolean };
const still: Move = { dir: 0, instant: false };
const page: Variants = {
  enter: ({ dir, instant }: Move = still) =>
    instant ? { opacity: 1 } : { opacity: 0, x: dir * 36, scale: dir ? 1 : 0.985, filter: 'blur(6px)' },
  shown: { opacity: 1, x: 0, scale: 1, filter: 'blur(0px)', transition: { duration: 0.4, ease: EASE } },
  leave: ({ dir, instant }: Move = still) =>
    instant
      ? { opacity: 0, transition: { duration: 0 } }
      : { opacity: 0, x: dir * -36, filter: 'blur(6px)', transition: { duration: 0.3, ease: EASE } },
};

function Page({ children, restoreY, move }: { children: ReactNode; restoreY: number; move: Move }) {
  // Start at the top, or where you left off when coming back.
  useLayoutEffect(() => {
    window.scrollTo(0, restoreY);
    // Only when this page appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    // The entering page reads `move` from here; the leaving one gets the
    // latest value from AnimatePresence's custom.
    <m.main custom={move} variants={page} initial="enter" animate="shown" exit="leave" className="max-w-xl mx-auto px-[22px]">
      {children}
    </m.main>
  );
}

/** A finger has to move this far sideways (px), or flick this fast (px/ms), to change tabs. */
const SWIPE_DISTANCE = 60;
const SWIPE_SPEED = 0.5;
/** Touches that start this close to the screen's edge belong to the phone's back gesture. */
const EDGE = 24;

/**
 * Swipe sideways anywhere on a tab to move to the next one, like sliding the
 * tab bar. Vertical scrolling is left to the browser (touch-action: pan-y),
 * so only sideways moves reach us.
 */
function useTabSwipe(pathname: string) {
  const navigate = useNavigate();
  const start = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const swallowClick = useRef(false);
  const index = tabIndex(pathname);

  const onPointerDown = (e: React.PointerEvent) => {
    swallowClick.current = false;
    const edge = e.clientX < EDGE || e.clientX > window.innerWidth - EDGE;
    const inField = e.target instanceof HTMLElement && e.target.closest('input, textarea, [data-no-swipe]');
    start.current = index < 0 || edge || inField ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const fast = Math.abs(dx) / Math.max(1, e.timeStamp - s.t) > SWIPE_SPEED;
    if (Math.abs(dx) < SWIPE_DISTANCE && !fast) return;
    // The finger lifted over whatever it started on: that's a swipe, not a tap.
    swallowClick.current = true;
    const next = TAB_PATHS[index + (dx < 0 ? 1 : -1)];
    if (next) navigate(next);
  };
  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel: () => {
      start.current = null;
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}

function AppContent() {
  const location = useLocation();
  const navType = useNavigationType();
  const signedIn = useSignedIn();
  // Signed out (by you, or because a token expired): forget cached entries.
  useEffect(() => {
    if (!signedIn) queryClient.clear();
  }, [signedIn]);

  // Work out once per navigation how the pages should move.
  const prevPath = useRef(location.pathname);
  const move = useRef<{ key: string; dir: number; instant: boolean; restoreY: number }>({
    key: location.key,
    dir: 0,
    instant: false,
    restoreY: 0,
  });
  if (move.current.key !== location.key) {
    const from = tabIndex(prevPath.current);
    const to = tabIndex(location.pathname);
    const back = navType === 'POP';
    move.current = {
      key: location.key,
      dir: from >= 0 && to >= 0 && from !== to ? Math.sign(to - from) : 0,
      instant: back && !takeButtonBack(),
      restoreY: back ? (scrollMemory.get(location.pathname) ?? 0) : 0,
    };
  }
  // Remember where the page you're leaving was scrolled to (it's still on screen here).
  useLayoutEffect(() => {
    if (prevPath.current !== location.pathname) {
      scrollMemory.set(prevPath.current, window.scrollY);
      prevPath.current = location.pathname;
    }
  }, [location.pathname]);

  const swipe = useTabSwipe(location.pathname);
  const { dir, instant, restoreY } = move.current;
  const custom: Move = { dir, instant };
  const inExhibit = location.pathname.startsWith('/post/');

  return (
    <>
      <VoidBackground dim={inExhibit} />
      {/* z-10 lifts every screen above the void layer. */}
      <div className="relative z-10 min-h-svh text-foreground">
        {!signedIn ? (
          <SignInPage />
        ) : (
          // Bottom padding keeps the floating bar off the last content.
          <div className="pt-[calc(3.5rem+env(safe-area-inset-top))] pb-36">
            {/* overflow-x-clip keeps a sliding page from widening the screen. */}
            <div {...swipe} className="touch-pan-y overflow-x-clip min-h-[calc(100svh-12.5rem)]">
              {/* mode="wait": the old page finishes leaving before the new one enters. */}
              <AnimatePresence mode="wait" initial={false} custom={custom}>
                <Routes location={location} key={location.pathname}>
                  <Route path="/" element={<Page restoreY={restoreY} move={custom}><TonightPage /></Page>} />
                  <Route path="/collection" element={<Page restoreY={restoreY} move={custom}><CollectionPage /></Page>} />
                  <Route path="/profile" element={<Page restoreY={restoreY} move={custom}><ProfilePage /></Page>} />
                  <Route path="/create" element={<Page restoreY={restoreY} move={custom}><CreatePostPage /></Page>} />
                  <Route path="/post/:id" element={<Page restoreY={restoreY} move={custom}><PostDetailPage /></Page>} />
                </Routes>
              </AnimatePresence>
            </div>
            <TabBar />
          </div>
        )}
      </div>
    </>
  );
}

export default function App() {
  return (
    // The query cache lives above the routes, so loaded entries survive
    // moving between tabs and exhibits.
    <QueryClientProvider client={queryClient}>
      {/* LazyMotion loads only the animation features used; domAnimation covers fades, slides and in-view reveals. */}
      {/* MotionConfig respects the phone's "reduce motion" setting everywhere. */}
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  );
}
