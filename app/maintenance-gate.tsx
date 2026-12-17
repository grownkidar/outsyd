'use client';

import { usePathname } from 'next/navigation';
import { useEffect,useState,type ReactNode } from 'react';
import { supportEmailHref } from '@/lib/help';

const recoveryPaths = new Set(['/admin/maintenance','/sign-in','/onboarding']);

export function MaintenanceGate({children}:{children:ReactNode}) {
  const pathname = usePathname();
  const [maintenance,setMaintenance] = useState<{beta:boolean}|null>(null);

  useEffect(()=>{
    const controller = new AbortController();
    let inFlight = false;
    async function check() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const response = await fetch('/api/maintenance',{cache:'no-store',signal:controller.signal});
        if (!response.ok) return;
        const status = await response.json() as {active?:unknown;beta?:unknown};
        if (!controller.signal.aborted && typeof status.active==='boolean') {
          setMaintenance(status.active ? {beta:status.beta===true} : null);
        }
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

  if (!maintenance || recoveryPaths.has(pathname)) return children;
  return <main className="maintenance-page wrap" aria-labelledby="maintenance-title">
    <section className="profile-panel stack maintenance-panel">
      <div className="workspace-wordmark">
        <img className="maintenance-logo" src="/pwa/icon-192.png" alt="Outsyd" width="64" height="64"/>
        {maintenance.beta && <span className="workspace-beta-label desktop-beta-label">Beta</span>}
      </div>
      <h1 id="maintenance-title">We’re working on the app</h1>
      <p className="muted">Outsyd is temporarily unavailable. Please check back shortly.</p>
      <a className="plain" href={supportEmailHref}>Contact Support</a>
    </section>
  </main>;
}
