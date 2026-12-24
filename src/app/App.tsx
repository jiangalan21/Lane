import { BrowserRouter, Routes, Route, useNavigate, useLocation } from 'react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api/entries';
import { Home, User, PlusCircle, Menu } from 'lucide-react';
import HomePage from './components/HomePage';
import ProfilePage from './components/ProfilePage';
import CreatePostPage from './components/CreatePostPage';
import PostDetailPage from './components/PostDetailPage';
import SignInPage from './components/SignInPage';
import { signOut } from './auth/session';
import { disablePrompts } from './push/push';
import { useSignedIn } from './auth/useAuth';

function Navigation() {
  const navigate = useNavigate();
  const [showMenu, setShowMenu] = useState(false);

  return (
    <>
      {/* Top Bar */}
      <div className="fixed top-0 left-0 right-0 z-50 bg-[#0a0f1a] border-b border-white/10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <h1
            className="text-2xl font-bold cursor-pointer"
            onClick={() => navigate('/')}
          >
            Lane
          </h1>
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="p-2 hover:bg-white/5 rounded-lg transition-colors"
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Slide-out Menu */}
      <AnimatePresence>
      {showMenu && (
        <>
          <m.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/50 z-40"
            onClick={() => setShowMenu(false)}
          />
          <m.div
            key="panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween', ease: [0.22, 1, 0.36, 1], duration: 0.3 }}
            className="fixed top-0 right-0 bottom-0 w-64 bg-[#222] shadow-lg z-50 p-6">
            <button
              onClick={() => setShowMenu(false)}
              className="absolute top-4 right-4 text-white/60 hover:text-white"
            >
              ✕
            </button>
            <nav className="mt-12 space-y-4">
              <button
                onClick={() => {
                  navigate('/');
                  setShowMenu(false);
                }}
                className="w-full text-left px-4 py-3 rounded-lg hover:bg-white/10 transition-colors"
              >
                Home
              </button>
              <button
                onClick={() => {
                  navigate('/profile');
                  setShowMenu(false);
                }}
                className="w-full text-left px-4 py-3 rounded-lg hover:bg-white/10 transition-colors"
              >
                Profile
              </button>
              <button
                onClick={() => {
                  navigate('/create');
                  setShowMenu(false);
                }}
                className="w-full text-left px-4 py-3 rounded-lg hover:bg-white/10 transition-colors"
              >
                New Entry
              </button>
              <button
                onClick={async () => {
                  setShowMenu(false);
                  // Stop prompts on this device first (that call still needs the token).
                  await disablePrompts().catch(() => undefined);
                  queryClient.clear(); // drop cached entries before anyone else signs in
                  void signOut();
                  navigate('/');
                }}
                className="w-full text-left px-4 py-3 rounded-lg text-white/60 hover:bg-white/10 transition-colors"
              >
                Sign out
              </button>
            </nav>
          </m.div>
        </>
      )}
      </AnimatePresence>

      {/* Floating Home Button - Bottom Left */}
      <button
        onClick={() => navigate('/')}
        className="fixed bottom-6 left-6 z-40 bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] w-16 h-16 rounded-full flex items-center justify-center hover:bg-[#2a2a2a] transition-colors"
      >
        <Home className="w-7 h-7" />
      </button>

      {/* Floating Create Button - Bottom Right */}
      <button
        onClick={() => navigate('/create')}
        className="fixed bottom-6 right-6 z-40 bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] w-16 h-16 rounded-full flex items-center justify-center hover:bg-[#2a2a2a] transition-colors"
      >
        <PlusCircle className="w-7 h-7" />
      </button>
    </>
  );
}

/**
 * Every page fades and rises in, and fades out as you leave, so moving
 * around feels like one continuous app instead of hard cuts.
 */
function Page({ children }: { children: ReactNode }) {
  return (
    <m.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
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
  if (!signedIn) return <div className="min-h-screen bg-background text-foreground"><SignInPage /></div>;
  return (
    // pb-28 keeps the floating Home and + buttons from covering the last content.
    <div className="min-h-screen bg-background text-foreground pt-16 pb-28">
      <Navigation />
      {/* mode="wait": the old page finishes leaving before the new one enters. */}
      <AnimatePresence mode="wait" initial={false}>
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<Page><HomePage /></Page>} />
          <Route path="/profile" element={<Page><ProfilePage /></Page>} />
          <Route path="/create" element={<Page><CreatePostPage /></Page>} />
          <Route path="/post/:id" element={<Page><PostDetailPage /></Page>} />
        </Routes>
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    // The query cache lives above the routes, so loaded entries survive
    // navigating between Home and an entry.
    <QueryClientProvider client={queryClient}>
      {/* Respect the phone's "reduce motion" setting everywhere. */}
      {/* LazyMotion loads only the animation features used, keeping the bundle small. */}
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
