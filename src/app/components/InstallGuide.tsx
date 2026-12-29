import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/**
 * How to put Lane on your Home Screen. Lane is a web app, so there's no app
 * store: you add the site to your Home Screen, and on iPhone that's also the
 * only way daily prompts (push) work. Hidden once Lane is opened from there.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Chrome and Android fire this once, early, when the site can be installed.
// Keep it so an Install button can show the browser's own prompt later.
let deferred: InstallPromptEvent | null = null;
const waiting = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    waiting.forEach((fn) => fn());
  });
}

const DISMISS_KEY = 'lane.installGuide.dismissed';

export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

type Platform = 'ios' | 'android' | 'desktop';
const platform = (): Platform => {
  const ua = navigator.userAgent;
  // iPads report themselves as Macs; a touch screen gives them away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
};

export default function InstallGuide({ dismissible = false }: { dismissible?: boolean }) {
  const [canPrompt, setCanPrompt] = useState(deferred !== null);
  const [hidden, setHidden] = useState(
    () => isInstalled() || (dismissible && localStorage.getItem(DISMISS_KEY) === '1'),
  );
  useEffect(() => {
    const fn = () => setCanPrompt(true);
    waiting.add(fn);
    return () => {
      waiting.delete(fn);
    };
  }, []);

  if (hidden) return null;
  const where = platform();
  // On a computer, only the sign-in page mentions it (as a pointer to the phone).
  if (where === 'desktop' && dismissible) return null;

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    setCanPrompt(false);
    if (outcome === 'accepted') setHidden(true);
  };

  return (
    <section className="glass rounded-2xl px-5 py-4 text-left relative" aria-label="Add Lane to your Home Screen">
      {dismissible && (
        <button
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, '1');
            setHidden(true);
          }}
          aria-label="Hide"
          className="absolute top-2 right-2 w-9 h-9 flex items-center justify-center text-white/50"
        >
          <X className="w-4 h-4" strokeWidth={1.4} />
        </button>
      )}
      <h2 className="label mb-2">Put Lane on your Home Screen</h2>
      {/* On Tonight it's a one-line reminder, so the memory keeps its room. */}
      {dismissible && where === 'ios' && (
        <p className="text-sm font-light text-white/75 leading-relaxed pr-6">
          Tap Share, then <span className="text-white">Add to Home Screen</span>, and open Lane from there to get daily
          prompts.
        </p>
      )}
      {!dismissible && where === 'ios' && (
        <ol className="text-sm font-light text-white/75 leading-relaxed list-decimal pl-4 space-y-1">
          <li>In Safari, tap the Share button (the square with an arrow).</li>
          <li>Scroll down and tap <span className="text-white">Add to Home Screen</span>.</li>
          <li>Open Lane from your Home Screen. Daily prompts only work from there.</li>
        </ol>
      )}
      {where === 'android' &&
        (canPrompt ? (
          <button onClick={() => void install()} className="mt-1 h-11 px-5 rounded-full bg-white/85 text-[#111214] text-sm">
            Install Lane
          </button>
        ) : (
          <ol className="text-sm font-light text-white/75 leading-relaxed list-decimal pl-4 space-y-1">
            <li>In Chrome, tap the menu (⋮).</li>
            <li>Tap <span className="text-white">Add to Home screen</span> or <span className="text-white">Install app</span>.</li>
            <li>Open Lane from your Home Screen.</li>
          </ol>
        ))}
      {where === 'desktop' && (
        <p className="text-sm font-light text-white/75 leading-relaxed">
          Lane is made for your phone. Open this page there and add it to your Home Screen, so it opens like an app and
          can send you a daily prompt.
          {canPrompt && (
            <>
              {' '}
              <button onClick={() => void install()} className="underline underline-offset-4">
                Or install it on this computer.
              </button>
            </>
          )}
        </p>
      )}
    </section>
  );
}
