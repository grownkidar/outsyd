import type { Event } from './catalog';

export const testEvent: Event = {
  id: 'outsyd-test-night',
  slug: 'outsyd-test-night',
  title: 'Outsyd Test Night',
  description: 'Try the full ticket flow. Pick an admission tier and claim a real NFT on the local Ethereum test network. This event is for testing.',
  starts_at: '2027-02-27T19:00:00+01:00',
  ends_at: '2027-02-27T23:00:00+01:00',
  published_at: '2026-12-13T12:00:00+01:00',
  venue: 'Outsyd test venue',
  city: 'Lagos',
  category: 'Music',
  image_url: '/assets/hero.jpg',
  featured: true,
  sandbox: true,
  ticket_types: [
    { id: 'test-general', name: 'Regular', price_kobo: 0, eth_wei: null },
    { id: 'test-front-row', name: 'VIP', price_kobo: 0, eth_wei: null },
    { id: 'test-vvip', name: 'VVIP', price_kobo: 0, eth_wei: null },
  ],
};

export const testCapacity: Record<string,number> = { 'test-general':100, 'test-front-row':20, 'test-vvip':10 };
export const testCollectibles = [
  {name:'Outsyd Tee',image_url:'/assets/outsyd-tee.webp'},
  {name:'Outsyd Cap',image_url:'/assets/outsyd-cap.webp'},
] as const;
