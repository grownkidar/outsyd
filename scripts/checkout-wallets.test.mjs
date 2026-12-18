import assert from 'node:assert/strict';
import test from 'node:test';
import { checkoutWallets } from '../lib/checkout-wallets.ts';

const first = '0x'+'a'.repeat(40);
const second = '0x'+'b'.repeat(40);
const other = '0x'+'c'.repeat(40);
const firstUpper = '0x'+first.slice(2).toUpperCase();

test('card, bank transfer and free tickets can use linked addresses on an email-only device',()=>{
  const linked = [first,second,firstUpper];
  const offline = checkoutWallets(linked,[],second,false);
  assert.deepEqual(offline,{addresses:[firstUpper,second],recipient:second,wallet:undefined});

  const connected = {address:firstUpper,signingProvider:true};
  const sameAccount = checkoutWallets([first,second],[{address:other},connected],'',false);
  assert.deepEqual(sameAccount,{addresses:[first,second],recipient:first,wallet:connected});
});

test('ETH requires the selected wallet to be linked and connected on this device',()=>{
  assert.deepEqual(checkoutWallets([first],[{address:other}],'',true),{addresses:[],recipient:undefined,wallet:undefined});
  const connected = {address:second};
  assert.deepEqual(checkoutWallets([first,second],[connected],first,true),{addresses:[second],recipient:second,wallet:connected});
});
