'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { OutsydBrandIcon } from './outsyd-brand-icon';
import { Sheet } from './sheet';

export type AuthActions = {
  sendCode: (options: { email: string; disableSignup: boolean }) => Promise<void>;
  loginWithCode: (options: { code: string }) => Promise<void>;
  openWallet: (disableSignup: boolean) => void;
};

type Props = {
  close?: () => void;
  actions?: AuthActions;
  waiting?: boolean;
  suspended?: boolean;
  walletError?: string;
  context?: string;
  unavailableMessage?: string;
  initialMode?: AuthMode;
  inline?: boolean;
};

const resendDelay = 30;
export type AuthMode = 'sign-in' | 'sign-up';
type Action = 'send' | 'verify';

function emailError(error: unknown, action: Action) {
  const code = (error as { privyErrorCode?: string } | null)?.privyErrorCode;
  if (code === 'too_many_requests') return 'Too many attempts. Wait a moment before trying again.';
  if (code === 'user_does_not_exist') return 'Could not sign in with this email. Check the address or choose Create account.';
  if (action === 'verify') return 'We couldn’t verify that code. Check the latest email or request a new code.';
  return 'We couldn’t send a code. Check the email address and try again.';
}

export function AuthSheet({ close, actions, waiting, suspended, walletError, context,
  unavailableMessage = 'Sign-in is unavailable in this preview.', initialMode = 'sign-in', inline = false,
}: Props) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [working, setWorking] = useState<Action | null>(null);
  const pending = useRef(false);
  const [resendAt, setResendAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [dismissedWalletError, setDismissedWalletError] = useState(false);
  const [status, setStatus] = useState('');
  const codeField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const signup = mode === 'sign-up';
  const emailEnabled = Boolean(actions) && !waiting;

  useEffect(() => {
    if (!sentTo || !resendAt) return;
    function update() { setSeconds(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))); }
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [sentTo, resendAt]);

  useEffect(() => {
    if (!emailEnabled || suspended) return;
    if (inline && !sentTo && window.matchMedia('(max-width: 700px)').matches) return;
    (sentTo ? codeField.current : emailField.current)?.focus();
  }, [sentTo, mode, emailEnabled, suspended, inline]);

  function clearMessages() {
    setError('');
    setStatus('');
    setDismissedWalletError(true);
  }

  async function send(resending: boolean) {
    if (!actions || pending.current || (resending && Date.now() < resendAt)) return;
    const address = resending ? sentTo : email.trim();
    if (!address) return;
    clearMessages();
    pending.current = true;
    setWorking('send');
    try {
      await actions.sendCode({ email: address, disableSignup: !signup });
      setSentTo(address);
      setCode('');
      setSeconds(resendDelay);
      setResendAt(Date.now() + resendDelay * 1000);
      if (resending) {
        setStatus('A new code was sent.');
      }
    } catch (cause) {
      setError(emailError(cause, 'send'));
    } finally {
      pending.current = false;
      setWorking(null);
      if (resending) requestAnimationFrame(() => codeField.current?.focus());
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!actions || pending.current || !/^\d{6}$/.test(code)) return;
    clearMessages();
    pending.current = true;
    setWorking('verify');
    try {
      await actions.loginWithCode({ code });
    } catch (cause) {
      setError(emailError(cause, 'verify'));
      // Refocus after the disabled controls have been enabled.
      requestAnimationFrame(() => codeField.current?.select());
    } finally {
      pending.current = false;
      setWorking(null);
    }
  }

  if (suspended) return null;

  const problem = error || (!dismissedWalletError ? walletError : '');
  const title = sentTo ? 'Check your email' : signup ? 'Create your account' : 'Sign in to Outsyd';
  const content = <>
    {sentTo ? <>
      <p className="auth-intro">Enter the six-digit code sent to <strong>{sentTo}</strong>.</p>
      <form className="auth-form" onSubmit={verify}>
        <label className="field">
          Verification code
          <input ref={codeField} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            className="auth-code" value={code} required disabled={Boolean(working)}
            aria-describedby={problem ? 'auth-error' : undefined}
            onChange={(event) => {
              setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6));
              clearMessages();
            }}/>
        </label>
        <button className="button primary auth-submit" disabled={Boolean(working) || code.length !== 6}>
          {working === 'verify' ? 'Verifying…' : signup ? 'Verify and create account' : 'Verify and sign in'}
          <ArrowRight size={18} aria-hidden="true"/>
        </button>
      </form>
      <div className="auth-actions">
        <button type="button" className="plain" disabled={Boolean(working)} onClick={() => {
          clearMessages();
          setSentTo('');
          setCode('');
        }}><ArrowLeft size={16} aria-hidden="true"/> Change email</button>
        <button type="button" className="plain auth-link" disabled={Boolean(working) || seconds > 0} onClick={() => void send(true)}>
          {working === 'send' ? 'Sending…' : seconds ? `Resend in ${seconds}s` : 'Resend code'}
        </button>
      </div>
    </> : <>
      <p className="auth-intro">{context ?? 'Continue with an email code or your Ethereum wallet.'}</p>
      <form className="auth-form" onSubmit={(event) => { event.preventDefault(); void send(false); }}>
        <label className="field">
          Email address
          <input ref={emailField} type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
            maxLength={254} placeholder="you@example.com" value={email} required disabled={!emailEnabled || Boolean(working)}
            aria-describedby={problem ? 'auth-error' : undefined}
            onChange={(event) => { setEmail(event.currentTarget.value); clearMessages(); }}/>
        </label>
        <button className="button primary auth-submit" disabled={!emailEnabled || Boolean(working)}>
          {working === 'send' ? 'Sending code…' : 'Send email code'}<ArrowRight size={18} aria-hidden="true"/>
        </button>
      </form>
      <div className="auth-divider"><span>or</span></div>
      <button type="button" className="button secondary auth-wallet" disabled={!emailEnabled || Boolean(working)} onClick={() => {
        clearMessages();
        setDismissedWalletError(false);
        actions?.openWallet(!signup);
      }}><OutsydBrandIcon name="payment" size={18}/> Continue with Ethereum wallet</button>
      <div className="auth-switch">
        <span>{signup ? 'Already have an account?' : 'New to Outsyd?'}</span>
        <button type="button" className="plain auth-link" disabled={Boolean(working)} onClick={() => {
          clearMessages();
          setMode(signup ? 'sign-in' : 'sign-up');
        }}>{signup ? 'Sign in' : 'Create account'}</button>
      </div>
    </>}
    {!actions && !waiting && <p className="notice">{unavailableMessage}</p>}
    {problem && <p id="auth-error" className="danger" role="alert">{problem}</p>}
    {status && !problem && <p className="muted" role="status">{status}</p>}
  </>;
  return inline
    ? <section className="sheet auth-inline" aria-labelledby="entry-title"><h1 id="entry-title">{title}</h1>{content}</section>
    : <Sheet label={title} close={close ?? (() => {})}>{content}</Sheet>;
}
