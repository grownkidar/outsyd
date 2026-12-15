import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { proDomain } from '@/lib/server/pro-billing';
import { simulateIdentity,simulationScenarios } from '@/lib/server/promoter-identity';

const parameters = z.object({scenario:z.enum(simulationScenarios),reference:z.uuid().optional()});

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const input = parameters.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Choose a synthetic test scenario.',400);
    return simulateIdentity(did,proDomain(),input.data.scenario,input.data.reference);
  });
}
