import Brand from "@/components/brand";

export default function NotFound() {
  return (
    <main className="route-message">
      <div className="route-card">
        <Brand compact />
        <span className="eyebrow">NIGHTSHIFT / 404</span>
        <h1>This route is off the map.</h1>
        <p>Return to the workspace to start a lab or inspect an incident.</p>
        <div className="route-actions">
          <a className="button primary" href="/workspace">
            Open workspace
          </a>
          <a className="button secondary" href="/">
            Back to home
          </a>
        </div>
      </div>
    </main>
  );
}
