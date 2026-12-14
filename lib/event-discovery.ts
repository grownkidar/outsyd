import type { Event } from './catalog';

export type SearchInterest = {category:string;searched_at:string};
export const searchInterestDays = 30;
const day = 86400000;
export const locationKey = (value:string)=>value.trim().toLowerCase();

export function matchesEventSearch(event:Event,query:string) {
  const terms = locationKey(query).split(/\s+/).filter(Boolean);
  const fields = [event.title,event.venue,event.city,event.category,event.description].join(' ').toLowerCase();
  return terms.every(term=>fields.includes(term));
}

export function featureProblems(event:Event,allowTest:boolean,now=Date.now()) {
  const problems:string[] = [];
  if (!(Date.parse(event.starts_at)>now)) problems.push('Event must be upcoming');
  if (!event.city.trim() || !event.venue.trim() || !event.category.trim()) problems.push('Add a city, venue and category');
  if (event.title.trim().length<2 || event.description.trim().length<20) problems.push('Add a title and a description of at least 20 characters');
  if (!event.image_url.trim() || (!allowTest && event.image_url==='/assets/hero.jpg')) problems.push('Upload an event cover');
  if (!allowTest && event.is_test) problems.push('Test listings are excluded from the live carousel');
  if (event.hasAvailableTickets===false || !event.ticket_types.length) problems.push('At least one ticket tier must have availability');
  return problems;
}

const byDate = (a:Event,b:Event)=>Date.parse(a.starts_at)-Date.parse(b.starts_at) || a.slug.localeCompare(b.slug);
const featurePriority = (event:Event)=>event.featurePriority ?? Number(event.featured);
const featuredRating = (event:Event)=>{
  const count = event.ratings_enabled && !event.promoter_free_listing ? event.ratingCount ?? 0 : 0;
  return ((event.communityRating ?? 3)*count + 3*3)/(count+3);
};

export function cityFeaturedEvents(events:Event[],city:string,allowTest:boolean,now=Date.now()) {
  return events.filter(event=>locationKey(event.city)===locationKey(city) && featurePriority(event)>0 && !featureProblems(event,allowTest,now).length)
    .sort((a,b)=>featurePriority(b)-featurePriority(a) || featuredRating(b)-featuredRating(a) || byDate(a,b)).slice(0,3);
}

export function recommendedEvents(events:Event[],interests:string[],searches:SearchInterest[],now=Date.now()) {
  const explicit = new Set(interests.map(locationKey));
  const searchScores = new Map(searches.map(({category,searched_at})=>[
    locationKey(category),Math.max(0,1-(now-Date.parse(searched_at))/(searchInterestDays*day)),
  ]));
  const score = (event:Event)=>{
    const category = locationKey(event.category);
    return Number(explicit.has(category))*5 + (searchScores.get(category) ?? 0)*4 + Number(event.collections?.includes('popular') ?? false);
  };
  const ranked = events.filter(event=>Date.parse(event.starts_at)>now && event.hasAvailableTickets!==false && event.ticket_types.length>0)
    .sort((a,b)=>score(b)-score(a) || byDate(a,b));
  const perCategory = new Map<string,number>();
  const varied = ranked.filter(event=>{
    const category = locationKey(event.category);
    const count = perCategory.get(category) ?? 0;
    perCategory.set(category,count+1);
    return count<2;
  });
  const included = new Set(varied.map(event=>event.id));
  return [...varied,...ranked.filter(event=>!included.has(event.id))];
}
