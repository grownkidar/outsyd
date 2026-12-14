export function mainnetWorkerConfig(context) {
  const env = globalThis.Netlify.env;
  if (context.deploy.context!=='production') return null;
  const chain = env.get('NEXT_PUBLIC_CHAIN_ID')?.trim();
  if (chain!=='8453' && !(chain==='84532' && env.get('OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA')==='1')) return null;

  const origin = URL.parse(env.get('APP_URL')?.trim() ?? '');
  const secret = env.get('CRON_SECRET')?.trim();
  const paystackKey = env.get('PAYSTACK_SECRET_KEY')?.trim();
  const contract = env.get('NFT_CONTRACT_ADDRESS')?.trim() ?? '';
  if (origin?.protocol!=='https:' || origin.username || origin.password || origin.pathname!=='/' || origin.search || origin.hash) {
    throw new Error('Set APP_URL to the Outsyd production HTTPS origin.');
  }
  if (!secret || !paystackKey?.startsWith('sk_live_') || !/^0x[0-9a-fA-F]{40}$/.test(contract)) {
    throw new Error('Configure the production worker secret, live Paystack key, and matching Base ticket contract.');
  }
  return {origin,secret,chainId:Number(chain)};
}
