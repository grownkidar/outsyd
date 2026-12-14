import { z } from 'zod';

const url = z.union([z.literal(''),z.url({protocol:/^https?$/})]).default('');
export const organizerSchema = z.object({
  name:z.string().trim().min(2).max(100),
  category:z.enum(['Individual organizer','Event company','Venue','Collective','Other']),
  description:z.string().trim().min(10).max(500),
  contact:z.union([z.literal(''),z.email()]).default(''),
  social:url,
  website:url,
  evidence:url,
});
export type Organizer = z.infer<typeof organizerSchema>;
export const promoterCategoryLabel = (category:Organizer['category'])=>category==='Individual organizer' ? 'Individual promoter' : category;
export const organizerDecisions = ['approved','additional_information_required','rejected','suspended','revoked'] as const;
export type OrganizerDecision = (typeof organizerDecisions)[number];
export type OrganizerStatus = 'not_started'|'pending_review'|OrganizerDecision;
export const organizerTermsVersion = 'organizer-2026-12';
export const earlyAccessDisclosure = 'pro-early-access-2026-12';
export const proBadgeStates = ['early_access_basic','early_access_premium','verified_basic','verified_premium','waived_basic','waived_premium'] as const;
export type ProBadgeState = typeof proBadgeStates[number];
