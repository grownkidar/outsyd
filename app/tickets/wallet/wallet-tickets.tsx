'use client';

import { useEffect,useState } from 'react';
import { ticketChain,ticketExplorer } from '@/lib/ticket-chains';
import { useAccount } from '../../account';

type WalletPage = {chainId:number;wallets:string[];wallet:string|null;contract:string;cursor:string|null;
  tickets:{tokenId:string;title?:string;tier?:string}[]};

export function WalletTickets() {
  const {accountId} = useAccount();
  return accountId ? <WalletPanel key={accountId}/> : null;
}

function WalletPanel() {
  const {accountId,api} = useAccount();
  const [result,setResult] = useState<WalletPage>();
  const [selection,setSelection] = useState<{wallet?:string;cursor?:string}>({});
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');

  useEffect(()=>{
    if (!accountId) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (selection.wallet) params.set('wallet',selection.wallet);
    if (selection.cursor) params.set('cursor',selection.cursor);
    api<WalletPage>('/api/wallet-tickets?'+params,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) setResult(data);})
      .catch(cause=>{if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Wallet lookup failed.');})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[accountId,api,selection]);

  function load(wallet?:string,cursor?:string) {
    setError('');
    setLoading(true);
    setSelection({wallet,cursor});
  }

  const chain = result && ticketChain(result.chainId);
  return <section className="profile-panel stack" aria-busy={loading}>
    {result?.wallets.length ? <label className="field">Linked wallet
      <select value={selection.wallet ?? result.wallet ?? ''} disabled={loading} onChange={event=>load(event.target.value)}>
        {result.wallets.map(wallet=><option value={wallet} key={wallet}>{wallet}</option>)}
      </select>
    </label> : null}
    {loading && <p role="status">Checking wallet tickets…</p>}
    {error && <p className="danger" role="alert">{error}</p>}
    {error && <button type="button" className="button secondary" onClick={()=>load(selection.wallet,selection.cursor)}>Try again</button>}
    {result && !loading && !error && <>
      {!result.wallet && <p>Link a wallet to your Outsyd account to view its Base tickets.</p>}
      {result.wallet && chain && <a className="plain" href={chain.blockExplorers.default.url+'/address/'+result.wallet} target="_blank" rel="noreferrer">
        View wallet on BaseScan
      </a>}
      {result.wallet && !result.tickets.length && <p>{(result.cursor || selection.cursor)
        ? 'No tickets for this workspace on this page.' : `No Outsyd tickets found in this workspace on ${chain?.name}.`}</p>}
      {result.tickets.length>0 && <ul className="ticket-list">{result.tickets.map(ticket=>{
        const explorer = ticketExplorer(result.chainId,result.contract,ticket.tokenId);
        return <li key={ticket.tokenId} className="profile-panel stack">
          <strong>{ticket.title ?? 'Outsyd ticket NFT'}</strong>
          {ticket.tier && <span className="muted">{ticket.tier}</span>}
          {explorer && <a className="plain" href={explorer.url} target="_blank" rel="noreferrer">View ticket on {explorer.name}</a>}
        </li>;
      })}</ul>}
      {result.wallet && <div className="actions">
        <button type="button" className="button secondary" onClick={()=>load(result.wallet ?? undefined)}>{selection.cursor ? 'First page' : 'Refresh'}</button>
        {result.cursor && <button type="button" className="button secondary" onClick={()=>load(result.wallet ?? undefined,result.cursor ?? undefined)}>Next page</button>}
      </div>}
    </>}
  </section>;
}
