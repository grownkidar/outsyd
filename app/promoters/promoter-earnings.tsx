'use client';

import { useEffect,useState } from 'react';
import { money } from '@/lib/catalog';
import { formatEarningsTotal,type EarningsReport,type EarningsResponse,type EarningsStatus } from '@/lib/earnings';
import { useAccount } from '../account';
import { PromoterPayouts } from './promoter-payouts';

const statusLabels:Record<EarningsStatus,string> = {
  awaiting_settlement:'Awaiting settlement',
  awaiting_processing_fee:'Verifying processing fee',
  payment_review:'Payment under review',
  dispute_review:'Dispute under review',
  refunded:'Refunded',
  settled:'Settled',
  legacy_sale:'Earlier sale · fee details unavailable',
};
const transactionDate = new Intl.DateTimeFormat('en-NG',{dateStyle:'medium',timeZone:'Africa/Lagos'});
const amount = (kobo:number|string|null) => kobo===null ? '—' : typeof kobo==='string' ? formatEarningsTotal(kobo) : money(kobo);

export function EarningsStatement({report,page,onPage,onSync,syncing}:{report:EarningsReport;page:number;onPage:(page:number)=>void;onSync?:(id:string)=>void;syncing?:string}) {
  if (report.count===0) return <div className="pro-empty"><p>Ticket payments recorded in the earnings ledger will appear here.</p></div>;

  const {totals} = report;
  const feeNote = totals.unverifiedFeeCount>0
    ? `${totals.unverifiedFeeCount} ${totals.unverifiedFeeCount===1 ? 'fee' : 'fees'} awaiting verification`
    : undefined;
  const overview = [
    { label:'Gross ticket sales',value:totals.grossSalesKobo },
    { label:'Outsyd commission',value:totals.commissionKobo,note:totals.refundsKobo!=='0' ? 'After commission reversals' : undefined },
    { label:'Payment processing',value:totals.processingFeeKobo,note:feeNote },
    { label:'Net earnings',value:totals.netEarningsKobo,note:totals.netEarningsKobo===null && totals.unreconciledPaymentsKobo!=='0' ? 'Awaiting settlement reconciliation' : undefined },
    { label:'Pending balance',value:totals.unreconciledPaymentsKobo,note:totals.unreconciledPaymentsKobo!=='0' ? 'Gross payments awaiting reconciliation' : undefined },
    { label:'Available balance',value:totals.availableKobo },
    { label:'Payouts pending',value:totals.payoutsPendingKobo },
    { label:'Total paid out',value:totals.paidOutKobo },
  ];
  const pages = Math.ceil(report.count/report.pageSize);

  return <>
    <div className="pro-overview earnings-overview" aria-label="Earnings overview">
      {overview.map(({label,value,note})=><div key={label}>
        <span>{label}</span><strong>{amount(value)}</strong>{note && <span>{note}</span>}
      </div>)}
    </div>
    <div className="earnings-reconciliation muted">
      <span>Verified refunds {formatEarningsTotal(totals.refundsKobo)}</span>
    </div>
    <div className="pro-table earnings-table" role="region" aria-label="Ticket transactions" tabIndex={0}>
      <table aria-label="Confirmed ticket payments and payments under review">
        <thead><tr>
          <th scope="col">Event</th><th scope="col">Date</th><th scope="col">Qty</th><th scope="col">Gross sale</th>
          <th scope="col">Commission</th><th scope="col">Processing</th><th scope="col">Refunds</th>
          <th scope="col">Net earnings</th><th scope="col">Status</th>
        </tr></thead>
        <tbody>{report.transactions.map(item=><tr key={item.id}>
          <th scope="row">{item.eventTitle}</th>
          <td><time dateTime={item.paidAt}>{transactionDate.format(new Date(item.paidAt))}</time></td>
          <td>{item.quantity}</td>
          <td>{item.reviewKobo>0 ? <span className="muted">{money(item.reviewKobo)} in review</span> : money(item.grossSalesKobo)}</td>
          <td>{money(item.commissionKobo)}</td><td>{amount(item.processingFeeKobo)}</td><td>{money(item.refundsKobo)}</td>
          <td>{amount(item.netEarningsKobo)}</td><td>{statusLabels[item.status]}
            {onSync && ['awaiting_settlement','awaiting_processing_fee','dispute_review'].includes(item.status) &&
              <div><button className="plain" type="button" disabled={Boolean(syncing)} onClick={()=>onSync(item.id)}>
                {syncing===item.id ? 'Checking…' : 'Check Paystack'}
              </button></div>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {pages>1 && <div className="pro-actions" aria-label="Ticket transaction pages">
      <button type="button" className="button secondary" disabled={page===0} onClick={()=>onPage(page-1)}>Previous</button>
      <span>Page {page+1} of {pages}</span>
      <button type="button" className="button secondary" disabled={page+1>=pages} onClick={()=>onPage(page+1)}>Next</button>
    </div>}
  </>;
}

export function PromoterEarnings({payoutPreview=false}:{payoutPreview?:boolean}) {
  const {api} = useAccount();
  const [selection,setSelection] = useState({event:'',page:0});
  const [result,setResult] = useState<EarningsResponse>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  const [syncing,setSyncing] = useState<string>();
  const [syncNotice,setSyncNotice] = useState('');

  useEffect(()=>{
    const controller = new AbortController();
    const query = new URLSearchParams({view:'earnings',page:String(selection.page)});
    if (selection.event) query.set('event',selection.event);
    api<EarningsResponse>('/api/promoters?'+query,{signal:controller.signal}).then(response=>{
      if (!controller.signal.aborted) setResult(response);
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load earnings.');
    }).finally(()=>{
      if (!controller.signal.aborted) setLoading(false);
    });
    return ()=>controller.abort();
  },[api,selection,retry]);

  const report = result?.available ? result.report : null;
  function changeSelection(event:string,page:number) {
    setLoading(true);setError('');setSelection({event,page});
  }

  async function syncPayment(id:string) {
    if (syncing) return;
    setSyncing(id);setSyncNotice('');
    try {
      const result = await api<{status:EarningsStatus;adjustmentPending?:boolean}>('/api/promoters',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sync-payment',id}),
      });
      setSyncNotice(result.adjustmentPending ? 'A payment adjustment is awaiting confirmation in Paystack.' : statusLabels[result.status]);
      setRetry(value=>value+1);
    } catch (cause) {setSyncNotice(cause instanceof Error ? cause.message : 'Paystack could not be checked.');}
    finally {setSyncing(undefined);}
  }

  return <section className="profile-panel pro-panel" aria-labelledby="promoter-earnings-heading">
    <div className="pro-heading">
      <h2 id="promoter-earnings-heading">Earnings &amp; Payouts</h2>
      {report && report.events.length>0 && <label className="field earnings-filter">Event
        <select value={selection.event} onChange={event=>changeSelection(event.target.value,0)}>
          <option value="">All events</option>
          {report.events.map(event=><option key={event.id} value={event.id}>{event.title}</option>)}
        </select>
      </label>}
    </div>
    {loading && <p role="status" className="muted">Loading earnings…</p>}
    {!loading && error && <div className="pro-billing-message" role="alert">
      <p>{error}</p><button type="button" className="plain" onClick={()=>{setLoading(true);setError('');setRetry(value=>value+1);}}>Retry</button>
    </div>}
    {!loading && !error && (report
      ? <EarningsStatement report={report} page={selection.page} onPage={page=>changeSelection(selection.event,page)}
        onSync={result?.available && result.domain==='live' ? id=>void syncPayment(id) : undefined} syncing={syncing}/>
      : <div className="pro-empty"><p>Earnings reporting is being set up for this workspace.</p></div>)}
    {syncNotice && <p role="status" className="muted">{syncNotice}</p>}
    {payoutPreview ? <PromoterPayouts reconciliationVersion={retry}/> : <div className="pro-actions">
      <button type="button" className="button primary" disabled>Request Payment</button>
      <p className="muted">Payment requests are unavailable in this workspace.</p>
    </div>}
  </section>;
}
