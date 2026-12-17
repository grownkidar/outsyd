import 'server-only';
import type { EarningsReport,EarningsResponse } from '@/lib/earnings';
import { db,getOrder,RequestError } from './db';
import { proDomain } from './pro-billing';
import { promoterRegistration,registrationStatus } from './promoter-registration';
import { reconcileTicketFinance } from './ticket-finance';

export async function promoterEarnings(did:string,event:string|null,page:number):Promise<EarningsResponse> {
  const domain = proDomain();
  const registration = await promoterRegistration(did,domain);
  if (registrationStatus(registration).state!=='approved') {
    throw new RequestError('Earnings are available to registered promoters in good standing.',403);
  }

  const {data,error} = await db().rpc('outsyd_promoter_earnings',{
    p_did:did,p_domain:domain,p_event:event,p_page:page,
  });
  if (error?.code==='PGRST202') return {available:false};
  if (error) throw error;
  if (!data) throw new RequestError('Earnings are available to registered promoters in good standing.',403);
  return {available:true,report:data as EarningsReport,domain};
}

export async function syncPromoterPayment(did:string,id:string) {
  const domain = proDomain();
  if (domain!=='live' || registrationStatus(await promoterRegistration(did,domain)).state!=='approved') {
    throw new RequestError('Live settlement checks are available to approved promoters.',403);
  }
  const {data,error} = await db().from('ticket_finance_orders').select('order_id').eq('order_id',id).eq('promoter_did',did).eq('domain',domain).maybeSingle();
  if (error) throw error;
  const order = data && await getOrder(id,undefined,false);
  if (!order || order.status!=='paid') throw new RequestError('This confirmed ticket payment could not be found.',404);
  return reconcileTicketFinance(order);
}
