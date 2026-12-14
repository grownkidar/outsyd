'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PrivyProvider, usePrivy } from '@privy-io/react-auth';
import { sepolia } from 'viem/chains';
import { ticketChain } from '@/lib/ticket-chains';
import type { Profile } from '@/lib/profile';
import { homeSessionCookie } from '@/lib/home-session';
import { useTheme } from './theme';

export const chain = ticketChain(process.env.NEXT_PUBLIC_CHAIN_ID) ?? sepolia;
export const hasPrivy = Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim());
type Account = {
  ready: boolean;
  signedIn: boolean;
  accountId?: string;
  profile: Profile | null;
  profileLoading: boolean;
  profileError: string;
  retryProfile: () => void;
  updateProfile: (profile: Profile | null) => void;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
};
const AccountContext = createContext<Account>({
  ready:true,signedIn:false,profile:null,profileLoading:false,profileError:'',
  retryProfile:() => {},updateProfile:() => {},
  api:async () => {throw new Error('Sign-in is unavailable.');},
});

export function useAccount() { return useContext(AccountContext); }

export function AccountProvider({ appId, children }: { appId?: string; children: ReactNode }) {
  const theme = useTheme();
  const config = useMemo(() => ({
    loginMethods: ['email','wallet'] as ('email' | 'wallet')[],
    defaultChain: chain,
    supportedChains: [chain],
    appearance: {
      theme,
      accentColor: '#95ff00' as const,
      walletChainType: 'ethereum-only' as const,
      logo: theme === 'light' ? '/assets/outsyd-mark-dark.svg' : '/assets/outsyd-mark.svg',
    },
  }),[theme]);
  if (!appId) return children;
  return <PrivyProvider appId={appId} config={config}><Session>{children}</Session></PrivyProvider>;
}

function Session({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, getAccessToken } = usePrivy();
  const did = ready && authenticated ? user?.id : undefined;
  const [current,setCurrent] = useState<{did:string;profile:Profile | null;error:string} | null>(null);
  const [reload,setReload] = useState(0);
  useEffect(()=>{
    if (!ready) return;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${homeSessionCookie}=${did ? '1' : ''}; Path=/; SameSite=Lax${secure}${did ? '' : '; Max-Age=0'}`;
  },[ready,did]);
  const api: Account['api'] = useCallback(async <T,>(url: string, init?: RequestInit) => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sign in to continue.');
    const headers = new Headers(init?.headers);
    headers.set('Authorization','Bearer '+accessToken);
    const response = await fetch(url,{...init,headers,cache:'no-store'});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? 'Could not complete the request.');
    return data as T;
  },[getAccessToken]);
  useEffect(() => {
    if (!did) { setCurrent(null); return; }
    const abort = new AbortController();
    api<{profile:Profile | null}>('/api/profile',{signal:abort.signal}).then((data) => {
      if (!abort.signal.aborted) setCurrent({did,profile:data.profile,error:''});
    }).catch((error:unknown) => {
      if (!abort.signal.aborted) setCurrent({did,profile:null,error:error instanceof Error ? error.message : 'Could not load your profile.'});
    });
    return () => abort.abort();
  },[api,did,reload]);
  const own = current?.did === did ? current : null;
  return <AccountContext.Provider value={{
    ready,signedIn:Boolean(did),accountId:did,profile:own?.profile ?? null,profileLoading:Boolean(did) && !own,profileError:own?.error ?? '',
    updateProfile: (profile) => { if (did) setCurrent({did,profile,error:''}); },
    retryProfile: () => { setCurrent(null); setReload((value) => value+1); },
    api,
  }}>{children}</AccountContext.Provider>;
}
