import { useState } from 'react';
import { sendFeedback } from '../api/account';

const MAX = 2000;

/** "Have an idea?" A short note that goes straight to the person who builds Lane. */
export default function FeedbackCard() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setState('sending');
    setError(null);
    try {
      await sendFeedback(text.trim());
      setText('');
      setState('sent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setState('error');
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => {
          setOpen(true);
          setState('idle');
        }}
        className="w-full min-h-14 px-[18px] text-left text-sm text-white/80"
      >
        Send feedback
        <span className="block text-xs text-white/50 mt-0.5">Ideas, bugs, anything you wish Lane did.</span>
      </button>
    );
  }

  return (
    <div className="px-[18px] py-4 flex flex-col gap-3">
      <label htmlFor="feedback" className="text-sm font-light">
        What would make Lane better?
      </label>
      {state === 'sent' ? (
        <p className="text-sm text-white/70" role="status">
          Thank you. It went straight to my inbox.
        </p>
      ) : (
        <>
          <textarea
            id="feedback"
            value={text}
            maxLength={MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder="I wish Lane could…"
            className="w-full min-h-[110px] resize-none bg-white/[0.06] rounded-2xl px-4 py-3 outline-none text-[15px] font-light leading-relaxed placeholder:text-white/45 focus:bg-white/[0.09]"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-white/40">{text.length > MAX - 200 ? `${MAX - text.length} left` : ''}</span>
            <div className="flex gap-2">
              <button onClick={() => setOpen(false)} className="h-10 px-4 text-sm text-white/60">
                Cancel
              </button>
              <button
                onClick={() => void send()}
                disabled={!text.trim() || state === 'sending'}
                className="h-10 px-5 rounded-full bg-white/85 text-[#111214] text-sm disabled:opacity-40"
              >
                {state === 'sending' ? 'Sending…' : 'Send'}
              </button>
            </div>
          </div>
          {error && (
            <p className="text-xs text-white/80" role="alert">
              Couldn't send: {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
