import assert from 'node:assert/strict';
import test from 'node:test';
import { generatePrivateKey } from 'viem/accounts';
import { checkBetaRelease } from './check-beta-release.mjs';

const workerKey = generatePrivateKey();
const paystackFixtureKey = mode => `sk_${mode}_placeholder`;
const beta = {
  OUTSYD_BETA_ONLY: '1',
  NEXT_PUBLIC_CHAIN_ID: '84532',
  PAYSTACK_SECRET_KEY: paystackFixtureKey('test'),
  APP_URL: 'https://beta.example.com',
  NEXT_PUBLIC_OUTSYD_DOCS_URL: 'https://docs.example.com',
  NFT_CONTRACT_ADDRESS: '0x1111111111111111111111111111111111111111',
  NFT_MINTER_PRIVATE_KEY: workerKey,
  SUPABASE_URL: 'https://db.example.com',
  SUPABASE_SECRET_KEY: 'example',
  NEXT_PUBLIC_PRIVY_APP_ID: 'example',
  PRIVY_APP_SECRET: 'example',
  CRON_SECRET: 'example',
  ETH_RPC_URL: 'https://rpc.example.com',
};

function docsResponse(appUrl = beta.APP_URL) {
  return new Response(`<title>Outsyd Docs</title><a href="${appUrl}/">Open Outsyd</a>`, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

test('Beta requires the published Docs home and Getting Started guide', async () => {
  const pages = [];
  await checkBetaRelease(beta, async url => {
    pages.push(url.href);
    return docsResponse();
  });
  assert.deepEqual(pages, ['https://docs.example.com/', 'https://docs.example.com/getting-started']);
  await assert.rejects(checkBetaRelease(beta, async url => url.pathname === '/'
    ? docsResponse() : new Response(null, { status: 404 })), /Getting Started/);
  await assert.rejects(checkBetaRelease(beta, async () => docsResponse('https://wrong.example.com')), /OUTSYD_APP_URL/);
});

test('Beta rejects real payments and missing ticket issuer settings', async () => {
  const unexpectedRequest = () => assert.fail('Invalid release settings should fail before requesting Docs');
  await assert.rejects(checkBetaRelease({ ...beta, PAYSTACK_SECRET_KEY: paystackFixtureKey('live') }, unexpectedRequest), /Paystack Test/);
  await assert.rejects(checkBetaRelease({ ...beta, NFT_CONTRACT_ADDRESS: '' }, unexpectedRequest), /Sepolia ticket contract/);
  await assert.rejects(checkBetaRelease({ ...beta, NFT_MINTER_PRIVATE_KEY: '' }, unexpectedRequest), /Sepolia minting wallet/);
  await assert.rejects(checkBetaRelease({ ...beta, ETH_RPC_URL: '', CRON_SECRET: '' }, unexpectedRequest), /CRON_SECRET.*ETH_RPC_URL/);
});
