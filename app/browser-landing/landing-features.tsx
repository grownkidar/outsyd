'use client';

import { useState, type KeyboardEvent } from 'react';
import { OutsydNavigationIcon } from '../outsyd-navigation-icon';
import { VenueIcon } from '../venue-icon';
import styles from './landing.module.css';

const tabs = [
  { id: 'discover', label: 'Discover' },
  { id: 'saved', label: 'Saved' },
  { id: 'tickets', label: 'Tickets' },
] as const;

type Feature = (typeof tabs)[number]['id'];

const events = [
  { category: 'Nightlife', name: 'Night Shift', city: 'Lagos', image: 'nightlife.jpg' },
  { category: 'Fitness', name: 'The Sunday Run Club', city: 'Abuja', image: 'workout.jpg' },
  { category: 'Tech', name: 'The Makers’ Meetup', city: 'Port Harcourt', image: 'tech.jpg' },
] as const;

export function LandingFeatures() {
  const [feature,setFeature] = useState<Feature>('discover');
  const [eventIndex,setEventIndex] = useState(0);
  const [saved,setSaved] = useState(false);
  const [saveMessage,setSaveMessage] = useState('');
  const [showCode,setShowCode] = useState(false);
  const event = events[eventIndex];

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const id = tabs[next].id;
    setFeature(id);
    document.getElementById(`landing-tab-${id}`)?.focus();
  }

  return <section className={`${styles.wrap} ${styles.features}`} id="features" aria-labelledby="landing-features-title">
    <h2 id="landing-features-title">What’s inside Outsyd</h2>
    <div className={styles.featureTabs} role="tablist" aria-label="Explore Outsyd">
      {tabs.map(({id,label}, index)=><button key={id} type="button" role="tab" id={`landing-tab-${id}`}
        aria-controls={`landing-demo-${id}`} aria-selected={id===feature} tabIndex={id===feature ? 0 : -1}
        onClick={()=>setFeature(id)} onKeyDown={event=>moveTab(event,index)}>
        <OutsydNavigationIcon name={id} size={18}/>{label}
      </button>)}
    </div>

    <section className={styles.demo} id="landing-demo-discover" role="tabpanel" aria-labelledby="landing-tab-discover" hidden={feature!=='discover'}>
      <div className={styles.demoCopy}>
        <h3>Discover events</h3>
        <p>See what’s on near you. Try a category to explore the sample events.</p>
        <div className={styles.filters} role="group" aria-label="Event categories">
          {events.map(({category},index)=><button key={category} type="button" className="button secondary"
            aria-pressed={eventIndex===index} onClick={()=>setEventIndex(index)}>{category}</button>)}
        </div>
        <span className="visually-hidden" role="status">{event.name} · {event.city}</span>
      </div>
      <div className={styles.demoArtwork}>
        <div className={styles.flyerStack}>
          <figure key={event.category} className={`${styles.eventCard} ${styles.flyer}`}>
            <img src={`/assets/${event.image}`} alt="" width="560" height="315" loading="lazy"/>
            <figcaption><span>{event.category}</span><strong>{event.name}</strong><small><VenueIcon size={13}/>{event.city}</small></figcaption>
          </figure>
        </div>
      </div>
    </section>

    <section className={styles.demo} id="landing-demo-saved" role="tabpanel" aria-labelledby="landing-tab-saved" hidden={feature!=='saved'}>
      <div className={styles.demoCopy}>
        <h3>Save plans</h3>
        <p>Bookmark an event and find it in Saved when you’re ready to make plans.</p>
        <button type="button" className="button secondary" aria-pressed={saved} onClick={()=>{
          setSaved(!saved);
          setSaveMessage(saved ? 'Removed from Saved.' : 'Added to Saved.');
        }}><OutsydNavigationIcon name="saved" size={18}/>{saved ? 'Remove from Saved' : 'Save event'}</button>
        <p className={styles.status} role="status">{saveMessage}</p>
      </div>
      <div className={styles.demoArtwork}>
        <figure className={`${styles.eventCard} ${styles.savedCard}`} data-saved={saved}>
          <img src="/assets/culture.jpg" alt="" width="560" height="315" loading="lazy"/>
          <figcaption><strong>Gallery Walk at Dusk</strong><small><VenueIcon size={13}/>Lagos</small></figcaption>
          <span className={styles.bookmarkArt} aria-hidden="true"><OutsydNavigationIcon name="saved" size={25}/></span>
        </figure>
      </div>
    </section>

    <section className={styles.demo} id="landing-demo-tickets" role="tabpanel" aria-labelledby="landing-tab-tickets" hidden={feature!=='tickets'}>
      <div className={styles.demoCopy}>
        <h3>Open your tickets</h3>
        <p>Find your pass in My tickets and show its QR code at the door.</p>
        <button type="button" className="button secondary" aria-expanded={showCode} aria-controls="landing-sample-qr" onClick={()=>setShowCode(!showCode)}>
          <OutsydNavigationIcon name="tickets" size={18}/>{showCode ? 'Hide sample QR' : 'Show sample QR'}
        </button>
      </div>
      <div className={styles.demoArtwork}>
        <div className={styles.ticketArt}>
          <div className={styles.ticketMain}><small>Sample ticket</small><strong>Lagos After Dark</strong><span>Victoria Island, Lagos</span></div>
          <div className={styles.ticketStub}>
            <span>Regular</span>
            <div className={styles.ticketCode} id="landing-sample-qr" hidden={!showCode}>
              <img src="/landing/sample-qr.png" alt="Sample QR code" width="84" height="84" loading="lazy"/>
            </div>
          </div>
        </div>
      </div>
    </section>
  </section>;
}
