'use client';

import { useEffect,useRef,useState,type FormEvent } from 'react';
import { money } from '@/lib/catalog';
import { formatEarningsTotal } from '@/lib/earnings';
import { livePayoutStatusLabels,payoutAmountKobo,payoutStatusLabels,type PayoutBank,type PayoutWorkspace } from '@/lib/payouts';
import { useAccount } from '../account';
import { Sheet } from '../sheet';

const payoutDate = new Intl.DateTimeFormat('en-NG',{dateStyle:'medium',timeZone:'Africa/Lagos'});

function BankSheet({close,saved,live}:{close:()=>void;saved:()=>void;live:boolean}) {
  const {api} = useAccount();
  const [banks,setBanks] = useState<PayoutBank[]>();
  const [retry,setRetry] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    const controller = new AbortController();
    api<PayoutBank[]>('/api/payouts?view=banks',{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) setBanks(result);
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load supported banks.');
    });
    return ()=>controller.abort();
  },[api,retry]);

  async function verify(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);setError('');
    try {
      await api('/api/payouts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:'destination',bank:fields.get('bank'),accountNumber:String(fields.get('account') ?? '').trim(),
      })});
      saved();
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not verify the bank account.');}
    finally {setBusy(false);}
  }

  return <Sheet label={live ? 'Verify a bank account' : 'Verify a test bank account'} close={close}>
    <div className="stack payout-sheet">
      <p className="muted">{live ? 'Your verified legal name, Outsyd profile name and bank account name must match.'
        : 'Use a test account. The account holder name must match the full name in your Outsyd profile.'}</p>
      {!banks && !error && <p role="status">Loading banks…</p>}
      {banks?.length===0 && <p role="status">There are no supported banks available right now.</p>}
      {banks && banks.length>0 && <form className="stack" onSubmit={verify}>
        <label className="field">Bank<select name="bank" required defaultValue="" disabled={busy}><option value="">Choose a bank</option>
          {banks.map(bank=><option key={bank.code} value={bank.code}>{bank.name}</option>)}
        </select></label>
        <label className="field">10-digit account number<input name="account" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} required disabled={busy}/></label>
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify bank account'}</button>
      </form>}
      {error && <p className="danger" role="alert">{error}</p>}
      {!banks && error && <button type="button" className="button secondary" onClick={()=>{setError('');setRetry(value=>value+1);}}>Retry</button>}
    </div>
  </Sheet>;
}

function RequestSheet({workspace,submit,close}:{workspace:PayoutWorkspace;submit:(amount:number)=>Promise<void>;close:()=>void}) {
  const [amount,setAmount] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const available = BigInt(workspace.availableKobo);
  const parsed = payoutAmountKobo(amount);
  const minimum = money(workspace.minimumKobo);
  const amountError = !amount.trim() ? '' : parsed===null ? 'Enter a valid naira amount.'
    : parsed<workspace.minimumKobo ? `Enter ${minimum} or more.`
    : BigInt(parsed)>available ? 'Enter an amount within your available balance.' : '';
  const valid = parsed!==null && !amountError;
  const destination = workspace.destination;
  const live = workspace.domain==='live';
  if (!destination) return null;

  async function confirm(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !valid || parsed===null) return;
    setBusy(true);setError('');
    try {await submit(parsed);}
    catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not submit this request.');}
    finally {setBusy(false);}
  }

  return <Sheet label={live ? 'Request payment' : 'Request test payment'} close={close}>
    <form className="stack payout-sheet" onSubmit={confirm}>
      <dl className="profile-detail-list">
        <div><dt>{live ? 'Available balance' : 'Available test balance'}</dt><dd>{formatEarningsTotal(workspace.availableKobo)}</dd></div>
        <div><dt>Bank account</dt><dd>{destination.beneficiary} · {destination.bank} ••••{destination.lastFour}</dd></div>
        {!live && <div><dt>Test transfer fee</dt><dd>{money(workspace.feeKobo)}</dd></div>}
        <div><dt>{live ? 'Requested amount' : 'Expected amount received in this test'}</dt><dd>{valid && parsed!==null ? money(parsed-workspace.feeKobo) : '—'}</dd></div>
      </dl>
      <label className="field">Withdrawal amount (₦)<input type="text" inputMode="decimal" maxLength={11} required value={amount}
        onChange={event=>setAmount(event.target.value)} disabled={busy} aria-invalid={Boolean(amountError)}
        aria-describedby={amountError ? 'payout-minimum payout-amount-error' : 'payout-minimum'}/>
      </label>
      <p className="muted" id="payout-minimum">{live ? `Minimum withdrawal ${minimum}. Finance reviews each request.`
        : `Minimum test withdrawal ${minimum}. Approval is a simulation.`}</p>
      {amountError && <p className="danger" id="payout-amount-error">{amountError}</p>}
      {error && <p role="alert" className="danger">{error}</p>}
      <button type="submit" className="button primary" disabled={busy || !valid}>{busy ? 'Submitting…' : 'Confirm Payment Request'}</button>
    </form>
  </Sheet>;
}

export function PromoterPayouts({reconciliationVersion=0}:{reconciliationVersion?:number}) {
  const {api} = useAccount();
  const [workspace,setWorkspace] = useState<PayoutWorkspace>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [refresh,setRefresh] = useState(0);
  const [sheet,setSheet] = useState<'bank'|'request'>();
  const submission = useRef<{destination:string;amount:number;id:string}|null>(null);
  useEffect(()=>{
    const controller = new AbortController();
    api<PayoutWorkspace>('/api/payouts',{signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted) {setWorkspace(result);setError('');}
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load payouts.');
    }).finally(()=>{
      if (!controller.signal.aborted) setLoading(false);
    });
    return ()=>controller.abort();
  },[api,refresh,reconciliationVersion]);

  const destination = workspace?.destination;
  const live = workspace?.domain==='live';
  const labels = live ? livePayoutStatusLabels : payoutStatusLabels;
  const available = BigInt(workspace?.availableKobo ?? 0);
  const disabledReason = loading ? 'Checking available funds…'
    : !workspace || error ? 'Payout information is unavailable.'
    : live && !workspace.identityReady ? 'Contact Outsyd to verify your legal name for live payouts.'
    : !destination ? (live ? 'Add a verified bank account.' : 'Add a verified test bank account.')
    : workspace.transfersEnabled && !destination.transferReady ? 'Verify your bank account again.'
    : available===0n ? 'There are no settled earnings available.'
    : available<BigInt(workspace.minimumKobo) ? `The available balance is below ${money(workspace.minimumKobo)}.` : '';

  function refreshed(text:string) {
    setLoading(true);setSheet(undefined);setMessage(text);setRefresh(value=>value+1);
  }

  async function submit(amount:number) {
    if (!destination) return;
    const previous = submission.current;
    const request = previous?.amount===amount && previous.destination===destination.id
      ? previous : {destination:destination.id,amount,id:crypto.randomUUID()};
    submission.current=request;
    try {
      await api('/api/payouts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:'request',id:request.id,destination:request.destination,amountKobo:amount,
      })});
    } catch (cause) {
      setLoading(true);
      setRefresh(value=>value+1);
      throw cause;
    }
    submission.current=null;
    refreshed(live ? 'Payment requested. Check Payout History for the finance review decision.'
      : 'Your test payment request has been received. Follow its progress in Payout History.');
  }

  return <section className="pro-panel earnings-payout-panel" aria-labelledby="test-payout-heading">
    <div className="pro-heading"><h3 id="test-payout-heading">{live ? 'Live payouts' : 'Test payouts'}</h3>
      <div className="pro-actions">
        {workspace && (!live || workspace.identityReady) && <button type="button" className="button secondary" onClick={()=>setSheet('bank')}>
          {!destination ? 'Add bank account' : workspace.transfersEnabled && !destination.transferReady ? 'Verify bank account again' : 'Change bank account'}
        </button>}
        <button type="button" className="button primary" disabled={Boolean(disabledReason)} onClick={()=>setSheet('request')}>Request Payment</button>
      </div>
    </div>
    {!workspace && !error && <p role="status" className="muted">Loading payout information…</p>}
    {error && <div role="alert" className="pro-billing-message"><p>{error}</p><button type="button" className="plain" onClick={()=>{
      setLoading(true);setError('');setRefresh(value=>value+1);
    }}>Retry</button></div>}
    {workspace && <>
      <div className="pro-actions"><span>{live ? 'Available balance' : 'Available test balance'} {formatEarningsTotal(workspace.availableKobo)}</span>
        <span className="muted">{live ? 'Reserved for requests' : 'Reserved for test requests'} {formatEarningsTotal(workspace.reservedKobo)}</span>
        {workspace.transfersEnabled && <span className="muted">{live ? 'Paid out' : 'Sent in test transfers'} {formatEarningsTotal(workspace.paidKobo)}</span>}
      </div>
      <p className="muted">{live ? 'Minimum withdrawal' : 'Minimum test withdrawal'} {money(workspace.minimumKobo)}</p>
      {destination && <p className="muted">{destination.beneficiary} · {destination.bank} ••••{destination.lastFour}</p>}
      {disabledReason && <p className="muted">{disabledReason}</p>}
      {message && <p role="status">{message}</p>}
      <h4>Payout History</h4>
      {workspace.requests.length===0 ? <p className="muted">{live ? 'No payment requests yet.' : 'No test payment requests yet.'}</p> :
        <div className="pro-table" role="region" aria-label="Payout history" tabIndex={0}>
          <table><thead><tr><th scope="col">Requested</th><th scope="col">Reference</th><th scope="col">Amount</th>
            {!live && <><th scope="col">Test fee</th><th scope="col">Expected in test</th></>}<th scope="col">Destination</th><th scope="col">Status</th></tr></thead>
            <tbody>{workspace.requests.map(request=><tr key={request.id}>
              <td><time dateTime={request.createdAt}>{payoutDate.format(new Date(request.createdAt))}</time></td>
              <th scope="row"><span title={request.reference ?? request.id}>{request.id.slice(0,8)}</span></th><td>{money(request.amountKobo)}</td>
              {!live && <><td>{money(workspace.feeKobo)}</td><td>{money(request.amountKobo-workspace.feeKobo)}</td></>}
              <td>{request.bank} ••••{request.lastFour}</td><td>{labels[request.status]}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </>}
    {sheet==='bank' && <BankSheet live={live} close={()=>setSheet(undefined)} saved={()=>refreshed(live ? 'Bank account verified.' : 'Test bank account verified.')}/>}
    {sheet==='request' && workspace && <RequestSheet workspace={workspace} close={()=>setSheet(undefined)} submit={submit}/>}
  </section>;
}
