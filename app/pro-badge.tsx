import { BadgeCheck } from 'lucide-react';
import type { ProBadgeState } from '@/lib/organizer';

export function ProBadge({state,id,compact=false}:{state?:ProBadgeState|null;id?:string;compact?:boolean}) {
  if (!state) return null;
  const verified = state.startsWith('verified_');
  const label = verified ? 'Identity verified by Outsyd' : state.startsWith('waived_')
    ? 'Outsyd Pro · Identity verification waived' : 'Pro Early Access · Identity not yet verified';
  return <span id={id} className="pro-badge" data-tier={state.endsWith('_premium') ? 'premium' : 'basic'} data-verified={verified}
    role={compact ? 'img' : undefined} title={compact ? label : undefined} aria-label={compact ? label : undefined}>
    <BadgeCheck size={18} aria-hidden="true"/>
    {!compact && label}
  </span>;
}
