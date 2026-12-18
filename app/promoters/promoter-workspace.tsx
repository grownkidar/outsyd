'use client';

import { useEffect,useLayoutEffect,useRef,useState,type FormEvent } from 'react';
import Link from 'next/link';
import { Camera,ChevronDown,Plus } from 'lucide-react';
import { formatEther,parseEther } from 'viem';
import { eventDate,eventHref,money,promoterProfileHref } from '@/lib/catalog';
import { supportEmailHref } from '@/lib/help';
import { isStandardTicketTier,maxPromoterTicketTiers,maxTicketTierNameLength,standardTicketTiers,
  type PromoterDashboard,type PromoterEvent,type PromoterEventInput,type PromoterProfile } from '@/lib/promoter';
import type { Organizer } from '@/lib/organizer';
import { freeProPlan,freeTicketLimitKobo,proPlans,type ProAccess } from '@/lib/pro-plans';
import { useAccount } from '../account';
import { Avatar } from '../avatar';
import { OutsydBrandIcon } from '../outsyd-brand-icon';
import { PageSkeleton } from '../page-skeleton';
import { QuantityStepper } from '../quantity-stepper';
import { PremiumEventTools } from './premium-event-tools';
import { OrganizerFields } from './organizer-form';
import { PromoterEarnings } from './promoter-earnings';

export type PromoterAction = <T=unknown>(body:object)=>Promise<T>;
type Tier = PromoterEventInput['ticket_types'][number];
type EditorTier = Tier & {key:string;custom:boolean;saved:boolean};
const categories = ['Music','Nightlife','Culture','Community','Tech','Fitness','Food','Other'];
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
  const [rows,setRows] = useState<EditorTier[]>(()=>event?.ticket_types.length
    ? event.ticket_types.map(({id,...tier})=>({...tier,key:id,custom:!isStandardTicketTier(tier.name),saved:true}))
    : [{...emptyTier,key:'preset-Regular',custom:false,saved:false}]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [customerLimit,setCustomerLimit] = useState(event?.max_tickets_per_user ?? 1);
  const [transactionLimit,setTransactionLimit] = useState(Math.min(event?.max_tickets_per_transaction ?? 10,event?.max_tickets_per_user ?? 1));
  const nextCustomTier = useRef(0);
  const canAddRegular = premium && !rows.some(row=>row.name==='Regular');
  const nextTier = standardTicketTiers.find(name=>!rows.some(row=>!row.custom && row.name===name) &&
    (!canAddRegular || name!=='Regular') && (name!=='Table' || category==='Nightlife'));
  const hasRoom = rows.length<maxPromoterTicketTiers;

  function updateTier(key:string,fields:Partial<Tier>) {
    setRows(items=>items.map(item=>item.key===key ? {...item,...fields} : item));
  }

  function addCustomTier() {
    const key = 'custom-'+nextCustomTier.current++;
    setRows(items=>[...items,{...emptyTier,key,name:'',custom:true,saved:false}]);
  }

  function addPresetTier(name: typeof standardTicketTiers[number]) {
    setRows(items=>[...items,{...emptyTier,name,key:'preset-'+name,custom:false,saved:false}]);
  }

  async function save(form:FormEvent<HTMLFormElement>) {
    form.preventDefault();
    const fields = new FormData(form.currentTarget,form.nativeEvent instanceof SubmitEvent ? form.nativeEvent.submitter : undefined);
    const value = (name:string)=>String(fields.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      const ticketTypes = rows.map(row=>{
        const name = row.name.trim();
        if (row.custom && !row.saved && standardTicketTiers.some(tier=>tier.toLowerCase()===name.toLowerCase())) {
          throw new Error('Use the preset button to add '+name+'. Choose a different name for your custom tier.');
        }
        const {price_kobo,capacity,active} = row;
        if (price_kobo>0 && price_kobo<5000) throw new Error('Enter ₦0 for a free ticket or at least ₦50 for a paid ticket.');
        if (row.custom && !premium) return {name,price_kobo,capacity,active:!free && active,eth_wei:row.eth_wei};
        const price = free || price_kobo===0 ? '' : value('eth-'+row.key).trim();
        const wei = price ? parseEther(price) : null;
        if (wei!==null && wei<=0n) throw new Error('Enter a positive ETH price or leave it blank.');
        const cutoff = value('cutoff-'+row.key);
        const later = value('late-price-'+row.key);
        return {name,price_kobo,capacity,active,eth_wei:wei?.toString() ?? null,...(!free && {
          sales_cutoff_at:cutoff ? lagosTime(cutoff) : null,
          late_price_kobo:later ? Math.round(Number(later)*100) : null,
        })};
      });
      if (ticketTypes.some(tier=>!tier.name)) throw new Error('Enter a name for each custom ticket tier.');
      if (new Set(ticketTypes.map(tier=>tier.name.toLowerCase())).size!==ticketTypes.length) {
        throw new Error('Use a different name for each ticket tier.');
      }
      const cover = fields.get('cover');
      let imageUrl = event?.image_url ?? '/assets/hero.jpg';
      if (cover instanceof File && cover.size) {
        const image = await api<{url:string}>('/api/promoters?upload=cover',{method:'POST',body:cover});
        imageUrl=image.url;
      }
      await onSubmit({
        ...(event ? {id:event.id} : {}),title:value('title'),description:value('description'),venue:value('venue'),city:value('city'),
        starts_at:lagosTime(value('starts')),ends_at:lagosTime(value('ends')),category,image_url:imageUrl,
        ...(!free ? {ratings_enabled:fields.has('ratings_enabled')} : {}),
        published:value('publish')==='yes',max_tickets_per_user:free ? 1 : customerLimit,
        ...(premium ? {max_tickets_per_transaction:transactionLimit,ticket_transfers_allowed:fields.has('ticket_transfers_allowed'),
          countdown_enabled:fields.has('countdown_enabled')} : {}),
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
      <label className="field">Venue<input name="venue" required minLength={2} maxLength={150} defaultValue={event?.venue}/>
        {premium && <span className="muted">Enter Undisclosed to share the venue through Event tools on purchased tickets.</span>}
      </label>
      <label className="field">City<input name="city" required maxLength={100} defaultValue={event?.city}/></label>
      <label className="field">Starts (WAT)<input name="starts" type="datetime-local" required defaultValue={lagosInput(event?.starts_at)}/></label>
      <label className="field">Ends (WAT)<input name="ends" type="datetime-local" required defaultValue={lagosInput(event?.ends_at)}/></label>
      {!free && <label className="choice"><input type="checkbox" name="ratings_enabled" defaultChecked={event?.ratings_enabled}/>
        Enable ratings for ticket buyers</label>}
      {premium && <label className="choice"><input type="checkbox" name="countdown_enabled" defaultChecked={event?.countdown_enabled}/>
        Show a countdown to the start on the event page and purchased tickets</label>}
      <label className="field pro-wide">Description<textarea name="description" required minLength={10} maxLength={8000} rows={4} defaultValue={event?.description}/></label>
      <label className="field pro-wide">{event ? 'Replace cover image' : 'Cover image'}<input name="cover" type="file" accept="image/jpeg,image/png,image/webp"/>
        <span className="muted">JPG, PNG or WebP up to 4 MB.</span>
      </label>
      {!free && <QuantityStepper label="Maximum tickets per customer" value={customerLimit} max={10}
        description="Across all purchases for this event." disabled={busy} onChange={value=>{
          setCustomerLimit(value);
          setTransactionLimit(current=>Math.min(current,value));
        }}/>}
      {premium && <>
        <QuantityStepper label="Maximum tickets per transaction" value={transactionLimit} max={customerLimit} disabled={busy} onChange={setTransactionLimit}/>
        <label className="choice"><input name="ticket_transfers_allowed" type="checkbox" defaultChecked={event?.ticket_transfers_allowed ?? true}/> Allow ticket transfers</label>
        <label className="choice"><input name="featured" type="checkbox" defaultChecked={event?.promoter_featured}/> Include in featured discovery</label>
      </>}
      <fieldset className="pro-wide pro-tiers"><legend>Ticket tiers</legend>
        <p className="muted">Enter ₦0 for a free ticket or at least ₦50 for a paid ticket.</p>
        {free && <p className="muted">Each ticket can cost up to {money(freeTicketLimitKobo)}.</p>}
        {rows.map(row=>{
          const readOnly = row.custom && !premium;
          const removable = row.name==='Regular' ? premium
            : row.custom ? premium && (!row.saved || !event?.published)
            : !event?.published && (row.name==='VIP' || row.name==='VVIP');
          return <div className="pro-tier" key={row.key}>
            <div className="pro-tier-name">
              {row.custom && !row.saved ? <label className="field">Tier name
                <input autoFocus required maxLength={maxTicketTierNameLength} placeholder="e.g. Backstage Pass" value={row.name}
                  onChange={e=>updateTier(row.key,{name:e.target.value})}/>
              </label> : <strong>{row.name}</strong>}
              {removable && <button type="button" className="plain danger-action pro-tier-remove" aria-label={'Remove '+(row.name || 'custom')+' ticket tier'} disabled={busy}
                onClick={()=>setRows(items=>items.filter(item=>item.key!==row.key))}>Remove</button>}
            </div>
            <label className="field">Price (₦)<input min={0} max={free ? freeTicketLimitKobo/100 : 2000000} step="0.01" type="number" required readOnly={readOnly} value={row.price_kobo/100}
              onChange={e=>updateTier(row.key,{price_kobo:Math.round(Number(e.target.value)*100)})}/></label>
            <label className="field">Total quantity<input min={1} max={100000} type="number" required readOnly={readOnly} value={row.capacity}
              onChange={e=>updateTier(row.key,{capacity:Number(e.target.value)})}/></label>
            {!free && <label className="field">ETH price<input name={'eth-'+row.key} inputMode="decimal" placeholder="Optional" readOnly={readOnly}
              disabled={row.price_kobo===0} pattern="[0-9]+([.][0-9]{1,18})?" defaultValue={row.eth_wei ? formatEther(BigInt(row.eth_wei)) : undefined}/></label>}
            <label className="choice"><input type="checkbox" checked={!(readOnly && free) && row.active}
              disabled={readOnly && (free || !event?.ticket_types.some(tier=>tier.id===row.key && tier.active))}
              onChange={e=>updateTier(row.key,{active:e.target.checked})}/> On sale</label>
            {!free && !readOnly && <details className="pro-tier-schedule pro-wide" open={Boolean(row.sales_cutoff_at) || undefined}>
              <summary>Schedule price or sales deadline</summary>
              <div className="pro-form">
                <label className="field">Change date and time (WAT)<input type="datetime-local" name={'cutoff-'+row.key}
                  defaultValue={lagosInput(row.sales_cutoff_at)}/></label>
                <label className="field">Price after this time (₦)<input type="number" name={'late-price-'+row.key} min={50} max={2000000}
                  step="0.01" placeholder="Optional" defaultValue={row.late_price_kobo==null ? undefined : row.late_price_kobo/100}/></label>
                <p className="muted pro-wide">Leave the later price blank to close sales for this tier at the scheduled time.</p>
              </div>
            </details>}
          </div>;
        })}
        {hasRoom && (nextTier || premium) && <div className="pro-actions">
          {canAddRegular && <button type="button" className="button secondary" disabled={busy} onClick={()=>addPresetTier('Regular')}><Plus size={17}/> Add Regular</button>}
          {nextTier && <button type="button" className="button secondary" disabled={busy} onClick={()=>addPresetTier(nextTier)}><Plus size={17}/> Add {nextTier}</button>}
          {premium && <button type="button" className="button secondary" disabled={busy} onClick={addCustomTier}><Plus size={17}/> Add custom tier</button>}
        </div>}
      </fieldset>
      {error && <p className="danger pro-wide" role="alert">{error}</p>}
      <div className="pro-actions pro-wide">
        <button className="button primary" type="submit" name="publish" value="yes" disabled={busy}>{busy ? 'Saving…' : event?.published ? 'Save event' : 'Publish event'}</button>
        <button className="button secondary" type="submit" name="publish" value="no" disabled={busy}>{event?.published ? 'Move to draft' : 'Save draft'}</button>
        <button className="plain" type="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  </section>;
}

function PublicProfile({profile,registration,save,reload}:{profile:PromoterProfile|null;registration:Organizer|null;save:(value:object)=>Promise<void>;reload:()=>void}) {
  const {api,profile:member} = useAccount();
  const [avatar,setAvatar] = useState(profile?.avatar ?? null);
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
  function changePhoto(file:File) {
    void run(async()=>{
      if (file.size>3*1024*1024) throw new Error('Choose an image smaller than 3 MB.');
      const result = await api<{profile:PromoterProfile}>('/api/promoters?upload=avatar',{method:'POST',body:file});
      setAvatar(result.profile.avatar);
      reload();
    },'Promoter photo updated.');
  }
  return <section className="profile-panel pro-panel">
    <div className="pro-heading"><h2>Public promoter profile</h2>{profile && <Link className="plain" href={promoterProfileHref(profile.slug,'/promoters?view=profile')}>View profile</Link>}</div>
    {profile && <div className="profile-photo">
      <Avatar image={avatar} size={62}/>
      <div className="photo-actions">
        <label className="plain photo-upload"><Camera size={15} aria-hidden="true"/> Change promoter photo
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload promoter photo" disabled={busy}
            onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if (file) changePhoto(file);}}/>
        </label>
      </div>
    </div>}
    <form className="pro-form" onSubmit={submit}>
      <label className="field pro-wide">City<input name="city" required maxLength={100} defaultValue={profile?.city ?? member?.city}/></label>
      <OrganizerFields details={{...registration,name:profile?.name ?? registration?.name,description:profile?.bio || registration?.description}}
        defaultName={member?.fullName}/>
      <p className="muted pro-wide">Your promoter email and event authorization link are private.</p>
      <div className="pro-actions pro-wide">
        <button className="button primary" disabled={busy}>Save profile</button>
      </div>
    </form>
    {error && <p className="danger" role="alert">{error}</p>}
    {status && <p className="muted" role="status">{status}</p>}
  </section>;
}

export function PromoterWorkspace({access,test,showProfile,showEarnings,payoutPreview,onManage,managing}:{
  access:NonNullable<ProAccess>;test:boolean;showProfile:boolean;showEarnings:boolean;payoutPreview?:boolean;onManage?:()=>void;managing:boolean;
}) {
  const {api,accountId} = useAccount();
  const [tab,setTab] = useState<'events'|'profile'|'analytics'|'earnings'>(showEarnings ? 'earnings' : showProfile && access.plan!=='free' ? 'profile' : 'events');
  const viewingEarnings = tab==='earnings';
  const [editing,setEditing] = useState<PromoterEvent|null|undefined>();
  const [data,setData] = useState<PromoterDashboard>();
  const [error,setError] = useState('');
  const [page,setPage] = useState(0);
  const [revision,setRevision] = useState(0);
  const [selectedTools,setSelectedTools] = useState<string>();
  const editor = useRef<HTMLDivElement>(null);
  const openToolsButton = useRef<HTMLButtonElement>(null);
  const premium = access.plan==='premium';
  const free = access.plan==='free';
  const plan = free ? freeProPlan : proPlans.find(plan=>plan.id===access.plan);
  const action:PromoterAction = body=>api('/api/promoters',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  useEffect(()=>{
    if (viewingEarnings) return;
    const controller = new AbortController();
    api<PromoterDashboard>('/api/promoters?page='+page,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) {setData(result);setError('');}
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load your workspace.');
    });
    return ()=>controller.abort();
  },[accountId,api,page,revision,viewingEarnings]);
  useEffect(()=>{if (editing!==undefined) editor.current?.scrollIntoView({block:'nearest'});},[editing]);
  useLayoutEffect(()=>{
    if (selectedTools) openToolsButton.current?.scrollIntoView({block:'nearest',behavior:'instant'});
  },[selectedTools]);
  const reload = ()=>setRevision(value=>value+1);
  function changePage(offset:number) {
    setSelectedTools(undefined);
    setPage(value=>value+offset);
  }
  const totals = data?.metrics.reduce((sum,row)=>({revenue:sum.revenue+Number(row.revenue),sold:sum.sold+Number(row.sold),checkedIn:sum.checkedIn+Number(row.checked_in)}),{revenue:0,sold:0,checkedIn:0});
  return <div className="promoter-workspace">
    <header className="pro-workspace-header">
      <div><p className="pro-plan-status">{plan?.name}</p><h2>Promoter workspace</h2>
      <p className="muted">{test ? 'Test workspace' : 'Live workspace'}</p>
      {access.plan!=='free' && <p className="muted">{access.source==='grant' ? 'Complimentary access' : access.cycle==='monthly' ? 'Monthly plan' : 'Annual plan'} · Access through {new Intl.DateTimeFormat('en-NG',{dateStyle:'long',timeZone:'Africa/Lagos'}).format(new Date(access.paidUntil))}</p>}</div>
      <div className="pro-actions">
        <Link className="button secondary" href="/promoters?view=plans">{free ? 'Subscribe for more benefits' : 'Change plan'}</Link>
        {onManage && <button type="button" className="button secondary" onClick={onManage} disabled={managing}>{managing ? 'Opening Paystack…' : 'Manage subscription'}</button>}
      </div>
    </header>
    <nav className="pro-tabs" aria-label="Promoter workspace">
      <button type="button" aria-pressed={tab==='events'} onClick={()=>setTab('events')}>Events</button>
      {!free && <button type="button" aria-pressed={tab==='profile'} onClick={()=>setTab('profile')}>Promoter profile</button>}
      {premium && <button type="button" aria-pressed={tab==='analytics'} onClick={()=>setTab('analytics')}>Analytics</button>}
      <button type="button" aria-pressed={viewingEarnings} onClick={()=>setTab('earnings')}>Earnings &amp; Payouts</button>
      {!free && <a href={supportEmailHref+'?subject='+encodeURIComponent(premium ? 'Outsyd Pro Premium support' : 'Outsyd Pro Basic support')}>
        {premium ? 'Priority support' : 'Support'}
      </a>}
    </nav>
    {viewingEarnings && <PromoterEarnings payoutPreview={payoutPreview}/>}
    {!viewingEarnings && error && <div className="pro-billing-message" role="alert"><p>{error}</p><button className="plain" onClick={reload}>Retry</button></div>}
    {!viewingEarnings && !data && !error && <PageSkeleton variant="promoters"/>}
    {!free && data && tab==='profile' && <PublicProfile profile={data.profile} registration={data.registrationDetails} reload={reload}
      save={async value=>{await action({action:'profile',value});reload();}}/>}
    {!free && data && totals && (tab==='events' || tab==='analytics') && <div className="pro-overview">
      <div><span>Tickets booked</span><strong>{totals.sold.toLocaleString()}</strong></div>
      <div><span>NGN sales</span><strong>{money(totals.revenue)}</strong></div>
      <div><span>Tickets activated</span><strong>{totals.checkedIn.toLocaleString()}</strong></div>
    </div>}
    {data && tab==='events' && <>
      <div ref={editor}>{editing!==undefined && <EventEditor key={editing?.id ?? 'new'} event={editing} premium={premium} free={free} cancel={()=>setEditing(undefined)}
        onSubmit={async value=>{
          await action({action:'event',value});
          if (!editing) { setPage(0);setData(undefined); }
          setEditing(undefined);
          reload();
        }}/>}</div>
      <section className="profile-panel pro-panel">
        <div className="pro-heading"><h2>Your events</h2>
          <button className="button primary" onClick={()=>setEditing(null)}><Plus size={18}/> Create event</button>
        </div>
        {free && <p className="muted">Create and publish events with tickets up to {money(freeTicketLimitKobo)}.</p>}
        {!free && !premium && <p className="muted">Basic includes up to five upcoming published events and one ticket per transaction.</p>}
        {data.events.length===0 && <div className="pro-empty"><OutsydBrandIcon name="event" size={24}/><p>No events yet.</p></div>}
        <div className="pro-event-list">{data.events.map(item=>{
          const metric = data.metrics.find(row=>row.event_id===item.id);
          const toolsOpen = selectedTools===item.id;
          const toolsId = 'event-tools-'+item.id;
          return <article key={item.id}>
            <div className="pro-event-row">
              <img src={item.image_url} alt="" width={80} height={64}/>
              <div><h3>{item.title}</h3>
                <p className="muted">{eventDate(item.starts_at)} · {item.city} · {item.published ? 'Published' : 'Draft'}</p>
                {!free && <p className="muted">{metric?.sold ?? 0} booked · {metric?.checked_in ?? 0} activated</p>}</div>
              <div className="pro-actions">
                {(!free || !item.published || item.promoter_free_listing) && <button className="plain" onClick={()=>setEditing(item)}>Edit</button>}
                {item.published && <Link className="plain" href={eventHref(item.slug)}>Event link</Link>}
                {!free && <Link className="plain" href={'/promoters/check-in?event='+item.id}><OutsydBrandIcon name="access" size={17}/> Activate tickets</Link>}
                {premium && <button type="button" className="plain event-tools-toggle" ref={toolsOpen ? openToolsButton : undefined}
                  aria-label={'Event tools for '+item.title} aria-expanded={toolsOpen} aria-controls={toolsId}
                  onClick={()=>setSelectedTools(toolsOpen ? undefined : item.id)}>
                  Event tools <ChevronDown size={16} aria-hidden="true"/>
                </button>}
              </div>
            </div>
            {premium && <div id={toolsId} hidden={!toolsOpen}>
              {toolsOpen && <PremiumEventTools event={item} action={action} onChange={reload}/>}
            </div>}
          </article>;
        })}</div>
        {data.total>20 && <div className="pro-actions">
          <button className="button secondary" disabled={page===0} onClick={()=>changePage(-1)}>Previous</button>
          <span>Page {page+1} of {Math.ceil(data.total/20)}</span>
          <button className="button secondary" disabled={(page+1)*20>=data.total} onClick={()=>changePage(1)}>Next</button>
        </div>}
      </section>
    </>}
    {data && premium && tab==='analytics' && <section className="profile-panel pro-panel">
      <h2>Ticket sales by event</h2>
      {!data.events.length && <p className="muted">Create an event to see ticket sales and attendance.</p>}
      {data.events.map(item=><div className="pro-analytics" key={item.id}>
        <h3>{item.title}</h3>
        <div className="pro-table"><table>
          <thead><tr><th>Tier</th><th>Capacity</th><th>Booked</th><th>Distributed</th><th>NGN sales</th></tr></thead>
          <tbody>{data.metrics.find(row=>row.event_id===item.id)?.tiers.map(tier=><tr key={tier.name}>
            <th scope="row">{tier.name}</th><td>{tier.capacity}</td><td>{tier.sold}</td><td>{tier.distributed}</td><td>{money(Number(tier.revenue))}</td>
          </tr>)}</tbody>
        </table></div>
      </div>)}
      {data.total>20 && <div className="pro-actions">
        <button className="button secondary" disabled={page===0} onClick={()=>changePage(-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(data.total/20)}</span>
        <button className="button secondary" disabled={(page+1)*20>=data.total} onClick={()=>changePage(1)}>Next</button>
      </div>}
    </section>}
  </div>;
}

