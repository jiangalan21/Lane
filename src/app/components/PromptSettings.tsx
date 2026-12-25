import { useEffect, useState } from 'react';
import {
  disablePrompts,
  enablePrompts,
  getPushState,
  refreshSubscription,
  sendTestPrompt,
  type PushState,
} from '../push/push';

const messages: Record<Exclude<PushState, 'on' | 'off'>, string> = {
  'needs-install':
    'On iPhone, prompts need Lane on your Home Screen: tap Share, then Add to Home Screen, and open Lane from there.',
  unsupported: "This browser can't receive notifications.",
  denied: 'Notifications are blocked for Lane. Allow them in your browser or phone settings, then come back.',
};

/** "Daily prompt" card: one notification a day, at a random time. */
export default function PromptSettings() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void getPushState().then((s) => {
      setState(s);
      if (s === 'on') void refreshSubscription().catch(() => undefined);
    });
  }, []);

  const run = async (action: () => Promise<string | null>) => {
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
            disabled={busy || state === null}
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
            className={`relative shrink-0 w-[46px] h-7 rounded-full transition-colors duration-300 disabled:opacity-40 ${on ? 'bg-white/80' : 'bg-white/12'}`}
          >
            <span
              className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${on ? 'translate-x-[18px] bg-[#111214]' : 'bg-white/70'}`}
            />
          </button>
        )}
      </div>

      {blocked && <p className="mt-3 text-xs leading-relaxed text-white/60">{messages[state]}</p>}

      {on && (
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const r = await sendTestPrompt();
              return r.sent > 0 ? 'Sent. It should arrive in a few seconds.' : 'No device could be reached.';
            })
          }
          className="mt-2 -ml-1 px-1 h-9 text-xs tracking-wide text-white/80 underline-offset-4 hover:underline disabled:opacity-40"
        >
          Send me one now
        </button>
      )}
      {note && (
        <p className="mt-1 text-xs text-white/70" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
