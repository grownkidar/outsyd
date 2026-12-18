import assert from 'node:assert/strict';
import test from 'node:test';
import {ensureOnboardingWallet} from '../lib/onboarding-wallet.ts';

const id = 'did:privy:signup';
const email = {type:'email'};
const ethereum = {type:'wallet',chainType:'ethereum'};

test('a new email account gets a first embedded Ethereum wallet',async()=>{
  const calls = [];
  await ensureOnboardingWallet(id,async()=>({id,linkedAccounts:[email]}),async options=>calls.push(options));
  assert.deepEqual(calls,[{createAdditional:false}]);
});

test('the same account keeps its linked wallet and a different account cannot be provisioned',async()=>{
  const unexpected = async()=>assert.fail('Wallet creation must be skipped');
  await ensureOnboardingWallet(id,async()=>({id,linkedAccounts:[email,ethereum]}),unexpected);
  await assert.rejects(ensureOnboardingWallet(id,async()=>({id:'did:privy:different',linkedAccounts:[]}),unexpected),/account changed/);
});

test('a device can recover when another device has already created the wallet',async()=>{
  let current = [email];
  await ensureOnboardingWallet(id,async()=>({id,linkedAccounts:current}),async()=>{
    current = [email,ethereum];
    throw new Error('Wallet already created');
  });
  await assert.rejects(ensureOnboardingWallet(id,async()=>({id,linkedAccounts:[email]}),async()=>{
    throw new Error('Wallet service unavailable');
  }),/service unavailable/);
});
