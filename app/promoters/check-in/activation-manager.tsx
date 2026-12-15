'use client';

import Link from 'next/link';
import { ArrowLeft,Copy,ScanLine } from 'lucide-react';
import { useEffect,useState } from 'react';
import { eventDate } from '@/lib/catalog';
import { scannerPath,type EventActivationReport } from '@/lib/ticket-view';
import { useAccount } from '../../account';
import { DesktopRail } from '../../desktop-rail';
import { useHandheldScreen } from '../../mobile-screen';
import { PageAccess } from '../../page-access';

export function ActivationManager({event}:{event?:string}) {
  const handheld = useHandheldScreen();
  const {accountId} = useAccount();
  return <div className={handheld===false ? 'desktop-shell wrap' : 'wrap'} data-workspace-root="true">
    {handheld===false && <DesktopRail current="promoters"/>}
    <main className="workspace-main profile-page activation-manager">
      {handheld===false && <Link href="/promoters" className="plain activation-back"><ArrowLeft size={18} aria-hidden="true"/> Promoter workspace</Link>}
      <h1>Activate tickets</h1>
      {handheld===undefined && <p className="muted" role="status">Opening ticket activation…</p>}
      {handheld && <section className="profile-panel stack"><h2>Open the event’s scanner link</h2>
        <p>Get the mobile scanner link from this event in your desktop promoter workspace.</p></section>}
      {handheld===false && (event ? <PageAccess page="promoters" returnPath={'/promoters/check-in?event='+event}>
        <ActivationReport key={event+accountId} event={event}/>
      </PageAccess> : <p className="notice">Choose an event in your promoter workspace.</p>)}
    </main>
  </div>;
}

function ActivationReport({event}:{event:string}) {
  const {api} = useAccount();
  const [report,setReport] = useState<EventActivationReport>();
  const [page,setPage] = useState(0);
  const [loadedPage,setLoadedPage] = useState<number>();
  const [reload,setReload] = useState(0);
  const [error,setError] = useState('');
  const [link,setLink] = useState('');
  const [generating,setGenerating] = useState(false);
  const [linkError,setLinkError] = useState('');

  useEffect(()=>{
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const data = await api<EventActivationReport>(`/api/promoters?view=activations&event=${event}&page=${page}`,{signal:controller.signal});
        if (!controller.signal.aborted) {setReport(data);setLoadedPage(page);setError('');}
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load ticket activations.');
      } finally {loading = false;}
    }
    void load();
    const timer = window.setInterval(load,12000);
    document.addEventListener('visibilitychange',load);
    return ()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',load);};
  },[api,event,page,reload]);

  async function generateLink() {
    setGenerating(true);
    setLinkError('');
    try {
      const data = await api<{link:string}>('/api/promoters',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'activation-link',event}),
      });
      setLink(data.link);
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'Could not generate the mobile scanner link.');
    } finally {setGenerating(false);}
  }

  const scannerLink = link || report?.link;
  const loadingPage = page!==loadedPage;
  return <>
    {report && <section className="profile-panel pro-panel">
      <div className="pro-heading"><h2>{report.title}</h2></div>
      <p className="muted">Open the scanner on a phone. Sign in as the event promoter or as a member of its Premium check-in team.</p>
      {scannerLink ? <ScannerLink link={scannerLink}/> : <div>
        <button className="button primary" type="button" disabled={generating} onClick={generateLink}>
          <ScanLine size={18} aria-hidden="true"/> {generating ? 'Generating link…' : 'Generate mobile scanner link'}
        </button>
        {linkError && <p className="danger" role="alert">{linkError}</p>}
      </div>}
    </section>}
    <section className="profile-panel pro-panel">
      <div className="pro-heading"><h2>Activation history</h2>
        {report && <strong className="ticket-owned">{report.total.toLocaleString()} activated</strong>}
      </div>
      {error && <div className="stack"><p className="danger" role="alert">{error}</p>
        <button className="button secondary" type="button" onClick={()=>setReload(value=>value+1)}>Refresh history</button>
      </div>}
      {loadingPage && !error && <p className="muted" role="status">Loading activation history…</p>}
      {report?.total===0 && <p className="muted">No tickets have been activated for this event yet.</p>}
      {report && report.total>0 && !loadingPage && <div className="pro-table" tabIndex={0} role="region" aria-label="Ticket activation records">
        <table>
          <thead><tr><th scope="col">Ticket reference</th><th scope="col">Tier</th><th scope="col">Attendee</th>
            <th scope="col">Activated by</th><th scope="col">Time (WAT)</th></tr></thead>
          <tbody>{report.records.map(record=><tr key={record.ticketId}>
            <td className="activation-reference">outsyd-{record.ticketId}</td><td>{record.tier}</td>
            <td>{record.attendee ? '@'+record.attendee : '—'}</td><td>{record.activatedBy ? '@'+record.activatedBy : '—'}</td>
            <td><time dateTime={record.activatedAt}>{eventDate(record.activatedAt,true)}</time></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {report && report.total>report.pageSize && <div className="pro-actions">
        <button className="button secondary" disabled={loadingPage || page===0} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(report.total/report.pageSize)}</span>
        <button className="button secondary" disabled={loadingPage || (page+1)*report.pageSize>=report.total}
          onClick={()=>setPage(page+1)}>Next</button>
      </div>}
    </section>
  </>;
}

function ScannerLink({link}:{link:string}) {
  const url = new URL(scannerPath+link,window.location.origin).href;
  const [qr,setQr] = useState('');
  const [copyStatus,setCopyStatus] = useState('');
  useEffect(()=>{
    let closed = false;
    import('qrcode').then(qrcode=>qrcode.toDataURL(url,{width:160,margin:3,errorCorrectionLevel:'M'})).then(image=>{
      if (!closed) setQr(image);
    }).catch(()=>{});
    return ()=>{closed=true;};
  },[url]);

  async function copy() {
    try {await navigator.clipboard.writeText(url);setCopyStatus('Scanner link copied.');}
    catch {setCopyStatus('Select and copy the scanner link.');}
  }

  return <div className="activation-link">
    {qr && <img src={qr} width="160" height="160" alt="Scan with your phone to open the event’s scanner"/>}
    <div className="stack">
      <label className="field">Mobile scanner link<input type="url" readOnly value={url} onFocus={event=>event.currentTarget.select()}/></label>
      <button type="button" className="button secondary" onClick={copy}><Copy size={17} aria-hidden="true"/> Copy link</button>
      <span className="muted" role="status">{copyStatus}</span>
      {window.location.protocol!=='https:' && <p className="muted">Open this event from your hosted HTTPS site to create a link that works with the phone camera.</p>}
    </div>
  </div>;
}
