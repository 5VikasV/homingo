export default function NotFound() {
  return (
    <main className="route-message">
      <span className="eyebrow">NIGHTSHIFT / 404</span>
      <h1>This route is off the map.</h1>
      <p>Return to the workspace to start a lab or inspect an incident.</p>
      <a className="button primary" href="/">
        Open workspace
      </a>
    </main>
  );
}
