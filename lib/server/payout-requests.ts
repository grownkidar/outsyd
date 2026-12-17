import 'server-only';
import { z } from 'zod';
import type { PayoutBank,PayoutReview,PayoutStatus,PayoutWorkspace } from '@/lib/payouts';
import { db,RequestError } from './db';
import { requestPaystackResponse } from './payments';
import { isFinanceReviewer,testPayoutsEnabled,testTransfersEnabled } from './payout-mode';
import { createPaystackTestRecipient,initiatePaystackTestTransfer,makeTestPayoutReference,PaystackSandboxError,requestPaystackSandbox,
  testPayoutReference,verifyPaystackTestTransfer } from './paystack-test-transfers';
import { promoterRegistration,registrationStatus } from './promoter-registration';

const bankList = z.array(z.object({code:z.string(),name:z.string(),type:z.string(),active:z.boolean(),is_deleted:z.boolean().optional()}));
const bankPage = z.object({next:z.string().max(200).nullish()});
const accountDetails = z.object({account_number:z.string().regex(/^\d{10}$/),account_name:z.string().trim().min(2).max(120)});
const reviewPageSize = 25;

function requireTestMode() {
  if (!testPayoutsEnabled()) throw new RequestError('Payment requests are unavailable in this workspace.',403);
}

export async function requireTestPayoutPromoter(did:string) {
  requireTestMode();
  const registration = await promoterRegistration(did,'test');
  if (registrationStatus(registration).state!=='approved') throw new RequestError('This promoter is ineligible for test payouts.',403);
}

function requireTestFinanceReviewer(did:string) {
  requireTestMode();
  if (!isFinanceReviewer(did)) throw new RequestError('Finance review access is required.',403);
}

function payoutError(error:{code?:string;message:string}|null) {
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
}

export async function payoutWorkspace(did:string):Promise<PayoutWorkspace> {
  await requireTestPayoutPromoter(did);
  const {data,error} = await db().rpc('outsyd_test_payout_workspace',{p_did:did});
  payoutError(error);
  if (!data) throw new RequestError('This promoter is ineligible for test payouts.',403);
  return {...data,transfersEnabled:testTransfersEnabled()} as PayoutWorkspace;
}

export async function supportedBanks():Promise<PayoutBank[]> {
  const query = new URLSearchParams({country:'nigeria',currency:'NGN',type:'nuban',perPage:'100',use_cursor:'true'});
  const banks = new Map<string,PayoutBank>();
  for (let page=0;page<10;page++) {
    const response = await requestPaystackResponse<unknown>('bank?'+query);
    for (const {code,name,type,active,is_deleted} of bankList.parse(response.data)) {
      if (active && !is_deleted && type==='nuban' && /^\d{2,8}$/.test(code) && name.trim().length>0 && name.trim().length<=120) {
        banks.set(code,{code,name:name.trim()});
      }
    }
    const next = response.meta ? bankPage.parse(response.meta).next : null;
    if (!next) return [...banks.values()].sort((a,b)=>a.name.localeCompare(b.name,'en-NG'));
    query.set('next',next);
  }
  throw new RequestError('Could not load the full test bank directory. Try again later.',503);
}

export async function payoutBanks(did:string) {
  await requireTestPayoutPromoter(did);
  return supportedBanks();
}

export async function verifyPayoutDestination(did:string,bankCode:string,accountNumber:string) {
  await requireTestPayoutPromoter(did);
  const database = db();
  const attempt = await database.rpc('outsyd_allow_test_bank_check',{p_did:did});
  payoutError(attempt.error);
  if (!attempt.data) throw new RequestError('Too many bank checks. Try again in 15 minutes.',429);

  const bank = (await supportedBanks()).find(item=>item.code===bankCode);
  if (!bank) throw new RequestError('Choose a supported Nigerian bank.',400);
  const query = new URLSearchParams({account_number:accountNumber,bank_code:bank.code});
  const details = accountDetails.safeParse(await requestPaystackSandbox('bank/resolve?'+query).catch(()=>null));
  if (!details.success || details.data.account_number!==accountNumber) {
    throw new RequestError('Paystack could not verify this test bank account.',422);
  }
  const input = {
    p_did:did,p_beneficiary:details.data.account_name,p_bank:bank.name,p_last_four:accountNumber.slice(-4),
  };
  if (testTransfersEnabled()) {
    const match = await database.rpc('outsyd_test_payout_name_matches',{p_did:did,p_beneficiary:input.p_beneficiary});
    payoutError(match.error);
    if (!match.data) throw new RequestError('The bank account name must match the full name in your Outsyd profile.',422);
    const recipient = await createPaystackTestRecipient(input.p_beneficiary,bank.code,accountNumber).catch(()=>{
      throw new RequestError('Paystack could not register the sandbox recipient. Try verifying again.',502);
    });
    const result = await database.rpc('outsyd_save_test_transfer_destination',{...input,p_recipient:recipient});
    payoutError(result.error);
    return {id:result.data as string};
  }
  const result = await database.rpc('outsyd_save_test_payout_destination',input);
  payoutError(result.error);
  return {id:result.data as string};
}

export async function requestTestPayout(did:string,id:string,destination:string,amountKobo:number) {
  await requireTestPayoutPromoter(did);
  if (testTransfersEnabled()) {
    const recipient = await db().from('test_payout_recipients').select('destination_id').eq('destination_id',destination).maybeSingle();
    payoutError(recipient.error);
    if (!recipient.data) throw new RequestError('Verify your bank account again for sandbox transfers.',409);
  }
  const {data,error} = await db().rpc('outsyd_request_test_payout',{
    p_did:did,p_id:id,p_destination:destination,p_amount:amountKobo,
  });
  payoutError(error);
  return {id,status:data as PayoutStatus};
}

export async function payoutReviewQueue(did:string,status:PayoutStatus,page:number) {
  requireTestFinanceReviewer(did);
  const {data,error,count} = await db().from('test_payout_request_status')
    .select('id,promoter_did,status,amount_kobo,created_at,updated_at,review_note,beneficiary_name,bank_name,last_four,reference,provider_status,can_send',{count:'exact'})
    .eq('status',status).order('created_at',{ascending:status==='pending'}).order('id')
    .range(page*reviewPageSize,(page+1)*reviewPageSize-1);
  payoutError(error);
  const rows = data as unknown as {id:string;promoter_did:string;status:PayoutStatus;amount_kobo:number;created_at:string;updated_at:string|null;
    review_note:string|null;beneficiary_name:string;bank_name:string;last_four:string;reference:string|null;
    provider_status:string|null;can_send:boolean}[];
  const requests:PayoutReview[] = rows.map(row=>({id:row.id,status:row.status,amountKobo:row.amount_kobo,
    createdAt:row.created_at,updatedAt:row.updated_at,reviewNote:row.review_note,reference:row.reference,
    beneficiary:row.beneficiary_name,bank:row.bank_name,lastFour:row.last_four,
    isOwnRequest:row.promoter_did===did,canSend:row.can_send,providerStatus:row.provider_status}));
  return {requests,total:count ?? 0,pageSize:reviewPageSize,transfersEnabled:testTransfersEnabled()};
}

export async function reviewTestPayout(did:string,id:string,decision:'approved'|'rejected',note:string|null) {
  requireTestFinanceReviewer(did);
  const {data,error} = await db().rpc('outsyd_review_test_payout',{p_actor:did,p_id:id,p_decision:decision,p_note:note});
  payoutError(error);
  return {id,status:data as PayoutStatus};
}

const transferDetails = z.object({
  reference:testPayoutReference,recipient:z.string().regex(/^RCP_[a-zA-Z0-9]{1,80}$/),amount:z.number().int().positive(),start:z.boolean(),
});
const transferNotices = new Set(['transfer.success','transfer.failed','transfer.reversed']);

async function reconcileTestTransfer(reference:string) {
  let transfer;
  try {
    transfer = await verifyPaystackTestTransfer(reference);
  } catch (error) {
    if (error instanceof PaystackSandboxError && error.httpStatus===404) return null;
    throw new RequestError('Paystack could not confirm this test transfer. Check its status again.',502);
  }
  const {data,error} = await db().rpc('outsyd_record_test_payout_transfer',{
    p_reference:reference,p_domain:transfer.domain,p_amount:transfer.amount,p_recipient:transfer.recipient.recipient_code,
    p_transfer_code:transfer.transfer_code,p_provider_status:transfer.status,
  });
  payoutError(error);
  return {status:data as PayoutStatus,providerStatus:transfer.status};
}

export async function handleTestTransferNotice(event:string,reference:string) {
  if (!transferNotices.has(event)) return false;
  if (!testTransfersEnabled() || !testPayoutReference.safeParse(reference).success) return true;
  const attempt = await db().from('test_payout_transfers').select('payout_id').eq('reference',reference).maybeSingle();
  payoutError(attempt.error);
  if (!attempt.data) return true;
  const verified = await reconcileTestTransfer(reference);
  if (!verified || verified.status==='processing' || (event==='transfer.reversed' && verified.status==='completed')) {
    throw new RequestError('Paystack has yet to confirm this transfer update.',503);
  }
  return true;
}

export async function manageTestTransfer(did:string,id:string,action:'send'|'check'|'retry'|'cancel') {
  requireTestFinanceReviewer(did);
  const database = db();
  if (action==='cancel') {
    const {data,error} = await database.rpc('outsyd_cancel_unsent_test_payout',{p_actor:did,p_id:id});
    payoutError(error);
    return {status:data as PayoutStatus};
  }
  if (!testTransfersEnabled()) throw new RequestError('Sandbox transfers are disabled in this workspace.',403);

  const reference = makeTestPayoutReference(id);
  if (action==='check' || action==='retry') {
    const attempt = await database.from('test_payout_transfers').select('payout_id').eq('reference',reference).maybeSingle();
    payoutError(attempt.error);
    if (!attempt.data) throw new RequestError('This request has no test transfer to check.',404);
    const verified = await reconcileTestTransfer(reference);
    if (verified) return verified;
    if (action==='check') return {status:'processing' as const,unconfirmed:true};
  }

  const {data,error} = await database.rpc('outsyd_prepare_test_payout_transfer',{p_actor:did,p_id:id,p_retry:action==='retry'});
  payoutError(error);
  const transfer = transferDetails.parse(data);
  let starterBusiness = false;
  if (transfer.start) {
    try {
      await initiatePaystackTestTransfer(transfer.reference,transfer.recipient,transfer.amount);
    } catch (cause) {
      // A timeout can leave the transfer accepted by Paystack. Reconcile by the same reference.
      starterBusiness = cause instanceof PaystackSandboxError && cause.starterBusiness;
    }
  }
  return await reconcileTestTransfer(transfer.reference) ?? {status:'processing' as const,unconfirmed:true,starterBusiness};
}
