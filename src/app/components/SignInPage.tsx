import { useState, type FormEvent } from 'react';
import { completeNewPassword, signIn } from '../auth/session';

const card = 'glass rounded-2xl px-5 py-4';
const input = 'w-full bg-transparent border-none outline-none text-base font-light';

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [challenge, setChallenge] = useState<{ session: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const onSignIn = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await signIn(email.trim(), password);
      if (r.kind === 'newPasswordRequired') setChallenge({ session: r.session, email: r.email });
    });
  };

  const onNewPassword = (e: FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    void run(() => completeNewPassword(challenge.email, challenge.session, newPassword));
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <img src="/logo-light.png" alt="" className="w-9 h-9 mx-auto mb-5 opacity-90" />
      <h1 className="text-[34px] font-extralight tracking-[0.2em] text-center mb-2">LANE</h1>
      <p className="text-center text-white/60 mb-10 text-sm tracking-wide">Step into the museum.</p>

      {!challenge ? (
        <form onSubmit={onSignIn} className="space-y-4">
          <div className={card}>
            <label className="block label block mb-1.5" htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" required value={email}
              onChange={(e) => setEmail(e.target.value)} className={input} />
          </div>
          <div className={card}>
            <label className="block label block mb-1.5" htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" required value={password}
              onChange={(e) => setPassword(e.target.value)} className={input} />
          </div>
          <SubmitButton busy={busy} label="Sign in" busyLabel="Signing in…" />
        </form>
      ) : (
        <form onSubmit={onNewPassword} className="space-y-4">
          <p className="text-white/70 text-center">Welcome! Choose a new password to finish setting up your account.</p>
          <div className={card}>
            <label className="block label block mb-1.5" htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" required minLength={10}
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={input} />
            <p className="text-xs text-white/40 mt-2">At least 10 characters, with upper and lower case letters and a number.</p>
          </div>
          <SubmitButton busy={busy} label="Set password" busyLabel="Saving…" />
        </form>
      )}

      {error && <p className="text-center text-sm text-white/80 mt-4" role="alert">{error}</p>}
    </div>
  );
}

function SubmitButton({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return (
    <div className="flex justify-center pt-2">
      <button type="submit" disabled={busy}
        className="w-full h-[50px] rounded-full bg-white/85 text-[#111214] text-sm tracking-wide transition-opacity disabled:opacity-40">
        {busy ? busyLabel : label}
      </button>
    </div>
  );
}
