'use client';

import { useEffect,useRef,useState,type FormEvent } from 'react';
import Link from 'next/link';
import { isUndisclosedLocation } from '@/lib/catalog';
import type { PromoterEvent } from '@/lib/promoter';
import { useAccount } from '../account';
import { lagosTime,type PromoterAction } from './promoter-workspace';
import { CollectibleTools } from './collectible-tools';

type Discount = {code:string;percent:number;max_uses:number;expires_at:string|null;active:boolean};
type Tools = {team:string[];discounts:Discount[];ticketVenue:string|null};

export function PremiumEventTools({event,action,onChange}:{event:PromoterEvent;action:PromoterAction;onChange:()=>void}) {
  const {api} = useAccount();
  const [tools,setTools] = useState<Tools>();
  const [problem,setProblem] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [revision,setRevision] = useState(0);
  const batch = useRef<{key:string;id:string}|null>(null);
  useEffect(()=>{
    const controller = new AbortController();
    api<Tools>('/api/promoters?view=tools&event='+event.id,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) setTools(data);})
      .catch(cause=>{if (!controller.signal.aborted) setProblem(cause instanceof Error ? cause.message : 'Could not load event tools.');});
    return ()=>controller.abort();
  },[api,event.id,revision]);

  async function run(work:()=>Promise<string>) {
    setBusy(true);setProblem('');setMessage('');
    try {setMessage(await work());setRevision(value=>value+1);onChange();}
    catch (cause) {setProblem(cause instanceof Error ? cause.message : 'Could not complete your request.');}
    finally {setBusy(false);}
  }
  function form(work:(data:FormData)=>Promise<string>) {
    return (submit:FormEvent<HTMLFormElement>)=>{
      submit.preventDefault();
      const element = submit.currentTarget;
      const data = new FormData(element);
      void run(async()=>{const result = await work(data);element.reset();return result;});
    };
  }
  async function exportAttendees() {
    const {csv} = await api<{csv:string}>('/api/promoters?view=export&event='+event.id);
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const download = document.createElement('a');
    download.href = url;download.download = event.slug+'-attendees.csv';
    download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return 'Attendee export is ready.';
  }
  async function distribute(data:FormData) {
    const people = String(data.get('people')).split(/[\s,]+/).filter(Boolean);
    const tier = String(data.get('tier'));
    const key = JSON.stringify({tier,people});
    if (batch.current?.key!==key) batch.current={key,id:crypto.randomUUID()};
    const {count} = await action<{count:number}>({action:'distribution',event:event.id,id:batch.current.id,tier,people});
    batch.current=null;
    return count+' tickets queued for NFT issuance.';
  }

  return <section className="profile-panel pro-panel pro-event-tools" aria-labelledby={'tools-heading-'+event.id}>
    <div className="pro-heading"><h3 id={'tools-heading-'+event.id}>{event.title} tools</h3><button className="button secondary" disabled={busy} onClick={()=>void run(exportAttendees)}>Export attendees</button></div>
    {!tools && !problem && <div className="skeleton-row" role="status" aria-label="Loading event tools"/>}
    <div className="pro-tools-grid">
      <CollectibleTools key={event.id} event={event}/>
      {tools && (isUndisclosedLocation(event.venue) || isUndisclosedLocation(event.city)) && <div className="pro-tool">
        <h3>Ticket-only venue</h3>
        <p className="muted">The public listing stays undisclosed. Current holders of purchased tickets see this venue in My tickets.</p>
        <form key={tools.ticketVenue ?? ''} className="stack" onSubmit={form(async data=>{
          const venue = String(data.get('venue') ?? '').trim();
          await action({action:'ticket-venue',event:event.id,venue});
          return 'Ticket venue saved.';
        })}>
          <label className="field">Venue and address<input name="venue" required minLength={2} maxLength={300} defaultValue={tools.ticketVenue ?? ''}/></label>
          <button className="button secondary" disabled={busy}>Save ticket venue</button>
          {tools.ticketVenue && <button className="plain" type="button" disabled={busy} onClick={()=>void run(async()=>{
            await action({action:'ticket-venue',event:event.id,venue:null});return 'Ticket venue cleared.';
          })}>Clear ticket venue</button>}
        </form>
      </div>}
      <div className="pro-tool"><h3>Check-in team</h3>
        <p className="muted">Add an Outsyd user, then open <Link className="plain" href={'/promoters/check-in?event='+event.id}>Activate tickets</Link> to get the mobile scanner link.</p>
        <form className="stack" onSubmit={form(async data=>{
          await action({action:'team',event:event.id,username:String(data.get('username')),remove:false});return 'Team member added.';
        })}>
          <label className="field">Outsyd username<input required name="username" placeholder="@username"/></label>
          <button className="button secondary" disabled={busy}>Add to team</button>
        </form>
        {tools?.team.map(username=><div className="pro-inline-row" key={username}>@{username}<button className="plain" disabled={busy}
          onClick={()=>void run(async()=>{await action({action:'team',event:event.id,username,remove:true});return 'Team member removed.';})}>Remove</button></div>)}
      </div>
      <div className="pro-tool"><h3>Discount codes</h3>
        <form className="pro-form" onSubmit={form(async data=>{
          const expires = String(data.get('expires') || '');
          await action({action:'discount',event:event.id,value:{code:String(data.get('code')),percent:Number(data.get('percent')),
            max_uses:Number(data.get('uses')),expires_at:expires ? lagosTime(expires) : null,active:true}});
          return 'Discount code saved.';
        })}>
          <label className="field pro-wide">Code<input name="code" required pattern="[A-Za-z0-9_\-]{3,20}" maxLength={20} placeholder="OUTSYD20"/></label>
          <label className="field">Discount (%)<input name="percent" type="number" required min={1} max={50}/></label>
          <label className="field">Use limit<input name="uses" type="number" required min={1} max={10000}/></label>
          <label className="field pro-wide">Expires (WAT)<input type="datetime-local" name="expires"/></label>
          <button className="button secondary pro-wide" disabled={busy}>Save code</button>
        </form>
        {tools?.discounts.map(item=><div className="pro-inline-row" key={item.code}><span>{item.code} · {item.percent}%</span>
          <button className="plain" disabled={busy} onClick={()=>void run(async()=>{
            await action({action:'discount',event:event.id,value:{...item,expires_at:item.expires_at ? new Date(item.expires_at).toISOString() : null,active:!item.active}});return 'Discount code updated.';
          })}>{item.active ? 'Disable' : 'Enable'}</button></div>)}
      </div>
      <div className="pro-tool"><h3>Guest tickets</h3>
        <p className="muted">Send complimentary NFT tickets to up to 20 existing Outsyd users with linked wallets.</p>
        <form className="stack" onSubmit={form(distribute)}>
          <label className="field">Ticket tier<select name="tier" required><option value="">Choose a tier</option>
            {event.ticket_types.filter(tier=>tier.active).map(tier=><option value={tier.id} key={tier.id}>{tier.name}</option>)}
          </select></label>
          <label className="field">Usernames<textarea name="people" rows={4} required placeholder={'@firstguest\n@secondguest'}/></label>
          <button className="button secondary" disabled={busy}>Distribute tickets</button>
        </form>
      </div>
    </div>
    {problem && <p className="danger" role="alert">{problem}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
