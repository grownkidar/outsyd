'use client';

import Link from 'next/link';
import { useEffect,useState } from 'react';
import { scannerPath } from '@/lib/ticket-view';
import { useAccount } from '../../account';
import { useHandheldScreen } from '../../mobile-screen';
import { withReturnPath } from '../../return-path';
import { CheckIn } from './check-in';

export function MobileScanner({link,beta}:{link:string;beta:boolean}) {
  const handheld = useHandheldScreen();
  const {ready,signedIn,accountId} = useAccount();
  return <main className="wrap workspace-main scanner-page">
    <div className="scanner-heading">
      <div className="workspace-wordmark">
        <img src="/assets/outsyd-mark.svg" alt="Outsyd" className="rail-mark-light" width="130" height="32"/>
        <img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" className="rail-mark-dark" width="130" height="32"/>
        {beta && <span className="workspace-beta-label desktop-beta-label">Beta</span>}
      </div>
      <h1>Ticket scanner</h1>
    </div>
    {handheld===false && <section className="profile-panel stack">
      <h2>Open this link on your phone</h2>
      <p>Use your phone’s camera to scan and activate tickets at the door.</p>
      <Link className="plain" href="/promoters">Promoter workspace</Link>
    </section>}
    {(handheld===undefined || handheld && !ready) && <p className="muted" role="status">Opening scanner…</p>}
    {handheld && ready && (signedIn ? <ScannerEvent key={accountId} link={link}/> : <section className="profile-panel stack">
      <p>Sign in with the Outsyd account that has check-in access for this event.</p>
      <Link className="button primary" href={withReturnPath('/sign-in',scannerPath+link)}>Sign in</Link>
    </section>)}
  </main>;
}

function ScannerEvent({link}:{link:string}) {
  const {api} = useAccount();
  const [title,setTitle] = useState('');
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    api<{title:string}>('/api/promoters?view=scanner&link='+link,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) setTitle(result.title);
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not open the scanner.');
    });
    return ()=>controller.abort();
  },[api,link,retry]);
  if (error) return <section className="profile-panel stack">
    <p className="danger" role="alert">{error}</p>
    <button className="button secondary" type="button" onClick={()=>{setError('');setRetry(value=>value+1);}}>Try again</button>
  </section>;
  if (!title) return <p className="muted" role="status">Checking scanner access…</p>;
  return <><p className="scanner-event-title">{title}</p><CheckIn link={link}/></>;
}
