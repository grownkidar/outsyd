import { BadgeCheck } from 'lucide-react';
import type { ProBadgeState } from '@/lib/organizer';

export function ProBadge({state,id}:{state?:ProBadgeState|null;id?:string}) {
  if (!state) return null;
  const verified = state.startsWith('verified_');
  return <span id={id} className="pro-badge" data-tier={state.endsWith('_premium') ? 'premium' : 'basic'} data-verified={verified}>
    <BadgeCheck size={18} aria-hidden="true"/>
    {verified ? 'Identity verified by Outsyd' : 'Pro Early Access · Identity not yet verified'}
  </span>;
}
