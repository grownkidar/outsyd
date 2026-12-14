'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CollectibleOffer } from '@/lib/activity';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { PageSkeleton } from '../page-skeleton';

const labels = {pending:'Pending',accepted:'Approved',rejected:'Rejected'};

export function Collectibles() {
  const {offers,loading,error,refresh} = useActivity();
  return <>
    {error && <div className="notice stack"><p role="alert">{error}</p><button className="plain" onClick={refresh}>Try again</button></div>}
    {loading && <PageSkeleton variant="collectibles"/>}
    {!loading && !error && !offers.length && <div className="ticket-empty">
      <p>Collectible offers from events you have tickets for will appear here.</p></div>}
    <ul className="collectible-list">{offers.map((offer)=><li key={offer.id} id={'offer-'+offer.id}><OfferCard offer={offer}/></li>)}</ul>
  </>;
}

function OfferCard({offer}:{offer:CollectibleOffer}) {
  const {profile} = useAccount();
  const {update} = useActivity();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const hasAddress = Boolean(profile?.fullName.trim() && profile?.address.trim());
  async function respond(status:'accepted'|'rejected') {
    setBusy(true);
    setError('');
    try { await update({action:'respond',id:offer.id,status}); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save your response.'); }
    finally { setBusy(false); }
  }
  return <article className="profile-panel collectible-card" data-artwork={Boolean(offer.image_url)}>
    {offer.image_url && <img className="collectible-photo" src={offer.image_url} alt={offer.item_name} loading="lazy" width={640} height={480}/>}
    <div className="stack collectible-copy">
      <div className="collectible-heading">
        <div><h2>{offer.item_name}</h2><p className="muted">{offer.event_title}</p></div>
        <span className="collectible-status" data-status={offer.status}>{labels[offer.status]}</span>
      </div>
      {offer.status === 'pending' && <>
        <p className="muted">Accepting shares your name and delivery address with this event’s promoter.</p>
        {!hasAddress && <Link className="plain" href="/profile">Add a delivery address in Personal information</Link>}
        <div className="ticket-actions">
          <button type="button" className="button primary" disabled={busy || !hasAddress} onClick={()=>respond('accepted')}>Accept</button>
          <button type="button" className="button secondary" disabled={busy} onClick={()=>respond('rejected')}>Reject</button>
        </div>
      </>}
      {error && <p className="danger" role="alert">{error}</p>}
    </div>
  </article>;
}
