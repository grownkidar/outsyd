'use client';

import { useEffect,useState } from 'react';
import { ticketChain,ticketExplorer } from '@/lib/ticket-chains';
import { useAccount } from '../../account';

type Activity = {chainName:string;rpcAvailable:boolean;checkedAt:string;tickets:{
  id:string;title:string;tier:string;chain_id:number;contract_address:string;token_id:string;owner_wallet:string|null;
  chainOwner:string|null;mint_hash:string|null;minted_at:string|null;attempts:number;retry_after:string;
  transfers:{id:string;status:string;tx_hash:string|null;to_wallet:string}[];
}[]};

export function TicketMonitor() {
  const {accountId} = useAccount();
  return accountId ? <ActivityPanel key={accountId}/> : null;
}

function ActivityPanel() {
  const {accountId,api} = useAccount();
  const [result,setResult] = useState<Activity>();
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [view,setView] = useState('recent');
  const [reload,setReload] = useState(0);

  useEffect(()=>{
    if (!accountId) return;
    const controller = new AbortController();
    api<Activity>('/api/ticket-monitor?view='+view,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) setResult(data);})
      .catch(cause=>{if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Ticket activity is unavailable.');})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[accountId,api,reload,view]);

  function refresh() { setError(''); setLoading(true); setReload(value=>value+1); }

  return <section className="profile-panel pro-panel stack" aria-busy={loading}>
    <label className="field">Show
      <select value={view} onChange={event=>{setView(event.target.value);refresh();}}>
        <option value="recent">Recent tickets</option><option value="pending">Pending mints</option>
        <option value="transfers">Pending transfers</option>
      </select>
    </label>
    <button type="button" className="button secondary" disabled={loading} onClick={refresh}>Refresh activity</button>
    {loading && <p role="status">Checking ticket activity…</p>}
    {error && <p className="danger" role="alert">{error}</p>}
    {result && !loading && !error && <>
      <p className="muted">{result.chainName} · Checked {new Date(result.checkedAt).toLocaleTimeString()}</p>
      {!result.rpcAvailable && <p className="notice">The RPC could not be reached for on-chain ownership checks.</p>}
      {result.tickets.length===0 && <p>No tickets in this view.</p>}
      <ul className="ticket-list">{result.tickets.map(ticket=>{
        const explorer = ticketExplorer(ticket.chain_id,ticket.contract_address,ticket.token_id);
        const explorerBase = ticketChain(ticket.chain_id)?.blockExplorers.default.url;
        const status = ticket.minted_at ? 'Minted' : ticket.mint_hash ? 'Awaiting mint confirmation' : ticket.attempts ? 'Mint retry queued' : 'Mint queued';
        return <li className="profile-panel stack" key={ticket.id}>
          <strong>{ticket.title} · {ticket.tier}</strong>
          <p>{status} · {ticket.attempts} {ticket.attempts===1 ? 'attempt' : 'attempts'}</p>
          {!ticket.minted_at && <p className="muted">Eligible to retry {new Date(ticket.retry_after).toLocaleString()}</p>}
          {ticket.chainOwner && <p style={{overflowWrap:'anywhere'}}>On-chain owner {ticket.chainOwner}</p>}
          {ticket.chainOwner && ticket.chainOwner.toLowerCase()!==ticket.owner_wallet?.toLowerCase() && <p className="notice">The recorded wallet differs from the current on-chain owner.</p>}
          {ticket.minted_at && !ticket.chainOwner && <p className="muted">On-chain owner could not be verified.</p>}
          {ticket.minted_at && explorer && <a className="plain" href={explorer.url} target="_blank" rel="noreferrer">View NFT on {explorer.name}</a>}
          {ticket.mint_hash && explorerBase && <a className="plain" href={`${explorerBase}/tx/${ticket.mint_hash}`} target="_blank" rel="noreferrer">View mint transaction</a>}
          {ticket.transfers.map(transfer=><p key={transfer.id} style={{overflowWrap:'anywhere'}}>
            Transfer {transfer.status} to {transfer.to_wallet}{' '}
            {transfer.tx_hash && explorerBase && <a className="plain" href={`${explorerBase}/tx/${transfer.tx_hash}`} target="_blank" rel="noreferrer">View transaction</a>}
          </p>)}
        </li>;
      })}</ul>
    </>}
  </section>;
}
