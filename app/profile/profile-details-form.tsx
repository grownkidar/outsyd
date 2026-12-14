'use client';

import { useState, type FormEvent } from 'react';
import { eventInterests, latestBirthDate, type Profile } from '@/lib/profile';

export function ProfileDetailsForm({initial,busy,submitLabel,onSave,cancel}: {
  initial: Profile; busy:boolean; submitLabel:string; onSave:(value:Profile) => Promise<void>; cancel?:()=>void;
}) {
  const [draft,setDraft] = useState(initial);
  function field<K extends keyof Profile>(key: K, value: Profile[K]) {
    setDraft((old) => ({...old,[key]:value}));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) void onSave(draft);
  }

  return <form className="profile-form" onSubmit={submit}>
    <label className="field">Full name<input autoComplete="name" value={draft.fullName} onChange={(e) => field('fullName',e.target.value)} required minLength={2} maxLength={120}/></label>
    <label className="field">Username<input autoComplete="username" autoCapitalize="none" spellCheck={false} value={draft.username}
      onChange={(e) => field('username',e.target.value)} required pattern="[A-Za-z0-9_]{3,24}" maxLength={24}
      aria-describedby="username-hint"/><small id="username-hint">3–24 letters, numbers or underscores.</small></label>
    <label className="field">Phone number<input type="tel" autoComplete="tel" placeholder="+234 800 000 0000" value={draft.phone} onChange={(e) => field('phone',e.target.value)} required maxLength={28}/></label>
    <label className="field">City<input autoComplete="address-level2" value={draft.city} onChange={(e) => field('city',e.target.value)} required maxLength={100}/></label>
    <label className="field">Address<input autoComplete="street-address" value={draft.address} onChange={(e) => field('address',e.target.value)} required maxLength={240}/></label>
    <label className="field">Date of birth<input type="date" autoComplete="bday" min="1900-01-01"
      max={latestBirthDate()} value={draft.dateOfBirth ?? ''} onChange={(e) => field('dateOfBirth',e.target.value || null)} required/></label>
    <label className="field">Gender<select value={draft.gender === 'prefer-not-to-say' ? '' : draft.gender}
      onChange={(e) => field('gender',e.target.value as Profile['gender'])} required>
      <option value="">Select</option><option value="male">Male</option><option value="female">Female</option>
      <option value="nonbinary">Non-binary</option>
    </select></label>
    <fieldset className="profile-interests">
      <legend>Event interests <span className="muted">(optional)</span></legend>
      {eventInterests.map((item) => <label key={item}>
        <input type="checkbox" checked={draft.interests.includes(item)} onChange={(event) =>
          field('interests',event.target.checked ? [...draft.interests,item] : draft.interests.filter((interest) => interest !== item))}/>{item}
      </label>)}
    </fieldset>
    <div className="profile-form-actions">
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      {cancel && <button type="button" className="button secondary" disabled={busy} onClick={cancel}>Cancel</button>}
    </div>
  </form>;
}
