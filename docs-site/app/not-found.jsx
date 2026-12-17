import Link from 'next/link';

export default function MissingPage() {
  return <div className="docs-message"><h1>Page unavailable</h1>
    <p>This article is unavailable. Browse the documentation for a published article.</p>
    <Link href="/" className="docs-primary" prefetch={false}>Back to Docs</Link>
  </div>;
}
