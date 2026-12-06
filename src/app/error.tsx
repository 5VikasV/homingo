"use client";

import Brand from "@/components/brand";

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="route-message">
      <div className="route-card">
        <Brand compact />
        <span className="eyebrow">NIGHTSHIFT / EXECUTION INTERRUPTED</span>
        <h1>The workspace needs a fresh start.</h1>
        <p>
          An unexpected error interrupted this view. No recovery verdict was
          inferred from it.
        </p>
        <div className="route-actions">
          <button className="button primary" onClick={reset}>
            Try again
          </button>
          <a className="button secondary" href="/workspace">
            Open workspace
          </a>
        </div>
      </div>
    </main>
  );
}
