'use client';

import { useSyncExternalStore } from 'react';

const mobileWidth = 700;
const mobileQuery = '(max-width: 700px)';
type MobileNavigator = Navigator & { userAgentData?: {mobile:boolean} };
type LegacyWindow = Window & { orientation?:number };

export function isHandheldScreen() {
  const {userAgent,platform,maxTouchPoints} = navigator;
  if ((navigator as MobileNavigator).userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod|Windows Phone|Mobile|Tablet/i.test(userAgent)) return true;
  if (platform==='MacIntel' && maxTouchPoints>1) return true;
  // Desktop-site mode can hide the phone identifier. Use the physical screen here,
  // so resizing a desktop browser window cannot trigger the rotate prompt.
  return !/Windows|Macintosh/i.test(userAgent) && maxTouchPoints>0 &&
    window.matchMedia('(pointer: coarse) and (hover: none)').matches &&
    Math.min(screen.width,screen.height)<=mobileWidth;
}

function isLandscapeScreen() {
  const type = screen.orientation?.type;
  if (type) return type.startsWith('landscape');
  const angle = (window as LegacyWindow).orientation;
  if (typeof angle==='number' && Number.isFinite(angle)) return Math.abs(angle % 180)===90;
  return window.matchMedia('(orientation: landscape)').matches;
}

function portraitBlocked() {
  return isHandheldScreen() && isLandscapeScreen();
}

function mobileLayout() {
  if (portraitBlocked()) return Math.min(screen.width,screen.height)<=mobileWidth;
  return window.matchMedia(mobileQuery).matches;
}

function subscribe(callback:()=>void) {
  const orientation = screen.orientation;
  orientation?.addEventListener?.('change',callback);
  window.addEventListener('orientationchange',callback);
  window.addEventListener('resize',callback);
  window.addEventListener('pageshow',callback);
  return ()=>{
    orientation?.removeEventListener?.('change',callback);
    window.removeEventListener('orientationchange',callback);
    window.removeEventListener('resize',callback);
    window.removeEventListener('pageshow',callback);
  };
}

const serverDefault = ()=>false;

export function usePortraitBlocked() {
  return useSyncExternalStore(subscribe,portraitBlocked,serverDefault);
}

export function useMobileLayout() {
  return useSyncExternalStore(subscribe,mobileLayout,serverDefault);
}

export function useHandheldScreen():boolean|undefined {
  return useSyncExternalStore<boolean|undefined>(subscribe,isHandheldScreen,()=>undefined);
}
