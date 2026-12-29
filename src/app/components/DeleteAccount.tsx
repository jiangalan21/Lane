import { useState } from 'react';
import { useNavigate } from 'react-router';
import { deleteAccount } from '../api/account';
import { queryClient } from '../api/entries';
import { forgetSession } from '../auth/session';
import { disablePrompts } from '../push/push';

const WORD = 'delete';

/** Erase everything, behind a typed confirmation, since it can't be undone. */
export default function DeleteAccount() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const erase = async () => {
    setBusy(true);
    setError(null);
    try {
      await disablePrompts().catch(() => undefined); // unsubscribe this browser too
      await deleteAccount();
      queryClient.clear();
      forgetSession();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="w-full min-h-14 px-[18px] text-left text-sm text-white/45 hover:text-white/70">
        Delete account
      </button>
    );
  }
  return (
    <div className="px-[18px] py-4 flex flex-col gap-3">
      <p className="text-sm font-light leading-relaxed text-white/80">
        This permanently erases every entry, photo and video, and your account. It can’t be undone.
      </p>
      <label htmlFor="confirm-delete" className="text-xs text-white/55">
        Type “{WORD}” to confirm
      </label>
      <input
        id="confirm-delete"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoCapitalize="none"
        autoComplete="off"
        className="w-full bg-white/[0.06] rounded-xl px-4 h-11 outline-none text-sm font-light"
      />
      <div className="flex justify-end gap-2">
        <button onClick={() => setOpen(false)} disabled={busy} className="h-10 px-4 text-sm text-white/60">
          Cancel
        </button>
        <button
          onClick={() => void erase()}
          disabled={typed.trim().toLowerCase() !== WORD || busy}
          className="h-10 px-5 rounded-full bg-white/85 text-[#111214] text-sm disabled:opacity-40"
        >
          {busy ? 'Erasing…' : 'Erase everything'}
        </button>
      </div>
      {error && (
        <p className="text-xs text-white/80" role="alert">
          Couldn't delete: {error}
        </p>
      )}
    </div>
  );
}
