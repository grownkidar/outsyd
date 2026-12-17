import 'server-only';
import { z } from 'zod';
import type { PayoutReview,PayoutStatus,PayoutWorkspace } from '@/lib/payouts';
import { db,RequestError } from './db';
import { isFinanceReviewer,livePayoutEnvironment,livePayoutsEnabled } from './payout-mode';
import { PaystackRequestError,requestPaystack } from './payments';
import { promoterRegistration,registrationStatus } from './promoter-registration';
import { supportedBanks } from './payout-requests';
import { limitRequest } from './request-limits';

const referencePrefix = 'out-live-pay-';
const recipientCode = z.string().regex(/^RCP_[A-Za-z0-9]{1,80}$/);
const bankDetails = z.object({account_number:z.string().regex(/^\d{10}$/),account_name:z.string().trim().min(2).max(120)});
const recipient = z.object({domain:z.literal('live'),type:z.literal('nuban'),currency:z.literal('NGN'),active:z.literal(true),
  recipient_code:recipientCode,details:z.object({account_number:z.string(),bank_code:z.string()})});
const providerTransfer = z.object({domain:z.literal('live'),amount:z.number().int().positive(),currency:z.literal('NGN'),
  reference:z.string(),status:z.string().regex(/^[a-z_]{1,40}$/),transfer_code:z.string().regex(/^TRF_[A-Za-z0-9]{1,80}$/),
  recipient:z.object({domain:z.literal('live'),recipient_code:recipientCode})});
const sendDetails = z.object({amount:z.number().int().min(5000),recipient:recipientCode});
const reviewPageSize = 25;

function requireLivePayouts() {
  if (!livePayoutsEnabled()) throw new RequestError('Live payouts are unavailable in this workspace.',403);
}

export function requireLiveFinanceReviewer(did:string) {
  requireLivePayouts();
  if (!isFinanceReviewer(did)) throw new RequestError('Finance review access is required.',403);
}

async function requireLivePromoter(did:string) {
  requireLivePayouts();
  if (registrationStatus(await promoterRegistration(did,'live')).state!=='approved') {
    throw new RequestError('Live payouts are available to approved promoters.',403);
  }
}

function check(error:{code?:string;message:string}|null) {
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
}

export async function livePayoutWorkspace(did:string) {
  await requireLivePromoter(did);
  const {data,error} = await db().rpc('outsyd_live_payout_workspace',{p_did:did});
  check(error);
  if (!data) throw new RequestError('Live payouts are available to approved promoters.',403);
  return data as PayoutWorkspace;
}

export async function livePayoutBanks(did:string) {
  await requireLivePromoter(did);
  return supportedBanks();
}

export async function verifyLivePayoutDestination(did:string,bankCode:string,accountNumber:string) {
  await requireLivePromoter(did);
  await limitRequest(did,'payout-bank');
  const database = db();
  const identity = await database.rpc('outsyd_live_payout_identity_matches',{p_did:did,p_beneficiary:null});
  check(identity.error);
  if (!identity.data) throw new RequestError('Verify your legal name with Outsyd before connecting a live bank account.',409);
  const bank = (await supportedBanks()).find(bank=>bank.code===bankCode);
  if (!bank) throw new RequestError('Choose a supported Nigerian bank.',400);
  const query = new URLSearchParams({account_number:accountNumber,bank_code:bankCode});
  const details = bankDetails.safeParse(await requestPaystack('bank/resolve?'+query).catch(()=>null));
  if (!details.success || details.data.account_number!==accountNumber) throw new RequestError('Paystack could not verify this bank account.',422);
  const beneficiary = details.data.account_name;
  const match = await database.rpc('outsyd_live_payout_identity_matches',{p_did:did,p_beneficiary:beneficiary});
  check(match.error);
  if (!match.data) throw new RequestError('Your verified legal name, Outsyd profile name and bank account name must match.',422);
  const destination = recipient.safeParse(await requestPaystack('transferrecipient',{
    name:beneficiary,bank_code:bankCode,account_number:accountNumber,type:'nuban',currency:'NGN',
  }).catch(()=>null));
  if (!destination.success || destination.data.details.account_number!==accountNumber || destination.data.details.bank_code!==bankCode) {
    throw new RequestError('Paystack could not register the verified bank account for payouts.',502);
  }
  const {data,error} = await database.rpc('outsyd_save_live_payout_destination',{
    p_did:did,p_beneficiary:beneficiary,p_bank:bank.name,p_last_four:accountNumber.slice(-4),p_recipient:destination.data.recipient_code,
  });
  check(error);
  return {id:data as string};
}

export async function requestLivePayout(did:string,id:string,destination:string,amountKobo:number) {
  await requireLivePromoter(did);
  await limitRequest(did,'payout-bank');
  const {data,error} = await db().rpc('outsyd_request_live_payout',{p_did:did,p_id:id,p_destination:destination,p_amount:amountKobo});
  check(error);
  return {id,status:data as PayoutStatus};
}

export async function livePayoutReviewQueue(did:string,status:PayoutStatus,page:number) {
  requireLiveFinanceReviewer(did);
  const {data,error,count} = await db().from('live_payout_requests')
    .select('id,promoter_did,status,amount_kobo,created_at,updated_at,review_note,provider_status,last_submission_at,live_payout_destinations!inner(beneficiary_name,bank_name,last_four,replaced_at)',{count:'exact'})
    .eq('status',status).order('created_at',{ascending:status==='pending'}).order('id')
    .range(page*reviewPageSize,(page+1)*reviewPageSize-1);
  check(error);
  const requests:PayoutReview[] = (data ?? []).map(row=>{
    const destination = row.live_payout_destinations as unknown as {beneficiary_name:string;bank_name:string;last_four:string;replaced_at:string|null};
    const isOwnRequest = row.promoter_did===did;
    return {id:row.id,status:row.status,amountKobo:row.amount_kobo,createdAt:row.created_at,updatedAt:row.updated_at,
      bank:destination.bank_name,lastFour:destination.last_four,beneficiary:destination.beneficiary_name,
      reference:row.last_submission_at ? referencePrefix+row.id : null,reviewNote:row.review_note,providerStatus:row.provider_status,
      isOwnRequest,canSend:!isOwnRequest && !destination.replaced_at};
  });
  return {requests,total:count ?? 0,pageSize:reviewPageSize,transfersEnabled:true,domain:'live' as const};
}

export async function reviewLivePayout(did:string,id:string,decision:'approved'|'rejected',note:string|null) {
  requireLiveFinanceReviewer(did);
  const {data,error} = await db().rpc('outsyd_manage_live_payout',{p_actor:did,p_id:id,p_action:decision,p_note:note});
  check(error);
  return {id,status:data.status as PayoutStatus};
}

async function reconcileTransfer(id:string) {
  const reference = referencePrefix+id;
  const result = await requestPaystack('transfer/verify/'+encodeURIComponent(reference)).catch(error=>{
    if (error instanceof PaystackRequestError && error.status===404) return null;
    throw error;
  });
  if (result===null) return null;
  const transfer = providerTransfer.parse(result);
  if (transfer.reference!==reference) throw new Error('Paystack returned a different transfer reference.');
  const {data,error} = await db().rpc('outsyd_record_live_transfer',{p_id:id,p_recipient:transfer.recipient.recipient_code,
    p_amount:transfer.amount,p_code:transfer.transfer_code,p_status:transfer.status});
  check(error);
  return {status:data as PayoutStatus,providerStatus:transfer.status};
}

export async function manageLiveTransfer(did:string,id:string,action:'send'|'check'|'retry'|'cancel') {
  requireLiveFinanceReviewer(did);
  await limitRequest(did,'payout-bank');
  const database = db();
  const {data:request,error:lookupError} = await database.from('live_payout_requests').select('promoter_did,last_submission_at').eq('id',id).maybeSingle();
  check(lookupError);
  if (!request || request.promoter_did===did) throw new RequestError('Another finance admin must manage this request.',403);
  if (action==='check' || action==='retry') {
    if (!request.last_submission_at) throw new RequestError('This request has no transfer to check.',409);
    const status = await reconcileTransfer(id);
    if (status || action==='check') return status ?? {status:'processing',unconfirmed:true};
  }
  const {data,error} = await database.rpc('outsyd_manage_live_payout',{p_actor:did,p_id:id,p_action:action,p_note:null});
  check(error);
  if (action==='cancel') return {status:'cancelled' as const};
  const payment = sendDetails.parse(data);
  try {
    await requestPaystack('transfer',{source:'balance',currency:'NGN',reference:referencePrefix+id,
      recipient:payment.recipient,amount:payment.amount,reason:'Outsyd promoter payout'});
  } catch {
    // An ambiguous provider response must retain the balance and reuse the same reference.
  }
  return await reconcileTransfer(id) ?? {status:'processing' as const,unconfirmed:true};
}

export async function confirmLiveTransfer(did:string,id:string,otp:string) {
  requireLiveFinanceReviewer(did);
  await limitRequest(did,'payout-bank');
  const actual = await reconcileTransfer(id);
  if (!actual || actual.providerStatus!=='otp') throw new RequestError('This transfer is no longer waiting for a Paystack approval code.',409);
  const {data,error} = await db().rpc('outsyd_manage_live_payout',{p_actor:did,p_id:id,p_action:'confirm',p_note:null});
  check(error);
  const code = z.string().regex(/^TRF_[A-Za-z0-9]{1,80}$/).parse(data.transferCode);
  try {
    await requestPaystack('transfer/finalize_transfer',{transfer_code:code,otp});
  } catch (cause) {
    const status = await reconcileTransfer(id);
    if (status && status.providerStatus!=='otp') return status;
    if (cause instanceof PaystackRequestError && cause.status<500) throw new RequestError('Paystack did not accept the approval code.',422);
    return {status:'processing' as const,unconfirmed:true};
  }
  return await reconcileTransfer(id) ?? {status:'processing' as const,unconfirmed:true};
}

export async function handleLiveTransferNotice(event:string,reference:string) {
  if (!['transfer.success','transfer.failed','transfer.reversed'].includes(event) || !reference.startsWith(referencePrefix)) return false;
  if (!livePayoutEnvironment()) throw new RequestError('The transfer belongs to the Live workspace.',409);
  const id = z.uuid().parse(reference.slice(referencePrefix.length));
  const status = await reconcileTransfer(id);
  if (!status || status.status==='processing' || (event==='transfer.reversed' && status.status!=='reversed')) {
    throw new RequestError('Paystack has yet to confirm this transfer update.',503);
  }
  return true;
}
