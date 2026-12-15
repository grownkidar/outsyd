'use client';

import { usePathname } from 'next/navigation';
import { useEffect,useState,type ReactNode } from 'react';
import { supportEmailHref } from '@/lib/help';

const recoveryPaths = new Set(['/admin/maintenance','/sign-in','/onboarding']);

export function MaintenanceGate({children}:{children:ReactNode}) {
  const pathname = usePathname();
  const [active,setActive] = useState(false);

  useEffect(()=>{
    const controller = new AbortController();
    let inFlight = false;
    async function check() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const response = await fetch('/api/maintenance',{cache:'no-store',signal:controller.signal});
        if (!response.ok) return;
        const status = await response.json() as {active?:unknown};
        if (!controller.signal.aborted && typeof status.active==='boolean') setActive(status.active);
      } catch { /* Retain the last confirmed workspace status. */ }
      finally {inFlight = false;}
    }
    void check();
    const interval = window.setInterval(check,30000);
    window.addEventListener('focus',check);
    window.addEventListener('outsyd:maintenance',check);
    return ()=>{
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus',check);
      window.removeEventListener('outsyd:maintenance',check);
    };
  },[pathname]);

  if (!active || recoveryPaths.has(pathname)) return children;
  return <main className="maintenance-page wrap" aria-labelledby="maintenance-title">
    <section className="profile-panel stack maintenance-panel">
      <img className="rail-mark-light" src="/assets/outsyd-mark.svg" alt="Outsyd" width="155" height="36"/>
      <img className="rail-mark-dark" src="/assets/outsyd-mark-dark.svg" alt="Outsyd" width="155" height="36"/>
      <h1 id="maintenance-title">We’re working on the app</h1>
      <p className="muted">Outsyd is temporarily unavailable. Please check back shortly.</p>
      <a className="plain" href={supportEmailHref}>Contact Support</a>
    </section>
  </main>;
}
