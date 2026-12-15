import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const hook = registerHooks({
  resolve(specifier,context,nextResolve) {
    if (specifier==='server-only') return {url:'data:text/javascript,',shortCircuit:true};
    return nextResolve(specifier,context);
  },
});
const {createPaystackTestRecipient,initiatePaystackTestTransfer,verifyPaystackTestTransfer,PaystackSandboxError} =
  await import('../lib/server/paystack-test-transfers.ts');
hook.deregister();

test('Paystack sandbox transport blocks live credentials and verifies the provider record',async t=>{
  const previousKey = process.env.PAYSTACK_SECRET_KEY;
  t.after(()=>{
    if (previousKey===undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = previousKey;
  });
  let provider;
  const fetch = t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.ok(url.startsWith('https://api.paystack.co/'));
    assert.equal(options.headers.Authorization,'Bearer sk_test_fixture');
    assert.equal(options.redirect,'error');
    return provider(url,options);
  });
  const reference = 'out-test-pay-88e8a664-7bf5-47a3-9e9a-e8b7005e34d0';
  const recipient = 'RCP_sample';
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_fixture';
  await assert.rejects(initiatePaystackTestTransfer(reference,recipient,100000),/test secret is required/);
  assert.equal(fetch.mock.callCount(),0);

  process.env.PAYSTACK_SECRET_KEY = 'sk_test_fixture';
  await assert.rejects(initiatePaystackTestTransfer('outsyd-payout-test-'+reference.slice(-36),recipient,100000));
  assert.equal(fetch.mock.callCount(),0);
  provider = async (url,options)=>{
    assert.ok(url.endsWith('/transferrecipient'));
    assert.equal(options.method,'POST');
    assert.equal(JSON.parse(options.body).account_number,'1000000001');
    return Response.json({status:true,data:{domain:'test',currency:'NGN',type:'nuban',active:true,
      recipient_code:recipient,details:{bank_code:'057',account_number:'1000000001'}}});
  };
  assert.equal(await createPaystackTestRecipient('Sample User','057','1000000001'),recipient);

  provider = async (url,options)=>{
    assert.ok(url.endsWith('/transfer'));
    assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{
      source:'balance',currency:'NGN',reference,recipient,amount:100000,reason:'Outsyd sandbox payout',
    });
    return Response.json({status:true,data:{status:'pending'}});
  };
  await initiatePaystackTestTransfer(reference,recipient,100000);

  provider = async ()=>Response.json({message:'You cannot initiate third party payouts as a starter business'},{status:400});
  await assert.rejects(initiatePaystackTestTransfer(reference,recipient,100000),
    error=>error instanceof PaystackSandboxError && error.httpStatus===400 && error.starterBusiness);
  provider = async ()=>Response.json({status:false},{status:404});
  await assert.rejects(verifyPaystackTestTransfer(reference),error=>error instanceof PaystackSandboxError && error.httpStatus===404);
  const verification = {domain:'test',reference,currency:'NGN',amount:100000,status:'success',transfer_code:'TRF_sample',
    recipient:{domain:'test',recipient_code:recipient}};
  provider = async (url,options)=>{
    assert.ok(url.endsWith('/transfer/verify/'+reference));
    assert.equal(options.method,'GET');
    return Response.json({status:true,data:verification});
  };
  assert.deepEqual(await verifyPaystackTestTransfer(reference),verification);
  verification.domain = 'live';
  await assert.rejects(verifyPaystackTestTransfer(reference),/Unexpected Paystack sandbox transfer details/);
});
