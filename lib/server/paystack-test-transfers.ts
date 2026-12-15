import 'server-only';
import { z } from 'zod';

const recipientCode = z.string().regex(/^RCP_[a-zA-Z0-9]{1,80}$/);
const recipientResponse = z.object({
  domain:z.literal('test'),currency:z.literal('NGN'),type:z.literal('nuban'),
  active:z.literal(true),recipient_code:recipientCode,
  details:z.object({account_number:z.string(),bank_code:z.string()}),
});
const transferResponse = z.object({
  domain:z.literal('test'),currency:z.literal('NGN'),amount:z.number().int(),
  reference:z.string(),status:z.string().regex(/^[a-z_]{1,40}$/),
  transfer_code:z.string().regex(/^TRF_[a-zA-Z0-9]{1,80}$/),
  recipient:z.object({domain:z.literal('test'),recipient_code:recipientCode}),
});

const referencePrefix = 'out-test-pay-';
export const makeTestPayoutReference = (id:string) => referencePrefix+id;
export const testPayoutReference = z.string().max(50).refine(reference=>
  reference.startsWith(referencePrefix) && z.uuid().safeParse(reference.slice(referencePrefix.length)).success);

export class PaystackSandboxError extends Error {
  readonly httpStatus:number;
  readonly starterBusiness:boolean;

  constructor(httpStatus:number,starterBusiness=false) {
    super('Paystack sandbox request failed.');
    this.httpStatus = httpStatus;
    this.starterBusiness = starterBusiness;
  }
}

export async function requestPaystackSandbox(path:string,body?:object) {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!key || !/^sk_test_[a-zA-Z0-9]+$/.test(key)) throw new Error('A Paystack test secret is required.');
  const response = await fetch('https://api.paystack.co/'+path,{
    method:body ? 'POST' : 'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    ...(body ? {body:JSON.stringify(body)} : {}),
  });
  if (!response.ok) {
    const rejection = path==='transfer' && response.status===400 ? await response.json().catch(()=>null) : null;
    const starterBusiness = rejection?.message==='You cannot initiate third party payouts as a starter business';
    throw new PaystackSandboxError(response.status,starterBusiness);
  }
  const payload = z.object({status:z.literal(true),data:z.unknown()}).safeParse(await response.json());
  if (!payload.success) throw new PaystackSandboxError(response.status);
  return payload.data.data;
}

export async function createPaystackTestRecipient(name:string,bankCode:string,accountNumber:string) {
  const result = recipientResponse.safeParse(await requestPaystackSandbox('transferrecipient',{
    type:'nuban',currency:'NGN',name,bank_code:bankCode,account_number:accountNumber,
  }));
  if (!result.success || result.data.details.account_number!==accountNumber || result.data.details.bank_code!==bankCode) {
    throw new Error('Paystack sandbox recipient does not match the verified bank account.');
  }
  return result.data.recipient_code;
}

export async function initiatePaystackTestTransfer(reference:string,recipient:string,amount:number) {
  await requestPaystackSandbox('transfer',{
    source:'balance',currency:'NGN',reference:testPayoutReference.parse(reference),recipient,amount,reason:'Outsyd sandbox payout',
  });
}

export async function verifyPaystackTestTransfer(reference:string) {
  const result = transferResponse.safeParse(
    await requestPaystackSandbox('transfer/verify/'+encodeURIComponent(testPayoutReference.parse(reference))),
  );
  if (!result.success || result.data.reference!==reference) throw new Error('Unexpected Paystack sandbox transfer details.');
  return result.data;
}
