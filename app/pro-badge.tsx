import { BadgeCheck } from 'lucide-react';
import type { ProBadgeState } from '@/lib/organizer';

export function isVerifiedProBadge(state?:ProBadgeState|null) {
  return state?.startsWith('verified_') ?? false;
}

export function ProBadge({state,compact=false,context='profile',domain='live'}:{
  state?:ProBadgeState|null;compact?:boolean;context?:'profile'|'event'|'workspace'|'administration';
  domain?:'live'|'test';
}) {
  if (!state) return null;
  const verified = isVerifiedProBadge(state);
  const waived = state.startsWith('waived_');
  const earlyAccess = state.startsWith('early_access_');
  if (context==='profile' && !verified && !waived && !(domain==='test' && earlyAccess)) return null;
  if (context==='workspace' && !earlyAccess) return null;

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
