import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mainnetWorkerConfig } from '../netlify/mainnet-worker-config.mjs';

test('Netlify keeps published Beta ticket jobs on Paystack Test and Base Sepolia',t=>{
  const env = new Map(Object.entries({
    APP_URL:'https://beta.example',CRON_SECRET:'worker-fixture',
    NFT_CONTRACT_ADDRESS:'0x'+'1'.repeat(40),OUTSYD_BETA_ONLY:'1',
    NEXT_PUBLIC_CHAIN_ID:'84532',PAYSTACK_SECRET_KEY:'sk_test_fixture',
  }));
  const previous = globalThis.Netlify;
  globalThis.Netlify = {env:{get:key=>env.get(key)}};
  t.after(()=>{
    if (previous===undefined) delete globalThis.Netlify;
    else globalThis.Netlify=previous;
  });

  const published = {deploy:{context:'production'}};
  const preview = {deploy:{context:'deploy-preview'}};
  assert.equal(mainnetWorkerConfig(published)?.chainId,84532);
  assert.equal(mainnetWorkerConfig(preview),null);

  env.set('PAYSTACK_SECRET_KEY','sk_live_fixture');
  env.set('OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA','1');
  assert.throws(()=>mainnetWorkerConfig(published),/Paystack key for this workspace/);
  env.set('NEXT_PUBLIC_CHAIN_ID','8453');
  assert.equal(mainnetWorkerConfig(published),null);

  env.delete('OUTSYD_BETA_ONLY');
  assert.equal(mainnetWorkerConfig(published)?.chainId,8453);
  env.set('NEXT_PUBLIC_CHAIN_ID','84532');
  assert.equal(mainnetWorkerConfig(published)?.chainId,84532);
  env.delete('OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA');
  assert.equal(mainnetWorkerConfig(published),null);
});
