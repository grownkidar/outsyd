import { pathToFileURL } from 'node:url';
import { isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

function httpsOrigin(value,name) {
  const url = URL.parse(value?.trim() ?? '');
  if (url?.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash) {
    throw new Error(`Set ${name} to the published HTTPS site address.`);
  }
  return url.origin;
}

export async function checkBetaRelease(env=process.env, request=fetch) {
  if (env.OUTSYD_BETA_ONLY!=='1' || env.NEXT_PUBLIC_CHAIN_ID?.trim()!=='84532' ||
      !env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_') || env.OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA==='1') {
    throw new Error('Beta requires OUTSYD_BETA_ONLY, Base Sepolia, and the Paystack Test key.');
  }
  const app = httpsOrigin(env.APP_URL,'APP_URL');
  const docs = httpsOrigin(env.NEXT_PUBLIC_OUTSYD_DOCS_URL,'NEXT_PUBLIC_OUTSYD_DOCS_URL');
  if (app===docs) throw new Error('Use the published companion Docs site address.');

  if (!isAddress(env.NFT_CONTRACT_ADDRESS?.trim() ?? '')) {
    throw new Error('Configure the Base Sepolia ticket contract address for Beta.');
  }
  try {
    privateKeyToAccount(env.NFT_MINTER_PRIVATE_KEY?.trim() ?? '');
  } catch {
    throw new Error('Configure the Base Sepolia minting wallet on the server.');
  }
  const required = ['SUPABASE_URL','SUPABASE_SECRET_KEY','NEXT_PUBLIC_PRIVY_APP_ID','PRIVY_APP_SECRET','CRON_SECRET'];
  const missing = required.filter(name=>!env[name]?.trim());
  if (!env.ETH_RPC_URL?.trim() && !env.ALCHEMY_API_KEY?.trim()) missing.push('ETH_RPC_URL or ALCHEMY_API_KEY');
  if (missing.length) {
    throw new Error('Configure Beta settings for '+missing.join(', ')+'.');
  }

  const pages = await Promise.all(['/', '/getting-started'].map(async path=>{
    const response = await request(new URL(path,docs),{signal:AbortSignal.timeout(12000),redirect:'error'});
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      throw new Error('Publish the Beta documentation and verify that its Getting Started guide is available.');
    }
    return response.text();
  }));
  if (!pages.every(html=>html.includes('Outsyd Docs')) ||
      !pages[0].includes(`href="${app}"`) && !pages[0].includes(`href="${app}/"`)) {
    throw new Error('Set OUTSYD_APP_URL on the Docs project to the Beta site and publish the latest guides.');
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    await checkBetaRelease();
    console.log('Beta deployment settings and companion Docs verified.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Beta release validation failed.');
    process.exitCode = 1;
  }
}
