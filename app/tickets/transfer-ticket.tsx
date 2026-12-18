'use client';

import { useState,type FormEvent } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { OutsydBrandIcon } from '../outsyd-brand-icon';
import { eventDate } from '@/lib/catalog';
import type { TicketOrder } from '@/lib/ticket-view';
import { useAccount } from '../account';

export function TransferTicket({order,onSubmitted}:{order:TicketOrder;onSubmitted:()=>void}) {
  const {api} = useAccount();
  const [kind,setKind] = useState<'wallet'|'username'>('wallet');
  const [wallet,setWallet] = useState('');
  const [username,setUsername] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const event = order.ticket_types?.events;

  async function pasteWallet() {
    setError('');
    try { setWallet((await navigator.clipboard.readText()).trim()); }
    catch { setError('Paste or type the Ethereum wallet address in the field.'); }
  }

  async function transfer(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/tickets/transfer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        ticketId:order.id,recipient:{kind,value:kind === 'wallet' ? wallet : username},message,
      })});
      onSubmitted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send this ticket.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="transfer-page" aria-label="Transfer ticket details">
    <article className="transfer-event">
      <div className="transfer-photo">
        {event?.image_url ? <img src={event.image_url} alt=""/> : <OutsydBrandIcon name="ticket" size={24}/>}
        <span className="ticket-tier">{order.ticket_types?.name ?? 'Admission'}</span>
      </div>
      <div><h2>{event?.title ?? 'Outsyd ticket'}</h2>
        {event && <><time dateTime={event.starts_at}>{eventDate(event.starts_at)}</time><p>{event.venue}, {event.city}</p></>}
      </div>
    </article>
    {order.transfer_pending ? <p className="notice" role="status">This transfer is awaiting blockchain confirmation.</p>
      : !order.tickets?.minted_at || !event || Date.parse(event.starts_at) <= Date.now()
        ? <p className="notice">Transfers are available for issued tickets until the event starts.</p>
        : <form className="transfer-form" onSubmit={transfer}>
          <fieldset disabled={busy}>
            <legend>Send to</legend>
            <div className="transfer-method">
              <label><input type="radio" name="recipient-kind" checked={kind === 'wallet'} onChange={()=>{setKind('wallet');setError('');}}/><span>Wallet Address</span></label>
              <label><input type="radio" name="recipient-kind" checked={kind === 'username'} onChange={()=>{setKind('username');setError('');}}/><span>Username</span></label>
            </div>
          </fieldset>
          {kind === 'wallet'
            ? <div className="transfer-field">
              <label htmlFor="transfer-wallet">Wallet Address</label>
              <div className="transfer-address">
                <input id="transfer-wallet" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="0x…" value={wallet}
                  onChange={(event)=>setWallet(event.target.value)} disabled={busy} required maxLength={42}/>
                <button type="button" className="plain" aria-label="Paste wallet address" onClick={pasteWallet} disabled={busy}><ClipboardPaste size={19} aria-hidden="true"/></button>
              </div>
            </div>
            : <label className="transfer-field">Username
              <input autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="@username" value={username}
                onChange={(event)=>setUsername(event.target.value)} disabled={busy} required maxLength={25}/>
            </label>}
          <label className="transfer-field">Message (optional)
            <textarea rows={4} maxLength={280} value={message} onChange={(event)=>setMessage(event.target.value)} disabled={busy}/>
          </label>
          <div className="transfer-secure"><OutsydBrandIcon name="security" size={19}/><div><strong>Secure Transfer</strong>
            <p>This ticket will be transferred on-chain and can’t be reversed.</p></div>
          </div>
          {error && <p role="alert" className="danger">{error}</p>}
          <button className="button primary transfer-submit" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Transfer Ticket'}</button>
        </form>}
  </section>;
}
