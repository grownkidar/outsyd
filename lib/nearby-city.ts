import { locationKey } from './event-discovery';

export type Coordinates = {latitude:number;longitude:number};
export type CityLocation = [name:string,latitude:number,longitude:number,country:string];

export function distanceKm(from:Coordinates,to:Coordinates) {
  const latitude = (to.latitude-from.latitude)*Math.PI/180;
  const longitude = ((to.longitude-from.longitude+540)%360-180)*Math.PI/180;
  const east = longitude*Math.cos((from.latitude+to.latitude)*Math.PI/360);
  return 6371*Math.hypot(latitude,east);
}

export function nearbyCity(position:Coordinates,locations:readonly CityLocation[],eventCities:readonly string[]) {
  const closestByCountry = new Map<string,{name:string;distance:number}>();
  const markets = new Map(eventCities.map(city=>[locationKey(city),city]));
  let closest:{name:string;distance:number;country:string}|undefined;
  for (const [name,latitude,longitude,country] of locations) {
    if (Math.abs(latitude-position.latitude)>0.6) continue;
    const distance = distanceKm(position,{latitude,longitude});
    if (distance>60) continue;
    if (!closest || distance<closest.distance) closest = {name,distance,country};
    const market = markets.get(locationKey(name));
    if (market && distance<=25 && distance<(closestByCountry.get(country)?.distance ?? Infinity)) {
      closestByCountry.set(country,{name:market,distance});
    }
  }
  if (!closest) return '';
  return closestByCountry.get(closest.country)?.name ?? closest.name;
}
