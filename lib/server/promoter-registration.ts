import 'server-only';
import { organizerTermsVersion,type Organizer,type OrganizerDecision,type OrganizerStatus } from '@/lib/organizer';
import { db,RequestError } from './db';
import { hasHostedDatabase } from './mode';
import { requireCompletedProfile } from './profiles';

type Domain = 'test'|'live';
export async function promoterRegistration(did:string,domain:Domain) {
  if (!hasHostedDatabase()) return null;
  const {data,error} = await db().from('promoter_registrations')
    .select('organizer_status,organizer_details,submitted_at,review_note,free_activated_at')
    .eq('privy_did',did).eq('domain',domain).maybeSingle();
  if (error) throw error;
  return data;
}

export function registrationStatus(row:Awaited<ReturnType<typeof promoterRegistration>>) {
  return {
    available:hasHostedDatabase(),
    state:(row?.submitted_at ? row.organizer_status : 'not_started') as OrganizerStatus,
    details:(row?.organizer_details ?? null) as Organizer|null,
    note:row?.review_note as string|null|undefined,
  };
}

export async function submitOrganizer(did:string,domain:Domain,organizer:Organizer) {
  if (!hasHostedDatabase()) throw new RequestError('Promoter registration is currently unavailable.',503);
  const member = await requireCompletedProfile(did);
  if (!member) throw new RequestError('Complete your personal profile first.',409);
  const {error} = await db().rpc('outsyd_submit_organizer',{
    p_did:did,p_domain:domain,p_slug:member.username,p_city:member.city,
    p_details:{...organizer,termsVersion:organizerTermsVersion,termsAcceptedAt:new Date().toISOString()},
  });
  if (error?.code==='23505') throw new RequestError('This profile handle is already in use. Update your username in Profile.',409);
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
}

export async function requireOrganizer(did:string,domain:Domain) {
  const row = await promoterRegistration(did,domain);
  const {state} = registrationStatus(row);
  if (state==='not_started') throw new RequestError('Register as a promoter to continue.',403);
  if (state==='suspended' || state==='revoked' || state==='rejected') throw new RequestError('Your promoter account is restricted. Contact support for help.',403);
}

export function isOrganizerAdmin(did:string) {
  const admins = process.env.OUTSYD_PROMOTER_ADMINS?.split(',').map(value=>value.trim()) ?? [];
  return admins.includes(did);
}

export function requireOrganizerAdmin(did:string) {
  if (!isOrganizerAdmin(did)) throw new RequestError('Promoter management access is required.',403);
}

export async function reviewOrganizer(actor:string,did:string,domain:Domain,decision:OrganizerDecision,note:string) {
  requireOrganizerAdmin(actor);
  const {error} = await db().rpc('outsyd_review_organizer',{
    p_actor:actor,p_did:did,p_domain:domain,p_status:decision,p_note:note || null,
  });
  if (error?.code==='P0001') throw new RequestError(error.message,409);
  if (error) throw error;
}
