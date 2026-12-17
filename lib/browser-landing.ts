export const browserLandingPath = '/';
export const appHomePath = '/app';

export function isBrowserLanding(pathname: string) {
  return pathname === browserLandingPath;
}
