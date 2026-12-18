'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useCreateWallet, useLinkAccount, usePrivy } from '@privy-io/react-auth';
import { Camera, ChevronDown, ChevronRight, Mail, Pencil, Settings } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { appHomePath } from '@/lib/browser-landing';
import { type Profile } from '@/lib/profile';
import { helpTopics } from '@/lib/help';
import { useAccount } from '../account';
import { Avatar } from '../avatar';
import { PageAccess } from '../page-access';
import { WorkspacePage } from '../workspace-page';
import { ProfileSupportLinks } from '../support-links';
import { DocsBrowserLink } from '../docs-browser';
import { ProfileDetailsForm } from './profile-details-form';
import { OutsydIcon } from '../outsyd-icon';
import { OutsydBrandIcon } from '../outsyd-brand-icon';
import { PageSkeleton } from '../page-skeleton';
import { Sheet } from '../sheet';
import { ProBadge } from '../pro-badge';
import { BetaFeedbackRow } from './beta-feedback-row';
import type { ProBilling } from '@/lib/pro-plans';

export function ProfilePage({beta}:{beta:boolean}) {
  return <WorkspacePage page="profile" title="Profile">
    {beta && <div className="workspace-wordmark profile-beta-wordmark">
      <img src="/assets/outsyd-mark.svg" alt="Outsyd" className="rail-mark-light" width="156" height="36"/>
      <img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" className="rail-mark-dark" width="156" height="36"/>
      <span className="workspace-beta-label">Beta</span>
    </div>}
    <PageAccess page="profile"><SignedProfile beta={beta}/></PageAccess>
  </WorkspacePage>;
}

function maskedEmail(email: string) {
  const [name,domain] = email.split('@');
  return domain ? name.slice(0,1) + '•••@' + domain : 'Verified email';
}

const genderLabels = {
  '':'', male:'Male', female:'Female', nonbinary:'Non-binary', 'prefer-not-to-say':'Prefer not to say',
};
const birthDateFormat = new Intl.DateTimeFormat('en-GB',{
  day:'numeric', month:'long', year:'numeric', timeZone:'UTC',
});

function PersonalDetails({profile}: {profile:Profile}) {
  const fields = [
    ['Full name',profile.fullName],
    ['Username',profile.username ? '@'+profile.username : ''],
    ['Phone number',profile.phone],
    ['City',profile.city],
    ['Address',profile.address],
    ['Date of birth',profile.dateOfBirth ? birthDateFormat.format(new Date(profile.dateOfBirth)) : ''],
    ['Gender',genderLabels[profile.gender]],
    ['Event interests',profile.interests.join(', ')],
  ];
  return <dl className="profile-detail-list">
    {fields.filter(([,value]) => value).map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

type ProStatus = {accountId:string;registered:boolean;active:boolean;paidUntil?:string;badge?:ProBilling['badge'];domain:ProBilling['domain']};

function useProfileProStatus() {
  const {api,accountId} = useAccount();
  const [status,setStatus] = useState<ProStatus>();
  useLayoutEffect(()=>{
    if (!accountId) return;
    const key = 'outsyd:pro-status:'+accountId;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as ProStatus|null;
      if (saved?.accountId===accountId && typeof saved.active==='boolean' && typeof saved.registered==='boolean') setStatus(saved);
    } catch {}
    let controller:AbortController|undefined;
    function load() {
      controller?.abort();
      controller = new AbortController();
      const {signal} = controller;
      api<ProBilling>('/api/pro-billing',{signal}).then(({access,registration,badge,domain})=>{
        if (signal.aborted || !accountId) return;
        const registered = registration.state==='approved';
        const next = {accountId,active:registered && Boolean(access),registered,badge,domain,
          paidUntil:access && access.plan!=='free' ? access.paidUntil : undefined};
        setStatus(next);
        try {sessionStorage.setItem(key,JSON.stringify(next));} catch {}
      }).catch(()=>{ /* Keep the last confirmed status during a failed refresh. */ });
    }
    load();
    window.addEventListener('focus',load);
    return ()=>{controller?.abort();window.removeEventListener('focus',load);};
  },[accountId,api]);
  return status?.accountId===accountId ? status : undefined;
}

function OutsydProRow({state}:{state?:ProStatus}) {
  const [desktopNotice,setDesktopNotice] = useState(false);
  const active = state?.active && (!state.paidUntil || Date.parse(state.paidUntil)>Date.now());
  const suffix = <span>{active ? <span className="profile-pro-active">Active</span>
    : state?.registered && <span className="profile-pro-pick">Pick a plan</span>}
    <ChevronRight size={17} aria-hidden="true"/></span>;
  return <>
    <Link className="settings-row pro-profile-desktop" href="/promoters"><span><OutsydIcon size={19}/> Outsyd Pro</span>
      {suffix}
    </Link>
    <button className="settings-row pro-profile-mobile" type="button" aria-haspopup="dialog" onClick={()=>setDesktopNotice(true)}>
      <span><OutsydIcon size={19}/> Outsyd Pro</span>{suffix}
    </button>
    {desktopNotice && <Sheet label="Open Outsyd on your PC" close={()=>setDesktopNotice(false)}>
      <p>Use a desktop or laptop to access the promoters page.</p>
      <button type="button" className="button secondary" onClick={()=>setDesktopNotice(false)}>Done</button>
    </Sheet>}
  </>;
}

function SignedProfile({beta}:{beta:boolean}) {
  const {user,logout} = usePrivy();
  const pro = useProfileProStatus();
  const {profile,profileLoading,profileError,api,updateProfile,retryProfile} = useAccount();
  const router = useRouter();
  const {createWallet} = useCreateWallet();
  const [expanded,setExpanded] = useState(false);
  const [editing,setEditing] = useState(false);
  const summary = useRef<HTMLElement>(null);
  const personalContent = useRef<HTMLDivElement>(null);
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState('');
  const {linkEmail,linkWallet} = useLinkAccount({
    onSuccess: () => { setStatus('Sign-in method linked.'); setError(''); setBusy(''); },
    onError: (code) => {
      setBusy('');
      if (code === 'exited_link_flow') return;
      setError(code === 'linked_to_another_user'
        ? 'That sign-in method already belongs to another Outsyd account.'
        : 'We couldn’t link that sign-in method. Try again.');
    },
  });

  const linked = user?.linkedAccounts.flatMap((item) =>
    item.type === 'wallet' && item.chainType === 'ethereum' ? [item.address] : []) ?? [];
  const email = user?.email?.address;

  async function perform(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError('');
    setStatus('');
    try { await work(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Try again shortly.');
    } finally { setBusy(''); }
  }

  async function save(value: Profile) {
    await perform('save',async () => {
      const {profile:updated} = await api<{profile:Profile}>('/api/profile',{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),
      });
      updateProfile(updated);
      finishEditing();
      setStatus('Profile saved.');
    });
  }

  function finishEditing() {
    setEditing(false);
    summary.current?.focus();
  }

  function changePhoto(file: File | null) {
    void perform('photo',async () => {
      if (file && file.size > 3*1024*1024) throw new Error('Choose an image smaller than 3 MB.');
      const result = await api<{profile:Profile}>('/api/profile', file ? {method:'POST',body:file} : {method:'DELETE'});
      updateProfile(result.profile);
      setStatus(file ? 'Profile photo updated.' : 'Default profile photo restored.');
    });
  }

  if (profileError) return <div className="profile-panel stack"><p role="alert">{profileError}</p>
    <button className="button secondary" type="button" onClick={retryProfile}>Try again</button></div>;
  if (profileLoading || !profile) return <PageSkeleton variant="profile"/>;

  return <div className="profile-columns">
    <section className="profile-panel stack" aria-labelledby="profile-details">
      <div className="profile-photo">
        <Avatar profile={profile} size={82}/>
        <div>
          <div className="profile-name-heading"><h2 id="profile-details">{profile.fullName.trim().split(/\s+/,1)[0]}</h2>
            {pro?.active && (!pro.paidUntil || Date.parse(pro.paidUntil)>Date.now()) && <ProBadge state={pro.badge} compact/>}
          </div>
          {profile.username && <p className="profile-username">@{profile.username}</p>}
        </div>
      </div>
      <details className="profile-personal" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary ref={summary}>Personal information <ChevronDown size={18} aria-hidden="true"/></summary>
        <div className="profile-personal-content" ref={personalContent}>
          <div className="photo-actions">
            <label className="plain photo-upload"><Camera size={13} aria-hidden="true"/> Change photo
              <input type="file" aria-label="Upload profile photo" accept="image/jpeg,image/png,image/webp"
                disabled={Boolean(busy)} onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) changePhoto(file);
                }}/>
            </label>
            {profile.avatar && <button type="button" className="plain" disabled={Boolean(busy)} onClick={() => changePhoto(null)}>Remove photo</button>}
          </div>
          {editing ? <ProfileDetailsForm initial={profile} busy={busy === 'save'} onSave={save}
            submitLabel="Save profile" cancel={() => { finishEditing(); setError(''); }}/>
            : expanded && <>
              <PersonalDetails profile={profile}/>
              <button className="button secondary profile-edit" type="button" onClick={() => {
                setEditing(true); setStatus(''); setError('');
                requestAnimationFrame(() => personalContent.current?.querySelector<HTMLInputElement>('form input')?.focus());
              }}><Pencil size={17} aria-hidden="true"/> Edit details</button>
            </>}
        </div>
      </details>
      {busy === 'photo' && <p role="status">Updating photo…</p>}
      {error && <p role="alert" className="danger">{error}</p>}
      {status && <p role="status" className="muted">{status}</p>}
    </section>
    <aside className="profile-panel account-links stack" aria-labelledby="linked-heading">
      <h2 id="linked-heading">Linked accounts</h2>
      <div className="account-method"><Mail size={19} aria-hidden="true"/><div><strong>Email</strong>
        <p>{email ? maskedEmail(email) : 'No verified email'}</p></div></div>
      {!email && <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => {
        setBusy('link'); setError(''); setStatus(''); linkEmail();
      }}>Add email</button>}
      <div className="account-method"><OutsydBrandIcon name="payment" size={19}/><div><strong>Ethereum wallets</strong>
        {linked.length ? linked.map((address) => <p key={address}>{address.slice(0,6)}…{address.slice(-4)}</p>) : <p>No linked wallets</p>}
      </div></div>
      <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => {
        setBusy('link'); setError(''); setStatus(''); linkWallet({walletChainType:'ethereum-only'});
      }}>Link a crypto wallet</button>
      {!linked.length && <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() =>
        void perform('wallet',async () => { await createWallet({createAdditional:false}); setStatus('Ticket wallet set up.'); })}>
        {busy === 'wallet' ? 'Setting up…' : 'Set up ticket wallet'}</button>}
      <Link className="settings-row" href="/settings"><span><Settings size={18} aria-hidden="true"/> Settings</span><ChevronRight size={17} aria-hidden="true"/></Link>
      <OutsydProRow state={pro}/>
      {beta && <BetaFeedbackRow/>}
      <ProfileSupportLinks/>
      <details className="profile-faq">
        <summary className="settings-row">FAQ <ChevronRight size={17} aria-hidden="true"/></summary>
        <ul className="profile-faq-links">
          {helpTopics.map(({id,question,path})=><li key={id}><DocsBrowserLink path={path}>{question}</DocsBrowserLink></li>)}
        </ul>
      </details>
      <div className="profile-account-actions">
        <button type="button" className="plain danger-action" disabled={Boolean(busy)} onClick={() =>
          void perform('logout',async () => { await logout(); router.replace(appHomePath); })}>Sign out</button>
      </div>
    </aside>
  </div>;
}
