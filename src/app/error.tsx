"use client";

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="route-message">
      <span className="eyebrow">NIGHTSHIFT / EXECUTION INTERRUPTED</span>
      <h1>The workspace needs a fresh start.</h1>
      <p>
        An unexpected error interrupted this view. No recovery verdict was
        inferred from it.
      </p>
      <button className="button primary" onClick={reset}>
        Try again
      </button>
      <a className="button secondary" href="/">
        Open workspace
      </a>
    </main>
  );
}
