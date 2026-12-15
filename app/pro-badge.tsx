import { BadgeCheck } from 'lucide-react';
import type { ProBadgeState } from '@/lib/organizer';

export function isVerifiedProBadge(state?:ProBadgeState|null) {
  return state?.startsWith('verified_') ?? false;
}

export function ProBadge({state,compact=false,context='public'}:{
  state?:ProBadgeState|null;compact?:boolean;context?:'public'|'event'|'workspace'|'administration';
}) {
  if (!state) return null;
  const verified = isVerifiedProBadge(state);
  if (context==='public' && !verified) return null;
  if (context==='workspace' && !state.startsWith('early_access_')) return null;

  const waived = state.startsWith('waived_');
  const premium = state.endsWith('_premium');
  const plan = premium ? 'Premium' : 'Basic';
  const waiverLabel = context==='administration' ? 'Outsyd Pro · Identity verification waived' : `Outsyd Pro ${plan}`;
  const label = verified ? 'Identity verified by Outsyd' : waived ? waiverLabel : 'Pro Early Access · Identity not yet verified';
  return <span className="pro-badge" data-tier={premium ? 'premium' : 'basic'} data-filled={verified || waived}
    role={compact ? 'img' : undefined} title={compact ? label : undefined} aria-label={compact ? label : undefined}>
    <BadgeCheck size={18} aria-hidden="true"/>
    {!compact && label}
  </span>;
}
