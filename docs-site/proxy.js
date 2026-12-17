import { NextResponse } from 'next/server';

export function proxy(request) {
  const nonce = crypto.randomUUID().replaceAll('-','');
  const development = process.env.NODE_ENV==='development' ? " 'unsafe-eval'" : '';
  const policy = [
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development}`,
    "script-src-attr 'none'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'",
    'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-outsyd-nonce',nonce);
  headers.set('Content-Security-Policy',policy);

  const response = NextResponse.next({request:{headers}});
  response.headers.set('Content-Security-Policy',policy);
  return response;
}

export const config = {
  matcher:['/((?!api/|_next/static/|_next/image|brand/|guides/|favicon.ico|robots.txt|sitemap.xml).*)'],
};
