import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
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
    <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-6 mb-8 text-left">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {on ? <Bell className="w-6 h-6 text-[#4a6fa5]" /> : <BellOff className="w-6 h-6 text-white/40" />}
          <div>
            <h2 className="text-xl font-semibold">Daily prompt</h2>
            <p className="text-sm text-white/60">One question a day, at a random time between 9 am and 9 pm.</p>
          </div>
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
            className={`relative shrink-0 w-14 h-8 rounded-full transition-colors disabled:opacity-40 ${on ? 'bg-[#4a6fa5]' : 'bg-white/20'}`}
          >
            <span
              className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white transition-transform ${on ? 'translate-x-6' : ''}`}
            />
          </button>
        )}
      </div>

      {blocked && <p className="mt-4 text-sm text-white/60">{messages[state]}</p>}

      {on && (
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const r = await sendTestPrompt();
              return r.sent > 0 ? 'Sent. It should arrive in a few seconds.' : 'No device could be reached.';
            })
          }
          className="mt-4 text-sm text-[#4a6fa5] hover:underline disabled:opacity-40"
        >
          Send me one now
        </button>
      )}
      {note && (
        <p className="mt-3 text-sm text-white/70" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
