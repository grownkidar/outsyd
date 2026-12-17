export function BrandIcon({name,size=18}) {
  return <svg width={size} height={size} aria-hidden="true" focusable="false">
    <use href={'/brand/outsyd-icons.svg#'+name}/>
  </svg>;
}
