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

/** The last state this device saw, so the switch opens where it was left. */
const REMEMBERED = 'lane.push-state';
const remembered = (): PushState | null => {
  const s = localStorage.getItem(REMEMBERED);
  return s === 'on' || s === 'off' ? s : null;
};

/** "Daily prompt" card: one notification a day, at a random time. */
export default function PromptSettings() {
  // Start from what this device last saw, so a switch that's on is drawn on
  // straight away instead of sliding from off while the browser is asked.
  const [state, setStateRaw] = useState<PushState | null>(remembered);
  const [checked, setChecked] = useState(false);
  // The knob only slides for a change you made, never for the first check.
  const [animate, setAnimate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const setState = (s: PushState) => {
    setStateRaw(s);
    if (s === 'on' || s === 'off') localStorage.setItem(REMEMBERED, s);
    else localStorage.removeItem(REMEMBERED);
  };

  useEffect(() => {
    void getPushState().then((s) => {
      setState(s);
      setChecked(true);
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
      setState(await getPushState());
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
            disabled={busy || !checked}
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
            className={`relative shrink-0 w-[46px] h-7 rounded-full ${animate ? 'transition-colors duration-300' : ''} ${busy ? 'opacity-40' : ''} ${on ? 'bg-white/80' : 'bg-white/12'}`}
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
