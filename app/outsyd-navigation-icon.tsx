import { OutsydBrandIcon, type BrandIconName } from './outsyd-brand-icon';

type IconName = 'home' | 'discover' | 'tickets' | 'saved' | 'profile' | 'promoters';
const guideIcons:Partial<Record<IconName,BrandIconName>> = {discover:'discover',tickets:'ticket',promoters:'event'};

export function OutsydNavigationIcon({name,size=20}:{name:IconName;size?:number}) {
  const guideIcon = guideIcons[name];
  if (guideIcon) return <OutsydBrandIcon name={guideIcon} size={size}/>;
  return <svg width={size} height={size} aria-hidden="true" focusable="false"><use href={'/assets/outsyd-nav.svg#'+name}/></svg>;
}
