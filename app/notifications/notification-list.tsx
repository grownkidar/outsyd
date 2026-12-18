'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { captureDeviceAlerts } from '../device-notifications';
import { OutsydBrandIcon } from '../outsyd-brand-icon';
import { OutsydIcon } from '../outsyd-icon';
import { PageSkeleton } from '../page-skeleton';
import { SnapchatLink } from './snapchat-link';

const icons = {event:'event',ended:'event',payment:'payment',ticket:'ticket'} as const;
const dateFormat = new Intl.DateTimeFormat('en-NG',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Africa/Lagos'});

export function NotificationList({compact = false,close}:{compact?:boolean;close?:()=>void}) {
  const {accountId} = useAccount();
  const {notifications,unread,loading,error,refresh,update} = useActivity();
  const [saving,setSaving] = useState(false);
  const [saveError,setSaveError] = useState('');
  async function markRead() {
    setSaving(true);
    setSaveError('');
    const dismissAlerts = captureDeviceAlerts(accountId).catch(()=>undefined);
    try {
      await update({action:'read'});
      void dismissAlerts.then(dismiss=>dismiss?.()).catch(()=>{});
    }
    catch (cause) { setSaveError(cause instanceof Error ? cause.message : 'Could not mark notifications read.'); }
    finally { setSaving(false); }
  }
  return <div className="notification-feed">
    {unread > 0 && <button type="button" className="plain notification-clear" disabled={saving} onClick={markRead}>
      {saving ? 'Updating…' : 'Mark all as read'}</button>}
    {saveError && <p className="danger" role="alert">{saveError}</p>}
    {error && <div className="notice stack"><p role="alert">{error}</p><button className="plain" onClick={refresh}>Try again</button></div>}
    {loading && <PageSkeleton variant="notifications"/>}
    {!loading && !error && notifications.length === 0 && <div className="ticket-empty"><OutsydIcon size={24}/><p>You’re all caught up.</p></div>}
    <ul className="notification-list">
      {notifications.slice(0,compact ? 5 : undefined).map((notice)=>{
        return <li key={notice.id}><Link href={notice.href} onClick={close} className="notification-item" data-kind={notice.kind} data-unread={notice.unread}>
          <span className="activity-icon">{notice.kind==='collectible' || notice.kind==='broadcast'
            ? <OutsydIcon size={19}/> : <OutsydBrandIcon name={icons[notice.kind]} size={19}/>}</span>
          <span><strong>{notice.title}</strong><span>{notice.detail}</span><time dateTime={notice.date}>{dateFormat.format(new Date(notice.date))}</time></span>
          {notice.unread && <i className="status-dot" aria-label="Unread"/>}
        </Link>{notice.takeSnap && <SnapchatLink eventHref={notice.href}/>}</li>;
      })}
    </ul>
  </div>;
}
