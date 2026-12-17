import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { isAddress } from 'viem';
import { authenticate, linkedWallet } from '@/lib/server/auth';
import { answer, db, getOrder, RequestError, required } from '@/lib/server/db';
import { configuredAddress, configuredChain, startOrResume, verifyPayment } from '@/lib/server/payments';
import { requireCompletedProfile } from '@/lib/server/profiles';
import { checkoutAvailability,localTestingEnabled,paystackTestMode,ticketFinanceEnabled } from '@/lib/server/mode';
import { claimLocalTicket } from '@/lib/server/local-tickets';
import { memberOrders,memberTicketPage } from '@/lib/server/member-orders';
import { requireActiveMember } from '@/lib/server/member-settings';
import { newEntryCode } from '@/lib/server/ticket-entry';
import { ticketChainMatchesMode } from '@/lib/ticket-chains';
import { requireTicketRpcUrl } from '@/lib/server/ticket-rpc';
import { limitRequest } from '@/lib/server/request-limits';
import { financePaymentReviews } from '@/lib/server/ticket-finance';

const uuid = z.uuid();
const historyCursor = z.tuple([z.iso.datetime({offset:true}),uuid]);
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reserve'), id: uuid, tier: uuid, wallet: z.string().refine((value) => isAddress(value)),
    method: z.enum(['card','bank_transfer','eth']), email: z.email().max(254).optional(), quantity: z.number().int().min(1).max(10).default(1),
    expectedPriceKobo:z.number().int().min(5000).max(200000000).optional(),
    promo:z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,20}$/).optional() }),
  z.object({ action: z.literal('verify'), id: uuid, hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() }),
  z.object({ action: z.literal('claim'), id: uuid, tier: uuid, wallet: z.string().refine((value) => isAddress(value)),
    quantity: z.number().int().min(1).max(10) }),
  z.object({ action: z.literal('test'), tier: z.string().max(32), wallet: z.string().refine((value) => isAddress(value)) }),
]);

export function GET(request: Request) {
  return answer(async () => {
    const did = await authenticate(request);
    await requireActiveMember(did);
    const params = new URL(request.url).searchParams;
    const view = params.get('view');
    if (view==='payments') return localTestingEnabled() ? [] : financePaymentReviews(did);
    if (view === 'entry') {
      const id = uuid.safeParse(params.get('ticket'));
      if (!id.success || localTestingEnabled()) throw new RequestError('An issued ticket is required.',400);
      await limitRequest(did,'ticket-entry');
      return newEntryCode(did,id.data);
    }
    if (view === 'ticket') {
      const id = uuid.safeParse(params.get('ticket'));
      if (!id.success) throw new RequestError('Choose a valid ticket.',400);
      return memberOrders(did,{ids:[id.data]});
    }
    if (view === 'history' || view === 'active') {
      const cursor = params.get('before');
      if (cursor===null) return memberTicketPage(did,view==='active');
      const parsed = historyCursor.safeParse(cursor.split('|'));
      if (!parsed.success) throw new RequestError('That ticket page could not be loaded.',400);
      const [at,id] = parsed.data;
      return memberTicketPage(did,view==='active',{at,id});
    }
    return memberOrders(did);
  });
}

export function POST(request: Request) {
  return answer(async () => {
    const did = await authenticate(request);
    await requireActiveMember(did);
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Check your checkout details and try again.',400);
    const input = parsed.data;
    if (input.action === 'test') {
      if (!localTestingEnabled()) throw new RequestError('Test checkout is unavailable.',404);
      await requireCompletedProfile(did);
      return claimLocalTicket(did,input.tier,input.wallet as `0x${string}`);
    }
    if (localTestingEnabled()) throw new RequestError('Only test checkout is available.',409);
    await limitRequest(did,input.action==='verify' ? 'payment-verify' : 'checkout');
    if (input.action === 'claim') {
      await requireCompletedProfile(did);
      if (!checkoutAvailability().free) throw new RequestError('Ticket issuance is temporarily unavailable.',503);
      const contract = configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase();
      await linkedWallet(did,input.wallet);
      const {data,error} = await db().rpc('outsyd_claim_free_tickets',{
        p_id:input.id,p_tier:input.tier,p_did:did,p_wallet:input.wallet.toLowerCase(),p_quantity:input.quantity,
        p_domain:paystackTestMode() ? 'test' : 'live',p_chain:configuredChain().id,p_contract:contract,
      });
      if (error?.code === 'PT503') throw new RequestError(error.message,503);
      if (error?.code === 'PT409' || error?.code === 'P0001') throw new RequestError(error.message,409);
      if (error) throw error;
      return {id:data as string};
    }
    if (input.action === 'reserve') {
      await requireCompletedProfile(did);
      const availability = checkoutAvailability();
      if (!(input.method === 'eth' ? availability.eth : availability.card)) {
        throw new RequestError('Checkout is being set up for this payment method.',503);
      }
      configuredAddress('NFT_CONTRACT_ADDRESS');
      required('NFT_MINTER_PRIVATE_KEY');
      requireTicketRpcUrl();
      if (input.method !== 'eth') {
        if (!input.email) throw new RequestError('Enter an email for your receipt.',400);
        required('PAYSTACK_SECRET_KEY');
      }
      const database = db();
      const [tier] = await Promise.all([
        database.from('ticket_types').select('events!inner(promoter_did,is_test)').eq('id',input.tier).maybeSingle(),
        linkedWallet(did,input.wallet),
      ]);
      if (tier.error) throw tier.error;
      const event = tier.data?.events as unknown as {promoter_did:string|null;is_test:boolean}|undefined;
      const chain = configuredChain();
      if (event && (event.is_test!==paystackTestMode() || !ticketChainMatchesMode(chain.id,event.is_test,availability.livePaystackOnSepolia))) {
        throw new RequestError('The ticket issuer is unavailable in this payment environment.',503);
      }
      const reservation = {
        p_id: input.id, p_tier: input.tier, p_did: did, p_wallet: input.wallet.toLowerCase(), p_method: input.method,
        p_quantity: input.quantity,
        p_promo:input.promo ?? null,
        p_chain: chain.id, p_treasury: input.method === 'eth' ? configuredAddress('ETH_TREASURY_ADDRESS').toLowerCase() : null,
      };
      const {data,error} = await database.rpc('outsyd_reserve_quoted_ticket_order',{
        ...reservation,p_domain:paystackTestMode() ? 'test' : 'live',p_finance:ticketFinanceEnabled(),
        p_expected_price_kobo:input.expectedPriceKobo ?? null,
      });
      if (error?.code === 'PT503') throw new RequestError(error.message,503);
      if (error?.code === 'PT409') throw new RequestError(error.message,409);
      if (error?.code === 'P0001') throw new RequestError(error.message,409);
      if (error) throw error;
      return startOrResume(data, input.email);
    }

    const order = await getOrder(input.id,did,paystackTestMode());
    if (!order) throw new RequestError('Order not found.',404);
    return { status: await verifyPayment(order,input.hash) };
  });
}
