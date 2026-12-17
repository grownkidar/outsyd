'use client';

import { useEffect,useLayoutEffect,useRef } from 'react';
import { usePathname } from 'next/navigation';
import { isBrowserLanding } from '@/lib/browser-landing';
import { isHandheldScreen,usePortraitBlocked } from './mobile-screen';

type LockableOrientation = ScreenOrientation & {
  lock?:(orientation:'portrait-primary')=>Promise<void>;
};

export function PortraitOrientation() {
  const publicLanding = isBrowserLanding(usePathname());
  const blocked = usePortraitBlocked() && !publicLanding;
  const dialog = useRef<HTMLDialogElement>(null);
  const message = useRef<HTMLParagraphElement>(null);

  useEffect(()=>{
    if (publicLanding) return;
    const orientation = screen.orientation as LockableOrientation|undefined;
    if (!isHandheldScreen() || !orientation || typeof orientation.lock!=='function') return;
    let pending = false;
    async function lock() {
      if (pending || document.visibilityState!=='visible') return;
      pending = true;
      try {
        await orientation?.lock?.('portrait-primary');
      } catch {
        // A regular browser tab or the underlying device can refuse the lock.
        // The prompt is driven by the actual screen orientation either way.
      } finally {
        pending = false;
      }
    }
    void lock();
    window.addEventListener('pageshow',lock);
    document.addEventListener('visibilitychange',lock);
    document.addEventListener('fullscreenchange',lock);
    return ()=>{
      window.removeEventListener('pageshow',lock);
      document.removeEventListener('visibilitychange',lock);
      document.removeEventListener('fullscreenchange',lock);
    };
  },[publicLanding]);

  useLayoutEffect(()=>{
    const overlay = dialog.current;
    if (!blocked || !overlay) return;
    const previousFocus = document.activeElement;
    const root = document.documentElement;
    root.dataset.portraitBlocked = 'true';

    let modal = false;
    if (typeof overlay.showModal==='function') {
      try {
        overlay.showModal();
        modal = true;
      } catch {
        overlay.setAttribute('open','');
      }
    } else overlay.setAttribute('open','');
    message.current?.focus({preventScroll:true});

    function keepFocus(event:FocusEvent) {
      if (event.target instanceof Node && !overlay?.contains(event.target)) {
        message.current?.focus({preventScroll:true});
      }
    }
    if (!modal) document.addEventListener('focusin',keepFocus);
    return ()=>{
      delete root.dataset.portraitBlocked;
      document.removeEventListener('focusin',keepFocus);
      if (modal && overlay.open) overlay.close();
      else overlay.removeAttribute('open');
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected &&
        (document.activeElement===document.body || overlay.contains(document.activeElement))) {
        previousFocus.focus({preventScroll:true});
      }
    };
  },[blocked]);

  return <dialog className="orientation-screen" ref={dialog} aria-modal="true" aria-labelledby="orientation-message"
    onCancel={event=>event.preventDefault()}>
    <div className="orientation-content">
      <img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" width="156" height="36"/>
      <p id="orientation-message" ref={message} tabIndex={-1}>Turn your phone upright for the best Outsyd experience.</p>
    </div>
  </dialog>;
}
