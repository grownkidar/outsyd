import type { MetadataRoute } from 'next';
import { appHomePath } from '@/lib/browser-landing';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id:'/',
    name:'Outsyd',
    short_name:'Outsyd',
    description:'Discover music, nightlife and culture. Find events and get tickets with Outsyd.',
    start_url:appHomePath,
    scope:'/',
    display:'standalone',
    orientation:'portrait-primary',
    background_color:'#95ff00',
    theme_color:'#95ff00',
    icons:[
      {src:'/pwa/icon-192.png',sizes:'192x192',type:'image/png'},
      {src:'/pwa/icon-512.png',sizes:'512x512',type:'image/png'},
    ],
  };
}
