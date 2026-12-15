import 'server-only';
import type { EarningsReport,EarningsResponse } from '@/lib/earnings';
import { db,RequestError } from './db';
import { proDomain } from './pro-billing';
import { promoterRegistration,registrationStatus } from './promoter-registration';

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
  return {available:true,report:data as EarningsReport};
}
