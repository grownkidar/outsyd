'use client';

import { useEffect,useState,type FormEvent } from 'react';
import { organizerDecisions,promoterCategoryLabel,type Organizer,type OrganizerDecision,type OrganizerStatus,type ProBadgeState } from '@/lib/organizer';
import { useAccount } from '../../account';
import { ProBadge } from '../../pro-badge';
import { PageSkeleton } from '../../page-skeleton';

type Application = {
  privy_did:string;organizer_status:OrganizerStatus;organizer_details:Organizer;
  submitted_at:string;review_note:string|null;plan:string|null;badge:ProBadgeState|null;
  deadline:string|null;identity_status:string|null;
};
type Dashboard = {
  applications:Application[];domain:string;mode:string;metrics:Record<string,number>;
  rollout:{phase:string;grace_days:number;retry_limit:number;reminder_days:number[]};
};

const labels:Record<OrganizerDecision,string> = {
  approved:'Approve',additional_information_required:'Request information',rejected:'Reject',suspended:'Suspend',revoked:'Revoke',
};
const pretty = (value:string)=>value==='approved' ? 'registered' : value.replaceAll('_',' ');

function ApplicationReview({item,save,busy,live}:{item:Application;save:(body:object)=>void;busy:boolean;live:boolean}) {
  const allowed:OrganizerDecision[] = item.organizer_status==='pending_review'
    ? ['approved','additional_information_required','rejected','suspended']
    : item.organizer_status==='approved' ? ['suspended','revoked']
    : item.organizer_status==='suspended' ? ['approved','revoked'] : [];
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({action:'review',did:item.privy_did,decision:fields.get('decision'),note:fields.get('note')});
  }
  const details = item.organizer_details;
  return <article className="profile-panel pro-panel stack">
    <div className="pro-heading"><h2>{details.name}</h2><span className="muted">{pretty(item.organizer_status)}</span></div>
    <p>{promoterCategoryLabel(details.category)} · {item.plan ?? 'No active plan'}</p>
    <p>{details.description}</p>
    {details.contact && <p>Promoter email {details.contact}</p>}
    <div className="pro-actions">
      {([['Website',details.website],['Social profile',details.social],['Authorization evidence',details.evidence]] as const)
        .filter(([,url])=>url).map(([label,url])=><a key={label} className="plain" href={url} rel="noopener noreferrer" target="_blank">{label}</a>)}
    </div>
    <ProBadge state={item.badge}/>
    {item.identity_status && <p className="muted">Identity status {pretty(item.identity_status)}</p>}
    {item.deadline && <p className="muted">Deadline {new Date(item.deadline).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})}</p>}
    {item.review_note && <p className="muted">{item.review_note}</p>}
    {allowed.length>0 && <form onSubmit={submit} className="pro-form">
      <label className="field">Decision<select name="decision">{allowed.map(value=><option key={value} value={value}>{labels[value]}</option>)}</select></label>
      <label className="field">Note to the promoter<input name="note" maxLength={1000}/></label>
      <label className="choice"><input type="checkbox" required/> Confirm this review decision</label>
      <button className="button secondary" disabled={busy}>Save decision</button>
    </form>}
    {live && (item.deadline || item.badge?.startsWith('verified_')) && <form className="pro-form" onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget,event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : undefined);
      save({action:fields.get('action'),did:item.privy_did,days:Number(fields.get('days')),note:fields.get('identity-note')});
    }}>
      {item.deadline && <label className="field">Extension days<input name="days" type="number" min={1} max={90} defaultValue={7}/></label>}
      <label className="field">Reason<input name="identity-note" required minLength={5} maxLength={1000}/></label>
      <label className="choice"><input type="checkbox" required/> Confirm this identity decision</label>
      <div className="pro-actions">
        {item.deadline && <button name="action" value="extend" className="button secondary" disabled={busy}>Extend deadline</button>}
        {item.badge?.startsWith('verified_') && <button name="action" value="revoke_identity" className="button secondary" disabled={busy}>Revoke identity checkmark</button>}
      </div>
    </form>}
  </article>;
}

export function OrganizerReview() {
  const {accountId} = useAccount();
  return <AccountOrganizerReview key={accountId}/>;
}

function AccountOrganizerReview() {
  const {api} = useAccount();
  const [result,setResult] = useState<Dashboard>();
  const [filters,setFilters] = useState('');
  const [filterPage,setPage] = useState(0);
  const [version,reload] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    const controller = new AbortController();
    api<Dashboard>('/api/promoter-admin?'+filters+'&page='+filterPage,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) {setResult(result);setError('');}
    }).catch(cause=>{if (!controller.signal.aborted) setError(cause.message);});
    return ()=>controller.abort();
  },[api,filters,filterPage,version]);
  async function save(body:object) {
    setBusy(true);setError('');
    try {
      await api('/api/promoter-admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      reload(value=>value+1);
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not save the change.');}
    finally {setBusy(false);}
  }
  if (!result) return error ? <p className="notice" role="alert">{error}</p> : <PageSkeleton variant="promoters"/>;
  return <div className="promoter-workspace">
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="pro-overview">{Object.entries(result.metrics).map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <section className="profile-panel pro-panel stack">
      <h2>Verification settings</h2>
      <p>Provider mode {pretty(result.mode)} · {pretty(result.rollout.phase)} · {result.domain}</p>
      {result.domain==='live' && <form className="pro-form" onSubmit={event=>{
        event.preventDefault();
        const fields=new FormData(event.currentTarget);
        void save({action:'rollout',decision:fields.get('decision'),confirmed:true});
      }}>
        <label className="field">Rollout action<select name="decision" required defaultValue="">
          <option value="" disabled>Choose an action</option>
          {result.rollout.phase==='early_access' && result.mode==='live' && <option value="launch">Start grace period</option>}
          {result.rollout.phase==='grace' && result.mode==='live' && <option value="enforce">Enforce verification</option>}
          {['grace','enforcement'].includes(result.rollout.phase) && <option value="pause">Pause enforcement</option>}
          {result.rollout.phase==='paused' && result.mode==='live' && <option value="resume">Resume enforcement</option>}
        </select></label>
        <label className="choice"><input type="checkbox" required/> Confirm rollout change</label>
        <button className="button secondary" disabled={busy || (result.rollout.phase==='early_access' && result.mode!=='live')}>Apply rollout change</button>
      </form>}
      <form className="pro-form" onSubmit={event=>{
        event.preventDefault();
        const fields=new FormData(event.currentTarget);
        void save({action:'settings',graceDays:Number(fields.get('grace')),retryLimit:Number(fields.get('retry')),
          reminderDays:String(fields.get('reminders')).split(',').map(value=>value.trim()).filter(Boolean).map(Number)});
      }}>
        <label className="field">Grace period (days)<input type="number" name="grace" required min={1} max={180} defaultValue={result.rollout.grace_days}/></label>
        <label className="field">Attempt limit<input type="number" name="retry" required min={1} max={15} defaultValue={result.rollout.retry_limit}/></label>
        <label className="field">Reminder days after notice<input name="reminders" defaultValue={result.rollout.reminder_days.join(', ')} /></label>
        <button className="button secondary" disabled={busy}>Save settings</button>
      </form>
    </section>
    <form className="profile-panel pro-panel pro-form" onSubmit={event=>{
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setFilters(new URLSearchParams(Object.entries(Object.fromEntries(data)).map(([key,value])=>[key,String(value)])).toString());
      setPage(0);
    }}>
      <label className="field">Promoter search<input name="q" type="search" maxLength={100}/></label>
      <label className="field">Review status<select name="status"><option value="">All</option>
        {['pending_review',...organizerDecisions].map(value=><option key={value} value={value}>{pretty(value)}</option>)}
      </select></label>
      <label className="field">Plan<select name="plan"><option value="">All</option>
        {['free','basic','premium'].map(value=><option key={value}>{value}</option>)}
      </select></label>
      <label className="field">Identity status<select name="identity"><option value="">All</option>
        {['pending','verified','unsuccessful','technical_error','manual_review','revoked'].map(value=><option key={value} value={value}>{pretty(value)}</option>)}
      </select></label>
      <label className="field">Checkmark<select name="badge"><option value="">All</option>
        {['none','early_access_basic','early_access_premium','verified_basic','verified_premium'].map(value=><option key={value} value={value}>{pretty(value)}</option>)}
      </select></label>
      <label className="field">Deadline<select name="deadline"><option value="">All</option><option value="upcoming">Upcoming</option><option value="expired">Expired</option></select></label>
      <button className="button secondary">Search</button>
    </form>
    {result.applications.map(item=><ApplicationReview key={item.privy_did+item.organizer_status} item={item} save={save} busy={busy} live={result.domain==='live'}/>)}
    {!result.applications.length && <p className="muted">No applications match these filters.</p>}
    <div className="pro-actions">
      {filterPage>0 && <button className="plain" onClick={()=>setPage(value=>value-1)}>Previous</button>}
      {result.applications.length===25 && <button className="plain" onClick={()=>setPage(value=>value+1)}>Next</button>}
    </div>
  </div>;
}
