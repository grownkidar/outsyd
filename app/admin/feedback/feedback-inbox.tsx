'use client';

import { useEffect,useState } from 'react';
import { feedbackLabels,type BetaFeedbackItem,type BetaFeedbackPage } from '@/lib/beta-feedback';
import { useAccount } from '../../account';
import { Sheet } from '../../sheet';

const timestamp = new Intl.DateTimeFormat('en-NG',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Lagos'});

export function FeedbackInbox() {
  const {accountId,api} = useAccount();
  const [cursor,setCursor] = useState<number|null>(null);
  const [attempt,retry] = useState(0);
  const [active,setActive] = useState<BetaFeedbackItem|null>(null);
  const [inbox,setInbox] = useState<{owner:string;page:BetaFeedbackPage}|null>(null);
  const [loading,setLoading] = useState(true);
  const [failure,setFailure] = useState<{owner:string;message:string}|null>(null);

  useEffect(()=>{
    if (!accountId) return;
    const controller = new AbortController();
    const url = '/api/beta-feedback'+(cursor===null ? '' : `?before=${cursor}`);
    setFailure(null);
    setLoading(true);
    api<BetaFeedbackPage>(url,{signal:controller.signal}).then(page=>{
      if (controller.signal.aborted) return;
      setInbox(previous=>({owner:accountId,page:{...page,
        items:cursor!==null && previous?.owner===accountId ? [...previous.page.items,...page.items] : page.items,
      }}));
    }).catch(cause=>{
      if (!controller.signal.aborted) setFailure({owner:accountId,message:cause instanceof Error ? cause.message : 'Could not open the feedback inbox.'});
    }).finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[accountId,api,cursor,attempt]);

  const page = inbox?.owner===accountId ? inbox?.page : undefined;
  const error = failure?.owner===accountId ? failure?.message : undefined;
  return <section className="profile-panel stack feedback-inbox" aria-labelledby="beta-submissions" aria-busy={loading}>
    <h2 id="beta-submissions">Submissions</h2>
    {loading && !page && <p role="status" className="muted">Loading feedback…</p>}
    {error && <div className="stack"><p role="alert" className="danger">{error}</p>
      <button type="button" className="button secondary" onClick={()=>retry(value=>value+1)}>Retry</button></div>}
    {page?.items.length===0 && <p className="muted">No feedback yet.</p>}
    {page?.items.map(item=><button type="button" className="feedback-inbox-item" key={item.id} aria-haspopup="dialog" onClick={()=>setActive(item)}>
      <span className="feedback-inbox-meta"><strong>@{item.username}</strong><time dateTime={item.created_at}>{timestamp.format(new Date(item.created_at))}</time></span>
      <strong>{feedbackLabels[item.kind]}</strong>
      <span className="feedback-inbox-summary muted">{item.message}</span>
    </button>)}
    {typeof page?.next==='number' && !error && <button type="button" className="button secondary" disabled={loading}
      onClick={()=>setCursor(page.next)}>{loading?'Loading…':'Load older feedback'}</button>}
    {active && page?.items.some(item=>item.id===active.id) && <Sheet label={feedbackLabels[active.kind]} close={()=>setActive(null)}>
      <p><strong>@{active.username}</strong> · <time dateTime={active.created_at}>{timestamp.format(new Date(active.created_at))}</time></p>
      <p className="feedback-message">{active.message}</p>
    </Sheet>}
  </section>;
}
