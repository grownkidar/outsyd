import { eventSlugPattern,promoterSlugPattern } from '@/lib/catalog';

const appOrigin = 'https://outsyd.invalid';
const appPages = new Set(['/','/tickets','/profile','/saved','/settings','/notifications','/fulfillment','/promoters','/promoters/check-in','/docs','/contact-support']);

export function safeReturnPath(value?: string | null) {
  if (!value?.startsWith('/')) return '/';
  try {
    const url = new URL(value,appOrigin);
    const isEvent = url.pathname.startsWith('/events/') && eventSlugPattern.test(url.pathname.slice('/events/'.length));
    const isPromoter = url.pathname.startsWith('/p/') && promoterSlugPattern.test(url.pathname.slice('/p/'.length));
    return url.origin === appOrigin && (appPages.has(url.pathname) || isEvent || isPromoter) ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

export function withReturnPath(path: '/sign-in' | '/onboarding', destination: string) {
  return path + '?next=' + encodeURIComponent(safeReturnPath(destination));
}

