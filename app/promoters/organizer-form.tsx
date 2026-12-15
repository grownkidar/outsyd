'use client';

import Link from 'next/link';
import { useAccount } from '../account';
import { organizerSchema,promoterCategoryLabel,type Organizer } from '@/lib/organizer';
import { supportEmailHref } from '@/lib/help';

export function OrganizerFields({details,defaultName}:{details:Partial<Organizer>|null;defaultName?:string}) {
  return <>
    <label className="field">Promoter name<input name="name" required minLength={2} maxLength={100} defaultValue={details?.name ?? defaultName}/></label>
    <label className="field">Promoter type<select name="category" defaultValue={details?.category ?? 'Individual organizer'}>
      {organizerSchema.shape.category.options.map(option=><option key={option} value={option}>{promoterCategoryLabel(option)}</option>)}
    </select></label>
    <label className="field pro-wide">Describe your events<textarea name="description" required minLength={10} maxLength={500} rows={4} defaultValue={details?.description}/></label>
    <label className="field">Promoter email<input name="contact" type="email" placeholder="Optional" defaultValue={details?.contact}/></label>
    <label className="field">Social profile<input name="social" type="url" pattern="https?://.+" placeholder="Optional" defaultValue={details?.social}/></label>
    <label className="field">Website<input name="website" type="url" pattern="https?://.+" placeholder="Optional" defaultValue={details?.website}/></label>
    <label className="field">Event authorization link<input name="evidence" type="url" pattern="https?://.+" placeholder="If requested" defaultValue={details?.evidence}/></label>
  </>;
}

export function OrganizerForm({details,busy,submit}:{details:Organizer|null;busy:boolean;submit:(data:Organizer)=>void}) {
  const {profile} = useAccount();
  return <form className="profile-panel pro-panel pro-form" onSubmit={event=>{
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const parsed = organizerSchema.safeParse(Object.fromEntries(values));
    if (parsed.success) submit(parsed.data);
  }}>
    <div className="pro-wide stack">
      <h2>Register as a promoter</h2>
      <p>Create events using your existing Outsyd account. You can register under your own name.</p>
      <p className="muted">{profile?.fullName} {profile?.city && '· '+profile.city} <Link className="plain" href="/profile">Edit profile</Link></p>
    </div>
    <OrganizerFields details={details} defaultName={profile?.fullName}/>
    <details className="profile-panel pro-wide stack">
      <summary>Promoter responsibilities and privacy</summary>
      <p>Only list events you have permission to organize. Keep event, venue and ticket details accurate and tell attendees about material changes.</p>
      <p>Outsyd uses your existing profile and these details to set up your promoter account. Your public promoter details appear on event listings. Contact details and evidence links stay private.</p>
      <p>Share only evidence you’re authorized to provide. For questions about registration or how Outsyd handles your information, <a className="plain" href={supportEmailHref}>contact support</a>.</p>
    </details>
    <label className="choice pro-wide"><input type="checkbox" required/> I confirm my details are accurate and I’ll only list events I’m authorized to organize.</label>
    <button className="button primary pro-wide" disabled={busy} type="submit">{busy ? 'Registering…' : 'Register as a promoter'}</button>
  </form>;
}
