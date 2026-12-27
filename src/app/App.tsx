import { BrowserRouter, Routes, Route, useLocation } from 'react-router';
import { useEffect, type ReactNode } from 'react';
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
import Wisps from './components/void/Wisps';
import TabBar from './components/void/TabBar';
import { useSignedIn } from './auth/useAuth';

/**
 * Pages dissolve into the void and surface again: a fade with a soft blur
 * and a slight settle, so moving around feels like drifting, not cutting.
 */
function Page({ children }: { children: ReactNode }) {
  return (
    <m.main
      initial={{ opacity: 0, scale: 0.985, filter: 'blur(6px)' }}
      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(6px)' }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="max-w-xl mx-auto px-[22px]"
    >
      {children}
    </m.main>
  );
}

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

  return (
    <>
      <VoidBackground dim={inExhibit} />
      <Wisps />
      {/* z-10 lifts every screen above the void layer. */}
      <div className="relative z-10 min-h-svh text-foreground">
        {!signedIn ? (
          <SignInPage />
        ) : (
          // Bottom padding keeps the floating bar off the last content.
          <div className="pt-[calc(3.5rem+env(safe-area-inset-top))] pb-36">
            {/* mode="wait": the old page finishes leaving before the new one enters. */}
            <AnimatePresence mode="wait" initial={false}>
              <Routes location={location} key={location.pathname}>
                <Route path="/" element={<Page><TonightPage /></Page>} />
                <Route path="/collection" element={<Page><CollectionPage /></Page>} />
                <Route path="/profile" element={<Page><ProfilePage /></Page>} />
                <Route path="/create" element={<Page><CreatePostPage /></Page>} />
                <Route path="/post/:id" element={<Page><PostDetailPage /></Page>} />
              </Routes>
            </AnimatePresence>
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
      {/* LazyMotion loads only the animation features used; domMax adds drag, for swiping on Tonight. */}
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
