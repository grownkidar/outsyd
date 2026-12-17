'use client';

export default function DocsError({reset}) {
  return <div className="docs-message"><h1>Documentation temporarily unavailable</h1>
    <p>Try loading this page again in a moment.</p><button type="button" className="docs-primary" onClick={reset}>Try again</button>
  </div>;
}
