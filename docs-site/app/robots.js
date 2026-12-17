import { siteOrigin } from '../lib/server.mjs';

export const dynamic = 'force-dynamic';

export default function robots() {
  return siteOrigin ? {rules:{userAgent:'*',allow:'/',disallow:'/api/'},sitemap:new URL('/sitemap.xml',siteOrigin).href}
    : {rules:{userAgent:'*',disallow:'/'}};
}
