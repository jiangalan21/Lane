import { useEffect, useState } from 'react';
import {
  disablePrompts,
  enablePrompts,
  getPushState,
  refreshSubscription,
  type PushState,
} from '../push/push';

const messages: Record<Exclude<PushState, 'on' | 'off'>, string> = {
  'needs-install':
    'On iPhone, prompts need Lane on your Home Screen: tap Share, then Add to Home Screen, and open Lane from there.',
  unsupported: "This browser can't receive notifications.",
  denied: 'Notifications are blocked for Lane. Allow them in your browser or phone settings, then come back.',
};

/**
 * The last state this device saw. Asking the browser takes a moment, so the
 * switch starts from this instead of from "off" and doesn't flick on every
 * time Profile opens.
 */
const CACHE_KEY = 'lane.push.state';
const cached = (): PushState | null => {
  const v = localStorage.getItem(CACHE_KEY);
  return v === 'on' || v === 'off' ? v : null;
};
const remember = (s: PushState) => localStorage.setItem(CACHE_KEY, s);

/** "Daily prompt" card: one notification a day, at a random time. */
export default function PromptSettings() {
  const [state, setState] = useState<PushState | null>(cached);
  // Animate the switch only when you flip it, never while it settles on load.
  const [animate, setAnimate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void getPushState().then((s) => {
      setState(s);
      remember(s);
      if (s === 'on') void refreshSubscription().catch(() => undefined);
    });
  }, []);

  const run = async (action: () => Promise<string | null>) => {
    setAnimate(true);
    setBusy(true);
    setNote(null);
    try {
      setNote(await action());
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      const s = await getPushState();
      setState(s);
      remember(s);
      setBusy(false);
    }
  };

  const on = state === 'on';
  const blocked = state !== null && state !== 'on' && state !== 'off';

  return (
    <div className="px-[18px] py-4 text-left">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-light">Daily prompt</h2>
          <p className="text-xs text-white/60 leading-relaxed">One question, sometime between 9 AM and 9 PM.</p>
        </div>
        {!blocked && (
          <button
            role="switch"
            aria-checked={on}
            aria-label="Daily prompt"
            // Stays usable while it double-checks; only an action in flight locks it.
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (on) {
                  await disablePrompts();
                  return 'Prompts are off on this device.';
                }
                await enablePrompts();
                return "Prompts are on. You'll get one a day, at a random time.";
              })
            }
            className={`relative shrink-0 w-[46px] h-7 rounded-full disabled:opacity-40 ${animate ? 'transition-colors duration-300' : ''} ${on ? 'bg-white/80' : 'bg-white/12'}`}
          >
            <span
              className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full ${animate ? 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]' : ''} ${on ? 'translate-x-[18px] bg-[#111214]' : 'bg-white/70'}`}
            />
          </button>
        )}
      </div>

      {blocked && <p className="mt-3 text-xs leading-relaxed text-white/60">{messages[state]}</p>}

      {note && (
        <p className="mt-1 text-xs text-white/70" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
