import type { Profile } from '@/lib/profile';
import { OutsydNavigationIcon } from './outsyd-navigation-icon';

export function Avatar({ profile, image, size = 54 }: { profile?: Profile | null; image?:string|null; size?: number }) {
  const source = image ?? profile?.avatar ?? (profile?.gender === 'male' || profile?.gender === 'female'
    ? '/assets/avatar-' + profile.gender + '.png' : '');
  return <span className="avatar" style={{width:size,height:size}} aria-hidden="true">
    {source ? <img src={source} alt="" width={size} height={size}/> : <OutsydNavigationIcon name="profile" size={Math.round(size*.48)}/>}
  </span>;
}
