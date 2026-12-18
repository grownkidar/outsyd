export type BrandIconName = 'discover' | 'ticket' | 'access' | 'event' | 'community' | 'venue' | 'security' | 'payment';

export function OutsydBrandIcon({name,size=20,className}:{name:BrandIconName;size?:number;className?:string}) {
  return <svg width={size} height={size} className={className} aria-hidden="true" focusable="false">
    <use href={'/branding/outsyd-icons.svg#'+name}/>
  </svg>;
}
