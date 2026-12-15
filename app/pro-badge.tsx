import { BadgeCheck } from 'lucide-react';
import type { ProBadgeState } from '@/lib/organizer';

export function ProBadge({state,id,compact=false,showIdentityDetails=false}:{
  state?:ProBadgeState|null;id?:string;compact?:boolean;showIdentityDetails?:boolean;
}) {
  if (!state) return null;
  const verified = state.startsWith('verified_');
  const waived = state.startsWith('waived_');
  const premium = state.endsWith('_premium');
  const showLabel = !compact && (!waived || showIdentityDetails);
  const label = waived ? (showIdentityDetails ? 'Outsyd Pro · Identity verification waived' : premium ? 'Outsyd Pro Premium' : 'Outsyd Pro Basic')
    : verified ? 'Identity verified by Outsyd' : 'Pro Early Access · Identity not yet verified';
  return <span id={id} className="pro-badge" data-tier={premium ? 'premium' : 'basic'} data-filled={verified || waived}
    role={showLabel ? undefined : 'img'} title={showLabel ? undefined : label} aria-label={showLabel ? undefined : label}>
    <BadgeCheck size={18} aria-hidden="true"/>
    {showLabel && label}
  </span>;
}
