import { BrowserRouter, Routes, Route, useLocation, useNavigationType } from 'react-router';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from 'motion/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api/entries';
import TonightPage from './components/TonightPage';
import CollectionPage from './components/CollectionPage';
import ProfilePage from './components/ProfilePage';
import CreatePostPage from './components/CreatePostPage';
import PostDetailPage from './components/PostDetailPage';
import SignInPage from './components/SignInPage';
import VoidBackground from './components/void/VoidBackground';
import TabBar, { TAB_PATHS } from './components/void/TabBar';
import { takeAnimatedBack, useTabSwipe } from './components/void/useTabSwipe';
import { useSignedIn } from './auth/useAuth';

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * How a page arrives and leaves. `dir` is +1 moving to a tab on the right,
 * -1 to one on the left, 0 for anything else. `still` means the browser has
 * already animated this move itself (swiping back on a phone), so the page
 * just appears: animating it again flashed the old page for a moment.
 */
interface Move {
  dir: number;
  still: boolean;
}
const page = {
  enter: ({ dir, still }: Move) =>
    still ? { opacity: 1 } : { opacity: 0, x: dir * 28, scale: dir ? 1 : 0.985, filter: 'blur(6px)' },
  shown: { opacity: 1, x: 0, scale: 1, filter: 'blur(0px)' },
  leave: ({ dir, still }: Move) =>
    still ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: dir * -28, filter: 'blur(6px)' },
};

/**
 * Pages dissolve into the void and surface again: a fade with a soft blur
 * and a slight settle, so moving around feels like drifting, not cutting.
 * Between tabs they also slide the way you went.
 */
const MoveContext = createContext<Move>({ dir: 0, still: false });

function Page({ children }: { children: ReactNode }) {
  return (
    <m.main
      custom={useContext(MoveContext)}
      variants={page}
      initial="enter"
      animate="shown"
      exit="leave"
      transition={{ duration: 0.4, ease: EASE }}
      className="max-w-xl mx-auto px-[22px]"
    >
      {children}
    </m.main>
  );
}

/** Where a path sits among the tabs, or -1 for an entry or the editor. */
const tabIndex = (path: string) => TAB_PATHS.indexOf(path as (typeof TAB_PATHS)[number]);

function AppContent() {
  const location = useLocation();
  const signedIn = useSignedIn();
  // Signed out (by you, or because a token expired): forget cached entries.
  useEffect(() => {
    if (!signedIn) queryClient.clear();
  }, [signedIn]);
  // Each page starts at its top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const inExhibit = location.pathname.startsWith('/post/');

  // Work out how this page should arrive, from where we were.
  const navType = useNavigationType();
  const prevPath = useRef(location.pathname);
  const move = useRef<Move>({ dir: 0, still: false });
  if (prevPath.current !== location.pathname) {
    const from = tabIndex(prevPath.current);
    const to = tabIndex(location.pathname);
    move.current = {
      dir: from >= 0 && to >= 0 ? Math.sign(to - from) : 0,
      // Back and forward (the phone's swipe-back, or the browser's buttons)
      // are already animated by the browser. Lane's own back button and
      // swipe are not, so they keep the fade.
      still: navType === 'POP' && !takeAnimatedBack(),
    };
    prevPath.current = location.pathname;
  }

  // Swipe sideways anywhere on a tab to move to the next one.
  const swipe = useTabSwipe(tabIndex(location.pathname));

  return (
    <>
      <VoidBackground dim={inExhibit} />
      {/* z-10 lifts every screen above the void layer. */}
      <div className="relative z-10 min-h-svh text-foreground">
        {!signedIn ? (
          <SignInPage />
        ) : (
          // Bottom padding keeps the floating bar off the last content.
          <div className="pt-[calc(3.5rem+env(safe-area-inset-top))] pb-36 overflow-x-clip" {...swipe}>
            {/* mode="wait": the old page finishes leaving before the new one enters. */}
            <MoveContext.Provider value={move.current}>
            <AnimatePresence mode="wait" initial={false} custom={move.current}>
              <Routes location={location} key={location.pathname}>
                <Route path="/" element={<Page><TonightPage /></Page>} />
                <Route path="/collection" element={<Page><CollectionPage /></Page>} />
                <Route path="/profile" element={<Page><ProfilePage /></Page>} />
                <Route path="/create" element={<Page><CreatePostPage /></Page>} />
                <Route path="/post/:id" element={<Page><PostDetailPage /></Page>} />
              </Routes>
            </AnimatePresence>
            </MoveContext.Provider>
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
      {/* LazyMotion loads only the animation features used. */}
      {/* MotionConfig respects the phone's "reduce motion" setting everywhere. */}
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  );
}
