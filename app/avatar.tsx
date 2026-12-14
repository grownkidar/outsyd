import { UserRound } from 'lucide-react';
import type { Profile } from '@/lib/profile';

export function Avatar({ profile, size = 54 }: { profile: Profile | null; size?: number }) {
  const image = profile?.avatar ?? (profile?.gender === 'male' || profile?.gender === 'female'
    ? '/assets/avatar-' + profile.gender + '.png' : '');
  return <span className="avatar" style={{width:size,height:size}} aria-hidden="true">
    {image ? <img src={image} alt="" width={size} height={size}/> : <UserRound size={Math.round(size*.48)}/>}
  </span>;
}
