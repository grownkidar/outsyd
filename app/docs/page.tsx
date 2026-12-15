import Link from 'next/link';
import { DocsBrowserAction } from '../docs-browser';

export default function DocsPage() {
  return <main className="wrap support-page stack">
    <section className="profile-panel stack">
      <h1>Open Outsyd Docs?</h1>
      <p>The help page opens in your browser.</p>
      <div className="ticket-actions">
        <Link className="button secondary" href="/">Back to Outsyd</Link>
        <DocsBrowserAction/>
      </div>
    </section>
  </main>;
}
