import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createPublicClient, getAddress, http, isAddress, toHex, type Hash } from 'viem';
import { ticketChain,ticketChainMatchesMode } from '@/lib/ticket-chains';
import { requireTicketRpcUrl } from './ticket-rpc';
import { db, RequestError, required, type Order } from './db';
import { livePaystackOnBaseSepolia,paystackTestMode } from './mode';

export const configuredChain = () => {
  const chain = ticketChain(process.env.NEXT_PUBLIC_CHAIN_ID);
  if (!chain) throw new Error('Unsupported ticket network.');
  return chain;
};

export const chainClient = () => createPublicClient({
  chain: configuredChain(), transport: http(requireTicketRpcUrl(), { timeout: 8000, retryCount: 0 }),
});

export function configuredAddress(name: string) {
  const value = required(name);
  if (!isAddress(value)) throw new Error('Invalid Ethereum address: ' + name);
  return getAddress(value);
}

export function confirmations() {
  const value = Number(process.env.ETH_CONFIRMATIONS ?? 3);
  if (!Number.isInteger(value) || value < 2 || value > 128) throw new Error('Invalid confirmation count.');
  return BigInt(value);
}

export const orderData = (id: string) => ('0x4f555453' + id.replaceAll('-', '')) as Hash;
const providerRef = (id: string) => 'outsyd-' + id;

export class PaystackRequestError extends Error {
  constructor(readonly status:number) { super('Paystack request failed ('+status+').'); }
}

export async function requestPaystackResponse<T>(path:string,body?:object,signal?:AbortSignal) {
  const timeout = AbortSignal.timeout(9000);
  const res = await fetch('https://api.paystack.co/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', redirect:'error', signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
    headers: { Authorization: 'Bearer ' + required('PAYSTACK_SECRET_KEY'), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new PaystackRequestError(res.status);
  const result = await res.json() as { status: boolean; data: T; meta?:unknown };
  if (!result.status) throw new PaystackRequestError(res.status);
  return result;
}

export async function requestPaystack<T>(path:string,body?:object,signal?:AbortSignal):Promise<T> {
  return (await requestPaystackResponse<T>(path,body,signal)).data;
}

const paystack = <T,>(path:string,body?:object)=>requestPaystack<T>('transaction/'+path,body);

export async function checkoutUrl(order: Order, email: string) {
  if (order.checkout_url) return order.checkout_url;
  const callback = new URL('/tickets', required('APP_URL'));
  const data = await paystack<{ authorization_url: string }>('initialize', {
    amount: order.price_kobo, currency: 'NGN', channels: [order.method], email,
    reference: providerRef(order.id), callback_url: callback.href,
  });
  const url = new URL(data.authorization_url);
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com') throw new Error('Unexpected Paystack checkout URL.');
  const { error } = await db().from('orders').update({ checkout_url: url.href }).eq('id', order.id);
  if (error) throw error;
  return url.href;
}

export async function startOrResume(order: Order, email?: string) {
  if (order.status !== 'pending' || Date.parse(order.expires_at) <= Date.now()) {
    throw new RequestError('This reservation has ended. Check My tickets for its payment status.', 409);
  }
  if (order.method === 'eth') {
    return {
      id: order.id, chainId: order.chain_id, recipient: order.treasury_address, data: orderData(order.id),
      value: toHex(BigInt(order.eth_wei!)), hash: order.submitted_hash,
    };
  }
  if (order.checkout_url) return { id: order.id, url: order.checkout_url };
  if (!email) throw new RequestError('Enter an email for the payment receipt.', 400);
  return { id: order.id, url: await checkoutUrl(order,email) };
}

async function settle(order: Order, ref: string, paidAt: Date, charge?:{domain:string;amount:number;fees?:number|null}) {
  if (!Number.isFinite(paidAt.getTime())) throw new Error('Payment verification returned an invalid timestamp.');
  if (order.status==='pending' && configuredChain().id !== order.chain_id) throw new Error('Order network does not match issuer settings.');
  const token = BigInt('0x' + order.id.replaceAll('-', '')).toString();
  const database = db();
  const payment = {
    p_id: order.id, p_ref: ref, p_paid_at: paidAt.toISOString(),
    p_contract: configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase(), p_token: token,
  };
  const fee = charge?.fees;
  const { data, error } = charge && order.ticket_finance_policy
    ? await database.rpc('outsyd_confirm_ticket_charge',{
      ...payment,p_domain:charge.domain,p_amount_kobo:charge.amount,
      p_processing_fee_kobo:typeof fee==='number' && Number.isSafeInteger(fee) && fee>=0 && fee<=charge.amount ? fee : null,
    })
    : await database.rpc('settle_outsyd_order',payment);
  if (error) throw error;
  return data as string;
}

export async function verifyPayment(order: Order, submittedHash?:string) {
  if (order.status !== 'pending' && !order.ticket_finance_policy) return order.status;
  const test = paystackTestMode();
  const temporary = livePaystackOnBaseSepolia();
  const database = db();
  const {data,error} = await database.from('ticket_types').select('events!inner(is_test)').eq('id',order.ticket_type_id).single();
  if (error) throw error;
  const event = data.events as unknown as {is_test:boolean};
  if (event.is_test!==test || (order.status==='pending' &&
    (order.chain_id!==configuredChain().id || !ticketChainMatchesMode(order.chain_id,test,temporary)))) {
    throw new RequestError('This order belongs to a different checkout environment.',409);
  }
  if (order.method !== 'eth') {
    const reference = providerRef(order.id);
    const data = await paystack<{ status:string; amount:number; currency:string; reference:string; channel:string; paid_at:string; domain:string; fees?:number|null }>(
      'verify/' + encodeURIComponent(reference),
    );
    if (data.status !== 'success') return order.status;
    if (data.domain !== (test ? 'test' : 'live') || data.amount !== order.price_kobo || data.currency !== 'NGN' ||
      data.reference !== reference || order.method !== data.channel) {
      throw new Error('Paystack payment does not match the order.');
    }
    return settle(order, 'paystack:' + reference, new Date(data.paid_at), data);
  }

  if (temporary) throw new RequestError('This checkout accepts NGN payments through Paystack.',409);
  if (submittedHash) {
    const hash = submittedHash.toLowerCase();
    const {error} = await database.from('orders').update({submitted_hash:hash})
      .eq('id',order.id).eq('privy_did',order.privy_did).eq('status','pending');
    if (error) throw error;
    order.submitted_hash = hash;
  }
  if (!order.submitted_hash) return 'pending';
  const client = chainClient();
  if (await client.getChainId() !== order.chain_id) throw new Error('ETH checkout network does not match.');
  const hash = order.submitted_hash as Hash;
  const [tx, receipt] = await Promise.all([
    client.getTransaction({ hash }).catch((error: Error) => {
      if (error.name !== 'TransactionNotFoundError') throw error;
      return null;
    }),
    client.getTransactionReceipt({ hash }).catch((error: Error) => {
      if (error.name !== 'TransactionReceiptNotFoundError') throw error;
      return null;
    }),
  ]);
  if (!tx) return 'pending';
  if (tx.to?.toLowerCase() !== order.treasury_address || tx.from.toLowerCase() !== order.wallet_address ||
      tx.value !== BigInt(order.eth_wei!) || tx.input.toLowerCase() !== orderData(order.id)) {
    throw new RequestError('This transaction does not match the checkout.', 400);
  }
  if (!receipt) return 'pending';
  if (receipt.status !== 'success') throw new RequestError('The wallet transaction failed. Start a new payment.', 409);
  if ((await client.getBlockNumber()) - receipt.blockNumber + 1n < await confirmations()) return 'pending';
  const block = await client.getBlock({ blockHash: receipt.blockHash });
  return settle(order, 'eth:' + order.chain_id + ':' + hash, new Date(Number(block.timestamp) * 1000));
}

function validHmac(value: string, message: Uint8Array, key: string, prefix = '') {
  return /^[0-9a-f]{128}$/.test(value) && timingSafeEqual(
    Buffer.from(value, 'hex'), createHmac('sha512', key).update(prefix).update(message).digest(),
  );
}

export function validPaystackWebhook(headers: Headers, raw: Uint8Array) {
  const secret = process.env.PAYSTACK_WEBHOOK_SECRET?.trim();
  if (!secret) return validHmac(headers.get('x-paystack-signature') ?? '', raw, required('PAYSTACK_SECRET_KEY'));
  const parts = (headers.get('paystack-signature') ?? '').split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  return Boolean(timestamp && /^\d+$/.test(timestamp) && Math.abs(Date.now()/1000 - Number(timestamp)) <= 300 &&
    parts.some((part) => part.startsWith('v1=') && validHmac(part.split(':')[1] ?? '', raw, secret, timestamp + '.')));
}
