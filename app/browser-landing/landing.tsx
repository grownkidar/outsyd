import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { DocsBrowserLink } from '../docs-browser';
import { LandingFeatures } from './landing-features';
import { LandingTheme, LandingThemeToggle } from './landing-theme';
import styles from './landing.module.css';

function LandingWordmark() {
  return <>
    <img className={`${styles.wordmark} ${styles.wordmarkOnDark}`} src="/assets/outsyd-mark.svg" alt="Outsyd" width="156" height="36"/>
    <img className={`${styles.wordmark} ${styles.wordmarkOnLight}`} src="/assets/outsyd-mark-dark.svg" alt="Outsyd" width="156" height="36"/>
  </>;
}

export function BrowserLanding({ beta }: { beta: boolean }) {
  const action = beta ? 'Try beta' : 'Try now';

  return <LandingTheme className={styles.page}>
    <header className={styles.header}>
      <div className={`${styles.wrap} ${styles.headerInner}`}>
        <LandingWordmark/>
        <nav className={styles.nav} aria-label="Landing page">
          <a href="#features">What’s inside</a>
          <LandingThemeToggle/>
          <Link className={`button secondary ${styles.navAction}`} href={appHomePath}>{action} <ArrowRight size={18} aria-hidden="true"/></Link>
        </nav>
      </div>
    </header>
    <main>
      <section className={`${styles.wrap} ${styles.hero}`} aria-labelledby="landing-title">
        <div className={styles.heroCopy}>
          <h1 id="landing-title">Find your<br/><span>next event.</span></h1>
          <p>Discover what’s on near you, save your favourites, and keep every ticket ready for the door.</p>
          <Link className={`button primary ${styles.heroAction}`} href={appHomePath}>{action} <ArrowRight size={18} aria-hidden="true"/></Link>
          {beta && <p className={styles.paymentNote}>The beta uses test payments.</p>}
        </div>
        <figure className={styles.deviceStage}>
          <div className={styles.laptop}>
            <div className={styles.laptopLid}>
              <span className={styles.laptopCamera} aria-hidden="true"/>
              <img src="/landing/outsyd-desktop.webp" alt="Outsyd Home displayed on a laptop" width="1440" height="900"/>
            </div>
            <div className={styles.laptopBase} aria-hidden="true"/>
          </div>
          <div className={styles.phone}>
            <div className={styles.phoneScreen}>
              <img src="/landing/outsyd-phone.webp" alt="Outsyd Home displayed on a phone" width="390" height="844"/>
            </div>
          </div>
        </figure>
      </section>
      <LandingFeatures/>
    </main>
    <footer className={styles.footer}>
      <div className={`${styles.wrap} ${styles.footerInner}`}>
        <LandingWordmark/>
        <div className={styles.footerLinks}>
          <p>Discover more. Experience more.</p>
          <DocsBrowserLink className={`plain ${styles.docsLink}`}>Docs</DocsBrowserLink>
        </div>
      </div>
    </footer>
  </LandingTheme>;
}
