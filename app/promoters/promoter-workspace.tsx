'use client';

import { useEffect,useRef,useState,type FormEvent } from 'react';
import Link from 'next/link';
import { BadgeCheck,CalendarDays,Plus,ScanLine } from 'lucide-react';
import { formatEther,parseEther } from 'viem';
import { eventDate,eventHref,money } from '@/lib/catalog';
import type { PromoterDashboard,PromoterEvent,PromoterEventInput,PromoterProfile } from '@/lib/promoter';
import { freeProPlan,proPlans,type ProAccess } from '@/lib/pro-plans';
import { useAccount } from '../account';
import { PageSkeleton } from '../page-skeleton';
import { PremiumEventTools } from './premium-event-tools';

export type PromoterAction = <T=unknown>(body:object)=>Promise<T>;
type Tier = PromoterEventInput['ticket_types'][number];
const categories = ['Music','Nightlife','Culture','Community','Tech','Fitness','Food','Other'];
const tiers = ['Regular','VIP','VVIP','Table'] as const;
const emptyTier:Tier = {name:'Regular',price_kobo:5000,capacity:50,eth_wei:null,active:true};

export function lagosInput(value?:string|null) {
  return value ? new Date(Date.parse(value)+3600000).toISOString().slice(0,16) : '';
}
export function lagosTime(value:string) {
  return new Date(value+'+01:00').toISOString();
}

function EventEditor({event,premium,free,onSubmit,cancel}:{event:PromoterEvent|null;premium:boolean;free:boolean;onSubmit:(value:PromoterEventInput)=>Promise<void>;cancel:()=>void}) {
  const {api} = useAccount();
  const [category,setCategory] = useState(event?.category ?? categories[0]);
  const [rows,setRows] = useState<Tier[]>(()=>free ? [] : event?.ticket_types.length
    ? event.ticket_types.map(({name,price_kobo,capacity,eth_wei,active})=>({name,price_kobo,capacity,eth_wei,active})) : [emptyTier]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const nextTier = tiers.find(name=>!rows.some(row=>row.name===name) && (name!=='Table' || category==='Nightlife'));
  async function save(form:FormEvent<HTMLFormElement>) {
    form.preventDefault();
    const fields = new FormData(form.currentTarget,form.nativeEvent instanceof SubmitEvent ? form.nativeEvent.submitter : undefined);
    const value = (name:string)=>String(fields.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      const ticketTypes = rows.map(row=>{
        const price = value('eth-'+row.name).trim();
        const wei = price ? parseEther(price) : null;
        if (wei!==null && wei<=0n) throw new Error('Enter a positive ETH price or leave it blank.');
        return {...row,eth_wei:wei?.toString() ?? null};
      });
      const cover = fields.get('cover');
      let imageUrl = event?.image_url ?? '/assets/hero.jpg';
      if (cover instanceof File && cover.size) {
        const image = await api<{url:string}>('/api/promoters?upload=cover',{method:'POST',body:cover});
        imageUrl=image.url;
      }
      await onSubmit({
        ...(event ? {id:event.id} : {}),title:value('title'),description:value('description'),venue:value('venue'),city:value('city'),
        starts_at:lagosTime(value('starts')),ends_at:lagosTime(value('ends')),category,image_url:imageUrl,
        published:value('publish')==='yes',max_tickets_per_user:premium ? Number(value('maximum')) : 1,
        promoter_featured:premium && fields.has('featured'),ticket_types:ticketTypes,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this event.');
    } finally {setBusy(false);}
  }
  return <section className="profile-panel pro-panel"><h2>{event ? 'Edit event' : 'Create an event'}</h2>
    <form onSubmit={save} className="pro-form">
      <label className="field">Event name<input name="title" required minLength={2} maxLength={100} defaultValue={event?.title}/></label>
      <label className="field">Category<select value={category} onChange={e=>setCategory(e.target.value)}>
        {[...new Set([category,...categories])].map(name=><option key={name}>{name}</option>)}
      </select></label>
      <label className="field">Venue<input name="venue" required minLength={2} maxLength={150} defaultValue={event?.venue}/></label>
      <label className="field">City<input name="city" required maxLength={100} defaultValue={event?.city}/></label>
      <label className="field">Starts (WAT)<input name="starts" type="datetime-local" required defaultValue={lagosInput(event?.starts_at)}/></label>
      <label className="field">Ends (WAT)<input name="ends" type="datetime-local" required defaultValue={lagosInput(event?.ends_at)}/></label>
      <label className="field pro-wide">Description<textarea name="description" required minLength={10} maxLength={8000} rows={4} defaultValue={event?.description}/></label>
      <label className="field pro-wide">{event ? 'Replace cover image' : 'Cover image'}<input name="cover" type="file" accept="image/jpeg,image/png,image/webp"/>
        <span className="muted">JPG, PNG or WebP up to 4 MB.</span>
      </label>
      {premium && <>
        <label className="field">Tickets per buyer<input name="maximum" type="number" min={1} max={10} required defaultValue={event?.max_tickets_per_user ?? 1}/></label>
        <label className="choice"><input name="featured" type="checkbox" defaultChecked={event?.promoter_featured}/> Include in featured discovery</label>
      </>}
      {!free && <fieldset className="pro-wide pro-tiers"><legend>Ticket tiers</legend>
        {rows.map((row,index)=><div className="pro-tier" key={row.name}>
          <strong>{row.name}</strong>
          <label className="field">Price (₦)<input min={50} max={2000000} step="0.01" type="number" required value={row.price_kobo/100}
            onChange={e=>setRows(items=>items.map((item,pos)=>pos===index ? {...item,price_kobo:Math.round(Number(e.target.value)*100)} : item))}/></label>
          <label className="field">Capacity<input min={1} max={100000} type="number" required value={row.capacity}
            onChange={e=>setRows(items=>items.map((item,pos)=>pos===index ? {...item,capacity:Number(e.target.value)} : item))}/></label>
          <label className="field">ETH price<input name={'eth-'+row.name} inputMode="decimal" placeholder="Optional"
            pattern="[0-9]+([.][0-9]{1,18})?" defaultValue={row.eth_wei ? formatEther(BigInt(row.eth_wei)) : undefined}/></label>
          <label className="choice"><input type="checkbox" checked={row.active} onChange={e=>setRows(items=>items.map((item,pos)=>pos===index ? {...item,active:e.target.checked} : item))}/> On sale</label>
        </div>)}
        {nextTier && <button type="button" className="button secondary" onClick={()=>setRows(items=>[...items,{...emptyTier,name:nextTier}])}><Plus size={17}/> Add {nextTier}</button>}
      </fieldset>}
      {error && <p className="danger pro-wide" role="alert">{error}</p>}
      <div className="pro-actions pro-wide">
        {!free && <button className="button primary" type="submit" name="publish" value="yes" disabled={busy}>{busy ? 'Saving…' : event?.published ? 'Save event' : 'Publish event'}</button>}
        <button className={'button '+(free ? 'primary' : 'secondary')} type="submit" name="publish" value="no" disabled={busy}>{busy && free ? 'Saving…' : event?.published ? 'Move to draft' : 'Save draft'}</button>
        <button className="plain" type="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  </section>;
}

function PublicProfile({profile,save,premium,verify}:{profile:PromoterProfile|null;save:(value:object)=>Promise<void>;premium:boolean;verify:()=>Promise<void>}) {
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function run(work:()=>Promise<void>,message:string) {
    setStatus('');setError('');setBusy(true);
    try {await work();setStatus(message);}
    catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not save changes.');}
    finally {setBusy(false);}
  }
  function submit(form:FormEvent<HTMLFormElement>) {
    form.preventDefault();
    const data = new FormData(form.currentTarget);
    void run(()=>save(Object.fromEntries(data)),'Promoter profile saved.');
  }
  return <section className="profile-panel pro-panel">
    <div className="pro-heading"><h2>Public promoter profile</h2>{profile && <Link className="plain" href={'/p/'+profile.slug}>View profile</Link>}</div>
    <form className="pro-form" onSubmit={submit}>
      <label className="field">Promoter name<input name="name" required minLength={2} maxLength={100} defaultValue={profile?.name}/></label>
      <label className="field">City<input name="city" required maxLength={100} defaultValue={profile?.city}/></label>
      <label className="field pro-wide">Bio<textarea name="bio" maxLength={500} rows={3} defaultValue={profile?.bio}/></label>
      <div className="pro-actions pro-wide">
        <button className="button primary" disabled={busy}>Save profile</button>
        {premium && profile && (profile.verified_at ? <span><BadgeCheck size={18}/> Verified promoter</span>
          : profile.verification_requested_at ? <span className="muted">Verification in review</span>
          : <button type="button" className="button secondary" disabled={busy} onClick={()=>void run(verify,'Verification requested.')}>Request verification</button>)}
      </div>
    </form>
    {error && <p className="danger" role="alert">{error}</p>}
    {status && <p className="muted" role="status">{status}</p>}
  </section>;
}

export function PromoterWorkspace({access,test,onManage,onUpgrade,managing}:{access:NonNullable<ProAccess>;test:boolean;onManage:()=>void;onUpgrade:()=>void;managing:boolean}) {
  const {api,accountId} = useAccount();
  const [tab,setTab] = useState<'events'|'profile'|'analytics'>('events');
  const [editing,setEditing] = useState<PromoterEvent|null|undefined>();
  const [data,setData] = useState<PromoterDashboard>();
  const [error,setError] = useState('');
  const [page,setPage] = useState(0);
  const [revision,setRevision] = useState(0);
  const [selectedTools,setSelectedTools] = useState<string>();
  const editor = useRef<HTMLDivElement>(null);
  const premium = access.plan==='premium';
  const free = access.plan==='free';
  const plan = free ? freeProPlan : proPlans.find(plan=>plan.id===access.plan);
  const action:PromoterAction = body=>api('/api/promoters',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  useEffect(()=>{
    const controller = new AbortController();
    api<PromoterDashboard>('/api/promoters?page='+page,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) {setData(result);setError('');}
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load your workspace.');
    });
    return ()=>controller.abort();
  },[accountId,api,page,revision]);
  useEffect(()=>{if (editing!==undefined) editor.current?.scrollIntoView({block:'nearest'});},[editing]);
  const reload = ()=>setRevision(value=>value+1);
  const totals = data?.metrics.reduce((sum,row)=>({revenue:sum.revenue+Number(row.revenue),sold:sum.sold+Number(row.sold),checkedIn:sum.checkedIn+Number(row.checked_in)}),{revenue:0,sold:0,checkedIn:0});
  const toolsEvent = premium ? data?.events.find(item=>item.id===selectedTools) : undefined;
  return <div className="promoter-workspace">
    <header className="pro-workspace-header">
      <div><p className="pro-plan-status">{plan?.name} <span className="pro-active">Active</span>{test ? ' · Test workspace' : ''}</p><h2>Promoter workspace</h2>
      {access.plan!=='free' && <p className="muted">{access.cycle==='monthly' ? 'Monthly' : 'Annual'} plan · Access through {new Intl.DateTimeFormat('en-NG',{dateStyle:'long',timeZone:'Africa/Lagos'}).format(new Date(access.paidUntil))}</p>}</div>
      <button type="button" className="button secondary" onClick={free ? onUpgrade : onManage} disabled={managing}>{free ? 'View paid plans' : managing ? 'Opening Paystack…' : 'Manage subscription'}</button>
    </header>
    {!free && <nav className="pro-tabs" aria-label="Promoter workspace">
      <button type="button" aria-pressed={tab==='events'} onClick={()=>setTab('events')}>Events</button>
      <button type="button" aria-pressed={tab==='profile'} onClick={()=>setTab('profile')}>Promoter profile</button>
      {premium && <button type="button" aria-pressed={tab==='analytics'} onClick={()=>setTab('analytics')}>Analytics</button>}
      <Link href={'/contact-support?topic='+access.plan+(premium ? '-priority' : '-promoter')}>{premium ? 'Priority support' : 'Support'}</Link>
    </nav>}
    {error && <div className="pro-billing-message" role="alert"><p>{error}</p><button className="plain" onClick={reload}>Retry</button></div>}
    {!data && !error && <PageSkeleton variant="promoters"/>}
    {!free && data && tab==='profile' && <PublicProfile profile={data.profile} premium={premium} save={async value=>{await action({action:'profile',value});reload();}}
      verify={async()=>{await action({action:'verification'});reload();}}/>}
    {!free && data && totals && tab!=='profile' && <div className="pro-overview">
      <div><span>Tickets sold</span><strong>{totals.sold.toLocaleString()}</strong></div>
      <div><span>NGN sales</span><strong>{money(totals.revenue)}</strong></div>
      <div><span>Checked in</span><strong>{totals.checkedIn.toLocaleString()}</strong></div>
    </div>}
    {data && tab==='events' && <>
      <div ref={editor}>{editing!==undefined && <EventEditor key={editing?.id ?? 'new'} event={editing} premium={premium} free={free} cancel={()=>setEditing(undefined)}
        onSubmit={async value=>{await action({action:'event',value});setEditing(undefined);reload();}}/>}</div>
      <section className="profile-panel pro-panel">
        <div className="pro-heading"><h2>Your events</h2>
          {free || data.profile ? <button className="button primary" onClick={()=>setEditing(null)}><Plus size={18}/> Create event</button>
            : <button className="button primary" onClick={()=>setTab('profile')}>Set up promoter profile</button>}
        </div>
        {free && <p className="muted">Create drafts here. A paid plan unlocks publishing and ticket sales.</p>}
        {!free && !premium && <p className="muted">Basic includes up to five upcoming published events and one ticket per buyer per event.</p>}
        {data.events.length===0 && <div className="pro-empty"><CalendarDays size={24}/><p>{free || data.profile ? 'No events yet.' : 'Add your public promoter details before creating an event.'}</p></div>}
        <div className="pro-event-list">{data.events.map(item=>{
          const metric = data.metrics.find(row=>row.event_id===item.id);
          return <article className="pro-event-row" key={item.id}>
            <img src={item.image_url} alt="" width={80} height={64}/>
            <div><h3>{item.title} {item.promoter_verified_at && premium && <BadgeCheck size={17} aria-label="Verified event"/>}</h3>
              <p className="muted">{eventDate(item.starts_at)} · {item.city} · {item.published ? 'Published' : 'Draft'}</p>
              {!free && <p className="muted">{metric?.sold ?? 0} sold · {metric?.checked_in ?? 0} checked in</p>}</div>
            <div className="pro-actions">
              {(!free || !item.published) && <button className="plain" onClick={()=>setEditing(item)}>Edit</button>}
              {item.published && <Link className="plain" href={eventHref(item.slug)}>Event link</Link>}
              {!free && <Link className="plain" href={'/promoters/check-in?event='+item.id}><ScanLine size={17}/> Check in</Link>}
              {premium && <button className="plain" aria-expanded={selectedTools===item.id} onClick={()=>setSelectedTools(selectedTools===item.id ? undefined : item.id)}>Event tools</button>}
            </div>
          </article>;
        })}</div>
        {data.total>20 && <div className="pro-actions">
          <button className="button secondary" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous</button>
          <span>Page {page+1} of {Math.ceil(data.total/20)}</span>
          <button className="button secondary" disabled={(page+1)*20>=data.total} onClick={()=>setPage(value=>value+1)}>Next</button>
        </div>}
      </section>
      {toolsEvent && <PremiumEventTools key={toolsEvent.id} event={toolsEvent} action={action} onChange={reload}/>}
    </>}
    {data && premium && tab==='analytics' && <section className="profile-panel pro-panel">
      <h2>Ticket sales by event</h2>
      {!data.events.length && <p className="muted">Create an event to see ticket sales and attendance.</p>}
      {data.events.map(item=><div className="pro-analytics" key={item.id}>
        <h3>{item.title}</h3>
        <div className="pro-table"><table>
          <thead><tr><th>Tier</th><th>Capacity</th><th>Sold</th><th>Distributed</th><th>NGN sales</th></tr></thead>
          <tbody>{data.metrics.find(row=>row.event_id===item.id)?.tiers.map(tier=><tr key={tier.name}>
            <th scope="row">{tier.name}</th><td>{tier.capacity}</td><td>{tier.sold}</td><td>{tier.distributed}</td><td>{money(Number(tier.revenue))}</td>
          </tr>)}</tbody>
        </table></div>
      </div>)}
      {data.total>20 && <div className="pro-actions">
        <button className="button secondary" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(data.total/20)}</span>
        <button className="button secondary" disabled={(page+1)*20>=data.total} onClick={()=>setPage(value=>value+1)}>Next</button>
      </div>}
    </section>}
  </div>;
}
