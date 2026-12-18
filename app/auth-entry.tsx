'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLogin, useLoginWithEmail, useModalStatus, usePrivy } from '@privy-io/react-auth';
import { appHomePath } from '@/lib/browser-landing';
import { hasPrivy } from './account';
import { AuthSheet, type AuthMode } from './auth-sheet';
import { safeReturnPath, withReturnPath } from './return-path';

export type PrivatePage = 'tickets' | 'profile' | 'saved' | 'promoters';

export const accessContext: Record<PrivatePage,string> = {
  tickets: 'Create an account or sign in to see your tickets.',
  profile: 'Create an account or sign in to open your profile.',
  saved: 'Create an account or sign in to see your saved events.',
  promoters: 'Create an account or sign in to explore Outsyd Pro for promoters.',
};

type Props = {
  close?: () => void;
  mode?: AuthMode;
  context?: string;
  destination?: PrivatePage;
  returnQuery?: string;
  inline?: boolean;
  returnTo?: string;
};

export function AuthEntry(props: Props) {
  if (!hasPrivy) return <AuthSheet close={props.close} context={props.context} initialMode={props.mode} inline={props.inline}/>;
  return <ConnectedAuth {...props}/>;
}

function ConnectedAuth({close, mode = 'sign-in', context, destination, returnQuery, inline, returnTo}: Props) {
  const { ready, authenticated } = usePrivy();
  const { isOpen } = useModalStatus();
  const router = useRouter();
  const [walletOpening,setWalletOpening] = useState(false);
  const [walletError,setWalletError] = useState('');
  const method = useRef<'email' | 'wallet' | null>(null);
  const completed = useRef(false);
  const destinationPath = returnTo ? safeReturnPath(returnTo) : destination
    ? '/' + destination + (returnQuery ? '?' + returnQuery : '') : undefined;

  function proceed(isNewUser: boolean) {
    if (completed.current) return;
    completed.current = true;
    if (isNewUser) {
      close?.();
      router.replace(withReturnPath('/onboarding',destinationPath ?? appHomePath));
    } else if (destinationPath) {
      close?.();
      if (inline) router.replace(destinationPath);
      else router.push(destinationPath);
    }
  }

  const { sendCode, loginWithCode } = useLoginWithEmail({
    onComplete: ({isNewUser,wasAlreadyAuthenticated}) => {
      if (!wasAlreadyAuthenticated && method.current === 'email') proceed(isNewUser);
    },
  });
  const { login } = useLogin({
    onComplete: ({isNewUser,wasAlreadyAuthenticated}) => {
      if (method.current !== 'wallet' || wasAlreadyAuthenticated) return;
      setWalletOpening(false);
      proceed(isNewUser);
    },
    onError: (code) => {
      if (method.current !== 'wallet') return;
      method.current = null;
      setWalletOpening(false);
      if (code !== 'exited_auth_flow') setWalletError(code === 'user_does_not_exist'
        ? 'Could not sign in with this wallet. Try another wallet or choose Create account.'
        : 'We couldn’t sign in with your wallet. Reconnect it and try again.');
    },
  });

  useEffect(() => {
    if (ready && authenticated && !method.current && !completed.current) {
      completed.current = true;
      if (destinationPath) {
        close?.();
        if (inline) router.replace(destinationPath);
        else router.push(destinationPath);
      }
    }
  },[ready,authenticated,destinationPath,close,router,inline]);

  function openWallet(disableSignup: boolean) {
    method.current = 'wallet';
    setWalletError('');
    setWalletOpening(true);
    try {
      login({ loginMethods:['wallet'], walletChainType:'ethereum-only', disableSignup });
    } catch {
      method.current = null;
      setWalletOpening(false);
      setWalletError('Wallet sign-in couldn’t open. Please try again.');
    }
  }

  async function verifyEmail(options: {code:string}) {
    method.current = 'email';
    try { await loginWithCode(options); }
    catch (error) { method.current = null; throw error; }
  }

  return <AuthSheet close={close} context={context} initialMode={mode} waiting={!ready} walletError={walletError} inline={inline}
    suspended={walletOpening || isOpen} actions={{sendCode,openWallet,loginWithCode:verifyEmail}}/>;
}
