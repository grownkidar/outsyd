'use client';

import Link from 'next/link';
import { useEffect,useState,type FormEvent } from 'react';
import type { CollectibleCampaign } from '@/lib/activity';
import type { PromoterEvent } from '@/lib/promoter';
import { useAccount } from '../account';

export function CollectibleTools({event}:{event:PromoterEvent}) {
  const {api} = useAccount();
  const [campaigns,setCampaigns] = useState<CollectibleCampaign[]>();
  const [selected,setSelected] = useState('');
  const [error,setError] = useState('');
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [revision,reload] = useState(0);
  const existing = campaigns?.find(campaign=>campaign.id===selected);
  const endpoint = '/api/promoters/collectibles?event='+event.id;

  useEffect(()=>{
    const controller = new AbortController();
    api<{campaigns:CollectibleCampaign[]}>(endpoint,{signal:controller.signal}).then(({campaigns})=>{
      if (!controller.signal.aborted) setCampaigns(campaigns);
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load collectibles.');
    });
    return ()=>controller.abort();
  },[api,endpoint,revision]);

  async function run(work:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setError('');setStatus('');
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not complete your request.'); }
    finally { setBusy(false); }
  }

  function save(submit:FormEvent<HTMLFormElement>) {
    submit.preventDefault();
    const form = submit.currentTarget;
    const data = new FormData(form);
    if (existing) data.set('title',existing.title);
    void run(async()=>{
      const {id} = await api<{id:string}>(endpoint,{method:'POST',body:data});
      form.reset();
      setSelected(id);
      reload(value=>value+1);
      setStatus('Collectible saved.');
    });
  }

  function download() {
    void run(async()=>{
      const parts:BlobPart[] = ['\uFEFF'];
      const params = new URLSearchParams({event:event.id,view:'export'});
      for (;;) {
        const page = await api<{csv:string;next:string|null;cutoff:string}>('/api/promoters/collectibles?'+params);
        if (page.csv) {
          if (parts.length>1) parts.push('\r\n');
          parts.push(page.csv);
        }
        if (!page.next) break;
        params.set('after',page.next);
        params.set('cutoff',page.cutoff);
      }
      const url = URL.createObjectURL(new Blob(parts,{type:'text/csv;charset=utf-8'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = event.slug+'-collectible-fulfillment.csv';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus('Collectible CSV downloaded.');
    });
  }

  return <div className="pro-tool stack">
    <h3>Collectibles</h3>
    <p className="muted">Offer a collectible to ticket buyers. You’ll get a notification when someone accepts and shares their delivery details.</p>
    {campaigns && <>
      {campaigns.length>0 && <label className="field">Collectible<select value={selected} disabled={busy} onChange={change=>setSelected(change.target.value)}>
        <option value="">New collectible</option>
        {campaigns.map(campaign=><option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
      </select></label>}
      <form key={existing?.id ?? 'new'} className="stack" onSubmit={save}>
        <label className="field">Name<input name="title" required maxLength={100} defaultValue={existing?.title} readOnly={Boolean(existing)} disabled={busy}/></label>
        <label className="field">Quantity<input name="quantity" required type="number" min={1} max={10000} defaultValue={existing?.quantity} disabled={busy}/></label>
        {existing?.image_url && <img className="promoter-collectible-preview" src={existing.image_url} alt={existing.title} width={144} height={108}/>}
        <label className="field">{existing?.image_url ? 'Replace image' : 'Image'}<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required={!existing?.image_url} disabled={busy}/></label>
        <button className="button primary" type="submit" disabled={busy}>Save collectible</button>
      </form>
      <div className="ticket-actions">
        <Link href="/fulfillment" className="plain">View accepted claims</Link>
        <button className="button secondary" type="button" disabled={busy} onClick={download}>Download collectible CSV</button>
      </div>
    </>}
    {!campaigns && !error && <p className="muted" role="status">Loading collectibles…</p>}
    {error && <p className="danger" role="alert">{error}</p>}
    {!campaigns && error && <button className="plain" type="button" onClick={()=>{setError('');reload(value=>value+1);}}>Try again</button>}
    {status && <p role="status">{status}</p>}
  </div>;
}
