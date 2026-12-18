import { NextResponse,type NextRequest } from 'next/server';

export function proxy(request:NextRequest) {
  if (process.env.OUTSYD_BETA_ONLY==='1' && (
    !process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_') || process.env.NEXT_PUBLIC_CHAIN_ID?.trim()!=='84532'
  )) {
    return NextResponse.json({message:'The Beta workspace is temporarily unavailable.'},{
      status:503,headers:{'Cache-Control':'no-store'},
    });
  }

  if (request.nextUrl.pathname.startsWith('/api/')) return NextResponse.next();

  const nonce = crypto.randomUUID().replaceAll('-','');
  const development = process.env.NODE_ENV==='development' ? " 'unsafe-eval'" : '';
  const policy = [
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://sdk.snapkit.com${development}`,
    "script-src-attr 'none'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'",
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-outsyd-nonce',nonce);
  headers.set('Content-Security-Policy',policy);

  const response = NextResponse.next({request:{headers}});
  response.headers.set('Content-Security-Policy',policy);
  return response;
}

export const config = {
  matcher:['/((?!_next/static/|_next/image|assets/|branding/|pwa/|landing/|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|push-sw.js).*)'],
};
