'use client';

import { useEffect, useState } from 'react';
import type { Shipment } from '@/lib/activity';
import { useAccount } from '../account';
import { useActivity } from '../activity';

export function Fulfillment() {
  const {api} = useAccount();
  const {loading,canFulfill,error:activityError} = useActivity();
  const [items,setItems] = useState<Shipment[] | null>(null);
  const [error,setError] = useState('');
  useEffect(()=>{
    if (!canFulfill) return;
    const controller = new AbortController();
    api<{shipments:Shipment[]}>('/api/activity?view=fulfillment',{signal:controller.signal}).then((data)=>{
      if (!controller.signal.aborted) setItems(data.shipments);
    }).catch((cause:unknown)=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load fulfillment.');
    });
    return ()=>controller.abort();
  },[api,canFulfill]);
  if (error || activityError) return <p role="alert" className="notice">{error || activityError}</p>;
  if (!loading && !canFulfill) return <p className="notice">Collectible fulfillment is available to the promoters assigned to an offer.</p>;
  if (!items) return <p role="status" className="notice">Loading shipments…</p>;
  return items.length ? <ul className="collectible-list">{items.map((item)=><li className="profile-panel stack" key={item.id}>
    <h2>{item.item_name}</h2><p className="muted">{item.event_title} · Accepted <time dateTime={item.responded_at}>{new Intl.DateTimeFormat('en-NG',{
      dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Lagos',
    }).format(new Date(item.responded_at))}</time></p>
    <address><strong>{item.shipping_name}</strong><br/>{item.shipping_address}<br/>{item.shipping_city}</address>
  </li>)}</ul> : <p className="notice">Approved shipments will appear here.</p>;
}
