import Link from "next/link";
import { notFound } from "next/navigation";
import Brand from "@/components/brand";
import { aiStore } from "@/server/ai-repair/runtime";
import { digest, publicAiRun } from "@/server/ai-repair/service";
import { LEGACY_SOURCE_RUNTIME_VERSION } from "@/server/ai-repair/executor";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "NIGHTSHIFT — Published repair evidence",
  robots: { index: false, follow: false },
};
export default async function SharedProof({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound();
  let record;
  try {
    record = await aiStore.shared(digest(token));
  } catch {
    notFound();
  }
  const run = publicAiRun(record),
    candidate = run.candidates.at(-1),
    proof = run.finalVerification;
  return (
    <main className="route-message" style={{ maxWidth: 1000 }}>
      <div className="route-card">
        <Link href="/">
          <Brand />
        </Link>
        <p className="ns-label">PUBLISHED REPAIR EVIDENCE · READ ONLY</p>
        <h1>
          {run.contractId === "custom-json"
            ? "A repair checked against supplied examples."
            : "A generated repair. An independent check."}
        </h1>
        <p>
          {proof?.testsPassed} checks passed against a committed final corpus.{" "}
          {run.scope}
        </p>
        <p>
          Runtime: {proof?.execution.receipt.runtimeVersion}. Seed and exact
          fixtures are included in the Repair Passport. These finite controlled
          checks do not prove safety in every production environment.
        </p>
        {proof?.execution.receipt.runtimeVersion ===
          LEGACY_SOURCE_RUNTIME_VERSION && (
          <p role="note">
            Archived runtime v1 evidence. This run predates concurrent payment
            execution and stricter payment response ownership checks. Run a
            fresh investigation for current verification.
          </p>
        )}
        <p>
          <strong>Executed source SHA-256</strong>
          <br />
          <code style={{ overflowWrap: "anywhere", fontSize: 16 }}>
            {proof?.installedSourceHash}
          </code>
        </p>
        <p>
          <strong>Final corpus SHA-256</strong>
          <br />
          <code style={{ overflowWrap: "anywhere", fontSize: 16 }}>
            {proof?.fixtureHash}
          </code>
        </p>
        <p>
          Provider: {proof?.provider}. Sandbox: {proof?.sandboxId}.{" "}
          {run.modelAttempts.filter((a) => a.responseId).length} recorded model
          responses.
        </p>
        <details>
          <summary>Inspect the candidate source</summary>
          <pre
            style={{
              fontSize: 16,
              maxHeight: 480,
              overflow: "auto",
              whiteSpace: "pre-wrap",
            }}
          >
            {candidate?.source}
          </pre>
        </details>
        <div className="route-actions">
          <a
            className="ns-btn ns-btn-primary"
            href={`/api/ai-runs/shared/${token}/passport`}
          >
            Download Repair Passport
          </a>
          <Link className="ns-btn ns-btn-secondary" href="/workspace?view=ai">
            Open AI Repair
          </Link>
        </div>
      </div>
    </main>
  );
}
