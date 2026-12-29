import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AuthError,
  completeNewPassword,
  confirmSignUp,
  forgotPassword,
  resendSignUpCode,
  resetPassword,
  signIn,
  signUp,
} from '../auth/session';
import InstallGuide from './InstallGuide';

const card = 'glass rounded-2xl px-5 py-4';
const input = 'w-full bg-transparent border-none outline-none text-base font-light';
const PASSWORD_RULES = 'At least 10 characters, with upper and lower case letters and a number.';

type Step =
  | { kind: 'signIn' }
  | { kind: 'signUp' }
  | { kind: 'confirm' } // the 6-digit code from the sign-up email
  | { kind: 'forgot' }
  | { kind: 'reset' } // the code from the reset email + a new password
  | { kind: 'newPassword'; session: string }; // accounts made by an admin

const TITLES: Record<Step['kind'], string> = {
  signIn: 'Step into the museum.',
  signUp: 'Start your own museum.',
  confirm: 'Check your email.',
  forgot: 'Reset your password.',
  reset: 'Check your email.',
  newPassword: 'Choose a new password.',
};

export default function SignInPage() {
  const [step, setStep] = useState<Step>({ kind: 'signIn' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (next: Step) => {
    setStep(next);
    setError(null);
    setNote(null);
    setCode('');
  };

  const run = (fn: () => Promise<void>) => (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    fn()
      .catch((err) => {
        // Signed up earlier but never entered the code: pick up from there.
        if (err instanceof AuthError && err.code === 'UserNotConfirmedException') {
          go({ kind: 'confirm' });
          void resendSignUpCode(email.trim()).catch(() => undefined);
          setNote('Your email isn’t confirmed yet. We sent you a new code.');
          return;
        }
        setError(err instanceof Error ? err.message : 'Something went wrong.');
      })
      .finally(() => setBusy(false));
  };

  const addr = email.trim();

  const onSignIn = run(async () => {
    const r = await signIn(addr, password);
    if (r.kind === 'newPasswordRequired') go({ kind: 'newPassword', session: r.session });
  });
  const onSignUp = run(async () => {
    await signUp(addr, password);
    go({ kind: 'confirm' });
  });
  // Once confirmed, sign straight in with the password they just chose.
  const onConfirm = run(async () => {
    await confirmSignUp(addr, code.trim());
    await signIn(addr, password);
  });
  const onForgot = run(async () => {
    await forgotPassword(addr);
    go({ kind: 'reset' });
  });
  const onReset = run(async () => {
    await resetPassword(addr, code.trim(), password);
    await signIn(addr, password);
  });
  const onNewPassword = run(async () => {
    if (step.kind !== 'newPassword') return;
    await completeNewPassword(addr, step.session, password);
  });

  const emailField = (
    <Field id="email" label="Email">
      <input id="email" type="email" autoComplete="username" required value={email}
        onChange={(e) => setEmail(e.target.value)} className={input} />
    </Field>
  );
  const codeField = (
    <Field id="code" label={`6-digit code sent to ${addr}`}>
      <input id="code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6}
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${input} tracking-[0.4em]`} />
    </Field>
  );
  const passwordField = (label: string, isNew: boolean) => (
    <Field id="password" label={label} hint={isNew ? PASSWORD_RULES : undefined}>
      <input id="password" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} required
        minLength={isNew ? 10 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
    </Field>
  );

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <img src="/logo-light.png" alt="" className="w-9 h-9 mx-auto mb-5 opacity-90" />
      <h1 className="text-[34px] font-extralight tracking-[0.2em] text-center mb-2">LANE</h1>
      <p className="text-center text-white/60 mb-10 text-sm tracking-wide">{TITLES[step.kind]}</p>

      {step.kind === 'signIn' && (
        <form onSubmit={onSignIn} className="space-y-4">
          {emailField}
          {passwordField('Password', false)}
          <Submit busy={busy} label="Sign in" busyLabel="Signing in…" />
          <div className="flex justify-between text-sm text-white/60 px-1">
            <LinkButton onClick={() => go({ kind: 'signUp' })}>Create an account</LinkButton>
            <LinkButton onClick={() => go({ kind: 'forgot' })}>Forgot password?</LinkButton>
          </div>
        </form>
      )}

      {step.kind === 'signUp' && (
        <form onSubmit={onSignUp} className="space-y-4">
          {emailField}
          {passwordField('Choose a password', true)}
          <Submit busy={busy} label="Create account" busyLabel="Creating…" />
          <p className="text-xs text-white/45 leading-relaxed px-1">
            Your entries are visible only to you in the app. They’re stored encrypted on AWS, but Lane isn’t end-to-end
            encrypted, so the person running it could technically access the database.{' '}
            <a className="underline underline-offset-4" href="https://github.com/jiangalan21/Lane#privacy" target="_blank" rel="noreferrer">
              Privacy
            </a>
          </p>
          <div className="text-center text-sm text-white/60">
            <LinkButton onClick={() => go({ kind: 'signIn' })}>I already have an account</LinkButton>
          </div>
        </form>
      )}

      {step.kind === 'confirm' && (
        <form onSubmit={onConfirm} className="space-y-4">
          {codeField}
          {!password && passwordField('Password', false)}
          <Submit busy={busy} label="Confirm" busyLabel="Confirming…" />
          <div className="flex justify-between text-sm text-white/60 px-1">
            <LinkButton
              onClick={run(async () => {
                await resendSignUpCode(addr);
                setNote('Sent a new code.');
              })}
            >
              Send a new code
            </LinkButton>
            <LinkButton onClick={() => go({ kind: 'signIn' })}>Back</LinkButton>
          </div>
        </form>
      )}

      {step.kind === 'forgot' && (
        <form onSubmit={onForgot} className="space-y-4">
          {emailField}
          <Submit busy={busy} label="Email me a code" busyLabel="Sending…" />
          <div className="text-center text-sm text-white/60">
            <LinkButton onClick={() => go({ kind: 'signIn' })}>Back to sign in</LinkButton>
          </div>
        </form>
      )}

      {step.kind === 'reset' && (
        <form onSubmit={onReset} className="space-y-4">
          {codeField}
          {passwordField('New password', true)}
          <Submit busy={busy} label="Set password" busyLabel="Saving…" />
          <div className="text-center text-sm text-white/60">
            <LinkButton onClick={() => go({ kind: 'signIn' })}>Back to sign in</LinkButton>
          </div>
        </form>
      )}

      {step.kind === 'newPassword' && (
        <form onSubmit={onNewPassword} className="space-y-4">
          <p className="text-white/70 text-center">Welcome! Choose a new password to finish setting up your account.</p>
          {passwordField('New password', true)}
          <Submit busy={busy} label="Set password" busyLabel="Saving…" />
        </form>
      )}

      {note && <p className="text-center text-sm text-white/70 mt-4" role="status">{note}</p>}
      {error && <p className="text-center text-sm text-white/80 mt-4" role="alert">{error}</p>}

      <div className="mt-10">
        <InstallGuide />
      </div>
    </div>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={card}>
      <label className="label block mb-1.5" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="text-xs text-white/40 mt-2">{hint}</p>}
    </div>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="h-10 underline-offset-4 hover:underline hover:text-white transition-colors">
      {children}
    </button>
  );
}

function Submit({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return (
    <div className="flex justify-center pt-2">
      <button type="submit" disabled={busy}
        className="w-full h-[50px] rounded-full bg-white/85 text-[#111214] text-sm tracking-wide transition-opacity disabled:opacity-40">
        {busy ? busyLabel : label}
      </button>
    </div>
  );
}
