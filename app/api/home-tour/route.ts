import { authenticate } from '@/lib/server/auth';
import { answer } from '@/lib/server/db';
import { dismissHomeTour, homeTourPending } from '@/lib/server/home-tour';
import { requireActiveMember } from '@/lib/server/member-settings';

async function activeAccount(request:Request) {
  const did = await authenticate(request);
  await requireActiveMember(did);
  return did;
}

export function GET(request:Request) {
  return answer(async()=>({pending:await homeTourPending(await activeAccount(request))}));
}

export function PUT(request:Request) {
  return answer(async()=>{
    await dismissHomeTour(await activeAccount(request));
    return {pending:false};
  });
}
