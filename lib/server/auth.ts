import 'server-only';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createLocalJWKSet, createRemoteJWKSet, importSPKI, jwtVerify, type JSONWebKeySet } from 'jose';
import { isAddress } from 'viem';
import { RequestError, required } from './db';
import { localTestingEnabled } from './mode';

let verificationKeys: ReturnType<typeof createRemoteJWKSet> | ReturnType<typeof createLocalJWKSet> | undefined;

function keySet(appId: string) {
  if (verificationKeys) return verificationKeys;
  if (localTestingEnabled()) {
    try {
      const snapshot = JSON.parse(readFileSync(resolve('.outsyd-local','privy-jwks.json'),'utf8')) as {
        appId: string; jwks: JSONWebKeySet;
      };
      if (snapshot.appId === appId) return verificationKeys = createLocalJWKSet(snapshot.jwks);
    } catch {
      // Without a local snapshot, use the app's published keys.
    }
  }
  return verificationKeys = createRemoteJWKSet(new URL(
    'https://auth.privy.io/api/v1/apps/' + encodeURIComponent(appId) + '/jwks.json',
  ), { timeoutDuration: 6000 });
}

export async function authenticate(request: Request) {
  const value = request.headers.get('authorization');
  const token = value?.startsWith('Bearer ') ? value.slice(7) : '';
  if (!token) throw new RequestError('Please sign in to continue.', 401);
  const appId = required('NEXT_PUBLIC_PRIVY_APP_ID');
  const pinned = process.env.PRIVY_VERIFICATION_KEY?.trim();
  const options = { issuer: 'privy.io', audience: appId, algorithms: ['ES256'], requiredClaims: ['sub','exp','iat','sid'] };
  try {
    const { payload } = pinned
      ? await jwtVerify(token,await importSPKI(pinned.replaceAll('\\n','\n'),'ES256'),options)
      : await jwtVerify(token,keySet(appId),options);
    if (payload.sub?.startsWith('did:privy:')) return payload.sub;
  } catch {
    throw new RequestError('Your session expired. Please sign in again.', 401);
  }
  throw new RequestError('Please sign in to continue.', 401);
}

type LinkedAccount = { type: string; chain_type?: string; address?: string };

async function linkedAccounts(did:string) {
  const appId = required('NEXT_PUBLIC_PRIVY_APP_ID');
  const credentials = Buffer.from(appId + ':' + required('PRIVY_APP_SECRET')).toString('base64');
  const res = await fetch('https://api.privy.io/v1/users/' + encodeURIComponent(did), {
    cache: 'no-store', signal: AbortSignal.timeout(10000),
    headers: { 'privy-app-id': appId, Authorization: 'Basic ' + credentials },
  });
  if (!res.ok) throw new Error('Privy account lookup failed (' + res.status + ').');
  const user = await res.json() as { id: string; linked_accounts: LinkedAccount[] };
  if (user.id !== did) throw new Error('Privy account lookup returned a different user.');
  return user.linked_accounts;
}

export async function linkedWalletAddresses(did: string) {
  return (await linkedAccounts(did)).flatMap((item)=>item.type === 'wallet' && item.chain_type === 'ethereum' && item.address && isAddress(item.address)
    ? [item.address.toLowerCase()] : []);
}

export async function linkedEmail(did:string) {
  const email = (await linkedAccounts(did)).find(({type})=>type === 'email')?.address?.trim().toLowerCase();
  if (!email) throw new RequestError('Add a verified email in Profile before subscribing.',409);
  return email;
}

export async function linkedWallet(did: string, wallet: string) {
  if (!isAddress(wallet) || !(await linkedWalletAddresses(did)).includes(wallet.toLowerCase())) {
    throw new RequestError('Select an Ethereum wallet linked to this account.', 403);
  }
}
