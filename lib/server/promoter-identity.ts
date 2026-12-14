import 'server-only';
import { randomUUID } from 'node:crypto';
import { db,RequestError } from './db';
import { hasHostedDatabase } from './mode';

type Domain = 'test'|'live';
export const simulationScenarios = ['success','invalid_nin','profile_mismatch','face_mismatch','liveness_failure',
  'pending','outage','timeout','insufficient_balance','rate_limit','delayed_callback','duplicate_callback','technical_failure','manual_review'] as const;
type Scenario = (typeof simulationScenarios)[number];
export type VerificationResult = {status:'pending'|'verified'|'unsuccessful'|'technical_error'|'manual_review';reference:string;
  nin_verified:boolean;profile_matched:boolean;face_matched:boolean;liveness_verified:boolean};
interface VerificationProvider<Input> {
  name:string;
  mode:'simulation'|'sandbox'|'live';
  verify(input:Input,reference:string):VerificationResult|Promise<VerificationResult>;
}

const simulation:VerificationProvider<Scenario> = {
  name:'synthetic',mode:'simulation',
  verify(scenario,reference) {
    const success = scenario==='success' || scenario==='duplicate_callback';
    const status = success ? 'verified' : scenario==='pending' || scenario==='delayed_callback' ? 'pending'
      : scenario==='manual_review' ? 'manual_review' : ['outage','timeout','insufficient_balance','rate_limit','technical_failure'].includes(scenario)
        ? 'technical_error' : 'unsuccessful';
    return {status,reference,nin_verified:success || ['profile_mismatch','face_mismatch','liveness_failure'].includes(scenario),
      profile_matched:success || ['face_mismatch','liveness_failure'].includes(scenario),face_matched:success || scenario==='liveness_failure',liveness_verified:success};
  },
};

function provider(domain:Domain) {
  if (domain==='test' && process.env.NODE_ENV!=='production' && process.env.VERIFICATION_MODE==='simulation') return simulation;
  return null;
}

export function verificationMode(domain:Domain):'disabled'|'simulation'|'sandbox'|'live' {
  if (provider(domain)) return 'simulation';
  return 'disabled';
}

export async function identitySummary(did:string,domain:Domain) {
  if (!hasHostedDatabase()) return {mode:'disabled',phase:'early_access',deadline:null,status:null};
  const database = db();
  const [rollout,deadline,current] = await Promise.all([
    database.from('promoter_verification_rollout').select('phase').single(),
    database.from('promoter_verification_deadlines').select('deadline').eq('privy_did',did).eq('domain',domain).maybeSingle(),
    database.from('promoter_identity_cases').select('status').eq('privy_did',did).eq('domain',domain).order('created_at',{ascending:false}).limit(1).maybeSingle(),
  ]);
  if (rollout.error) throw rollout.error;
  if (deadline.error) throw deadline.error;
  if (current.error) throw current.error;
  return {mode:verificationMode(domain),phase:rollout.data.phase,deadline:deadline.data?.deadline ?? null,status:current.data?.status ?? null};
}

export async function simulateIdentity(did:string,domain:Domain,scenario:Scenario,reference?:string) {
  const adapter = provider(domain);
  if (!adapter) throw new RequestError('Identity verification is currently unavailable.',403);
  const result = await adapter.verify(scenario,reference ?? randomUUID());
  const {data,error} = await db().rpc('outsyd_apply_identity_simulation',{
    p_did:did,p_reference:result.reference,p_result:result,
  });
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
  return {reference:result.reference,status:data,mode:adapter.mode};
}
