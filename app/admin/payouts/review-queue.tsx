'use client';

import { useEffect,useState,type FormEvent } from 'react';
import { money } from '@/lib/catalog';
import { livePayoutStatusLabels,payoutStatusLabels,type PayoutReview,type PayoutStatus } from '@/lib/payouts';
import { useAccount } from '../../account';
import { Sheet } from '../../sheet';

const date = new Intl.DateTimeFormat('en-NG',{dateStyle:'medium',timeZone:'Africa/Lagos'});
type Queue = {requests:PayoutReview[];total:number;pageSize:number;transfersEnabled:boolean};
type TransferAction = 'send'|'check'|'retry'|'cancel';
const transferActionLabels:Record<TransferAction,string> = {
  send:'Send test transfer',check:'Check Paystack status',retry:'Retry unconfirmed transfer',cancel:'Cancel unsent request',
};
const transferPrompts = {
  send:'Paystack will simulate sending this amount to the verified test account.',
  retry:'Outsyd will check Paystack first and reuse the same reference if the transfer is still unconfirmed.',
  cancel:'This releases the reserved test balance and keeps the approval in the audit history.',
};

export function PayoutReviewQueue({live}:{live:boolean}) {
  const {api} = useAccount();
  const [status,setStatus] = useState<PayoutStatus>('pending');
  const [page,setPage] = useState(0);
  const [reload,setReload] = useState(0);
  const [queue,setQueue] = useState<Queue>();
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [selected,setSelected] = useState<{request:PayoutReview;decision:'approved'|'rejected'}>();
  const [transferSelection,setTransferSelection] = useState<{request:PayoutReview;action:Exclude<TransferAction,'check'>}>();
  const [approval,setApproval] = useState<PayoutReview>();
  const [busy,setBusy] = useState(false);
  const [decisionError,setDecisionError] = useState('');
  const labels = live ? livePayoutStatusLabels : payoutStatusLabels;
  const transferLabels = {...transferActionLabels,
    send:live ? 'Send live bank transfer' : transferActionLabels.send,
    cancel:!live && queue?.transfersEnabled===false ? 'Cancel and release test funds' : transferActionLabels.cancel,
  };

  useEffect(()=>{
    const controller = new AbortController();
    const query = new URLSearchParams({status,page:String(page)});
    api<Queue>('/api/payout-review?'+query,{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) {setQueue(result);setError('');}
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the finance queue.');
    });
    return ()=>controller.abort();
  },[api,status,page,reload]);

  function open(request:PayoutReview,decision:'approved'|'rejected') {
    setDecisionError('');setSelected({request,decision});
  }
  async function review(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    const fields = new FormData(event.currentTarget);
    const {request,decision} = selected;
    setBusy(true);setDecisionError('');
    try {
      await api('/api/payout-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        id:request.id,decision,note:fields.get('note') ?? '',
      })});
      setSelected(undefined);setMessage(decision==='approved' ? (live ? 'Request approved for bank transfer.' : 'Test request approved. Approval is a simulation.') : 'Request rejected and reservation released.');
      setPage(0);setQueue(undefined);setReload(value=>value+1);
    } catch (cause) {setDecisionError(cause instanceof Error ? cause.message : 'Could not save the decision.');}
    finally {setBusy(false);}
  }

  function openTransfer(request:PayoutReview,action:Exclude<TransferAction,'check'>) {
    setDecisionError('');
    setTransferSelection({request,action});
  }

  async function transfer(request:PayoutReview,action:TransferAction) {
    if (busy) return;
    setBusy(true);setDecisionError('');setMessage('');setError('');
    try {
      const result = await api<{status:PayoutStatus;unconfirmed?:boolean;starterBusiness?:boolean;providerStatus?:string}>('/api/payout-review',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:request.id,action}),
      });
      setTransferSelection(undefined);
      setMessage(result.starterBusiness ? 'Paystack requires a Registered Business with Transfers enabled. The test amount is still reserved.' :
        result.unconfirmed ? 'Paystack has yet to confirm this reference. The amount is still reserved.' :
        result.providerStatus==='otp' && result.status==='processing' ? 'Paystack requires an approval code before sending the transfer.' :
        !live && result.status==='cancelled' ? 'Test request cancelled. The amount is available again.' :
        labels[result.status]+'.');
      setStatus(result.status);setPage(0);setQueue(undefined);setReload(value=>value+1);
    } catch (cause) {
      const failure = cause instanceof Error ? cause.message : 'Could not check the transfer.';
      if (action==='check') setError(failure);
      else setDecisionError(failure);
      setReload(value=>value+1);
    } finally {setBusy(false);}
  }

  async function confirmTransfer(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!approval || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);setDecisionError('');
    try {
      const result = await api<{status:PayoutStatus;unconfirmed?:boolean}>('/api/payout-review',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'confirm-transfer',id:approval.id,otp:fields.get('otp')}),
      });
      setApproval(undefined);setMessage(result.unconfirmed ? 'Paystack is still confirming the transfer.' : labels[result.status]+'.');
      setStatus(result.status);setPage(0);setReload(value=>value+1);
    } catch (cause) {setDecisionError(cause instanceof Error ? cause.message : 'The approval could not be verified.');}
    finally {setBusy(false);}
  }

  return <section className="profile-panel pro-panel">
    <div className="pro-heading"><h2>{live ? 'Live payment requests' : 'Test payment requests'}</h2>
      <label className="field">Status<select value={status} onChange={event=>{
        setQueue(undefined);setError('');setStatus(event.target.value as PayoutStatus);setPage(0);
      }}>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    {error && <div className="pro-billing-message" role="alert"><p>{error}</p><button type="button" className="plain" onClick={()=>{
      setError('');setReload(value=>value+1);
    }}>Retry</button></div>}
    {message && <p role="status">{message}</p>}
    {!queue && !error && <p role="status" className="muted">Loading payment requests…</p>}
    {queue && queue.requests.length===0 && <p className="muted">No payment requests with this status.</p>}
    {queue?.requests.map(request=><article key={request.id} className="pro-analytics">
      <div className="pro-heading"><h3>{money(request.amountKobo)} · {request.beneficiary}</h3><span className="muted">{date.format(new Date(request.createdAt))}</span></div>
      <p>{request.bank} ••••{request.lastFour} · {labels[request.status]}</p>
      <p className="muted">Request {request.id}</p>
      {request.reference && <p className="muted">Paystack reference <code>{request.reference}</code></p>}
      {request.reviewNote && <p className="muted">{request.reviewNote}</p>}
      {request.isOwnRequest && (request.status==='pending' || request.status==='approved') &&
        <p className="muted">This is your request. A different finance reviewer must handle it.</p>}
      {!request.isOwnRequest && request.status==='pending' && <div className="pro-actions">
        <button type="button" className="button primary" disabled={busy || (live && !request.canSend)} onClick={()=>open(request,'approved')}>{live ? 'Approve request' : 'Approve test request'}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>open(request,'rejected')}>Reject</button>
      </div>}
      {!request.isOwnRequest && request.status==='approved' && <div className="pro-actions">
        {queue.transfersEnabled && (request.canSend
          ? <button type="button" className="button primary" disabled={busy} onClick={()=>openTransfer(request,'send')}>{transferLabels.send}</button>
          : <p className="muted">{live ? 'A current, verified bank account is required.' : 'A current, verified sandbox bank account is required.'}</p>)}
        <button type="button" className="button secondary" disabled={busy} onClick={()=>openTransfer(request,'cancel')}>{transferLabels.cancel}</button>
      </div>}
      {!request.isOwnRequest && queue.transfersEnabled && (request.status==='processing' || request.status==='completed') && <div className="pro-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={()=>void transfer(request,'check')}>{transferActionLabels.check}</button>
        {request.status==='processing' && request.providerStatus===null &&
          <button type="button" className="button secondary" disabled={busy} onClick={()=>openTransfer(request,'retry')}>{transferActionLabels.retry}</button>}
        {request.status==='processing' && request.providerStatus==='otp' && (live
          ? <button type="button" className="button secondary" disabled={busy} onClick={()=>{setDecisionError('');setApproval(request);}}>Enter Paystack approval code</button>
          : <p className="muted">Awaiting OTP approval in Paystack.</p>)}
      </div>}
    </article>)}
    {queue && queue.total>queue.pageSize && <div className="pro-actions">
      <button type="button" className="button secondary" disabled={page===0} onClick={()=>{setQueue(undefined);setPage(value=>value-1);}}>Previous</button>
      <span>Page {page+1} of {Math.ceil(queue.total/queue.pageSize)}</span>
      <button type="button" className="button secondary" disabled={(page+1)*queue.pageSize>=queue.total} onClick={()=>{setQueue(undefined);setPage(value=>value+1);}}>Next</button>
    </div>}
    {selected && <Sheet label={selected.decision==='approved' ? 'Approve payment request' : 'Reject payment request'} close={()=>setSelected(undefined)}>
      <form className="stack payout-sheet" onSubmit={review}>
        <p>{money(selected.request.amountKobo)} · {selected.request.beneficiary} · {selected.request.bank} ••••{selected.request.lastFour}</p>
        <label className="field">{selected.decision==='rejected' ? 'Reason' : 'Finance note (optional)'}
          <textarea name="note" required={selected.decision==='rejected'} minLength={selected.decision==='rejected' ? 5 : undefined} maxLength={500} rows={3} disabled={busy}/>
        </label>
        {decisionError && <p className="danger" role="alert">{decisionError}</p>}
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Confirm decision'}</button>
      </form>
    </Sheet>}
    {transferSelection && <Sheet label={transferLabels[transferSelection.action]} close={()=>setTransferSelection(undefined)}>
      <div className="stack payout-sheet">
        <p>{money(transferSelection.request.amountKobo)} · {transferSelection.request.beneficiary} · {transferSelection.request.bank} ••••{transferSelection.request.lastFour}</p>
        <p className="muted">{live && transferSelection.action==='send' ? 'Paystack will send real funds to this verified account.'
          : live && transferSelection.action==='cancel' ? 'This releases the reserved balance and keeps the decision in the finance history.' : transferPrompts[transferSelection.action]}</p>
        {decisionError && <p className="danger" role="alert">{decisionError}</p>}
        <button type="button" className="button primary" disabled={busy}
          onClick={()=>void transfer(transferSelection.request,transferSelection.action)}>
          {busy ? 'Working…' : transferLabels[transferSelection.action]}
        </button>
      </div>
    </Sheet>}
    {approval && <Sheet label="Approve live transfer" close={()=>setApproval(undefined)}>
      <form className="stack payout-sheet" onSubmit={confirmTransfer}>
        <p>{money(approval.amountKobo)} · {approval.beneficiary} · {approval.bank} ••••{approval.lastFour}</p>
        <label className="field">Paystack approval code
          <input name="otp" autoComplete="one-time-code" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required disabled={busy}/>
        </label>
        {decisionError && <p className="danger" role="alert">{decisionError}</p>}
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Confirm transfer'}</button>
      </form>
    </Sheet>}
    <TicketPaymentReviews/>
  </section>;
}

type TicketReview = {id:string;amountKobo:number;title:string;paidAt:string;status:string};

function TicketPaymentReviews() {
  const {api} = useAccount();
  const [items,setItems] = useState<TicketReview[]>();
  const [busy,setBusy] = useState<string>();
  const [notice,setNotice] = useState('');
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    api<TicketReview[]>('/api/payout-review?view=payments',{signal:controller.signal}).then(setItems).catch(cause=>{
      if (!controller.signal.aborted) setNotice(cause instanceof Error ? cause.message : 'Could not load ticket payment reviews.');
    });
    return ()=>controller.abort();
  },[api,refresh]);

  async function sync(id:string) {
    setBusy(id);setNotice('');
    try {
      const result = await api<{status:string;adjustmentPending?:boolean}>('/api/payout-review',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reconcile-payment',id}),
      });
      setNotice(result.status==='refunded' ? 'Paystack confirmed the refund.' : result.adjustmentPending ? 'Paystack is processing an adjustment.' : 'The payment still needs review.');
      setRefresh(value=>value+1);
    } catch (cause) {setNotice(cause instanceof Error ? cause.message : 'Could not check this payment.');}
    finally {setBusy(undefined);}
  }

  return <section className="stack">
    <h3>Ticket payments under review</h3>
    {notice && <p role="status">{notice}</p>}
    {items?.length===0 && <p className="muted">No ticket payments need review.</p>}
    {items?.map(item=><article className="pro-analytics" key={item.id}>
      <h4>{item.title} · {money(item.amountKobo)}</h4>
      <p className="muted">{date.format(new Date(item.paidAt))} · <code>outsyd-{item.id}</code></p>
      <p>{item.status==='refunded' ? 'Refunded' : 'Check the charge in Paystack. If it needs a refund, process it there and verify the result here.'}</p>
      {item.status!=='refunded' && <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={()=>void sync(item.id)}>
        {busy===item.id ? 'Checking…' : 'Check Paystack'}
      </button>}
    </article>)}
  </section>;
}
