import { answer,RequestError } from '@/lib/server/db';
import { confirmPromoterRegistration } from '@/lib/server/promoter-registration';

export function POST(request:Request,{params}:{params:Promise<{domain:string}>}) {
  return answer(async()=>{
    const {domain} = await params;
    if (domain!=='test' && domain!=='live') throw new RequestError('Verification endpoint was not found.',404);
    return confirmPromoterRegistration(request,domain);
  });
}
