"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowDownToLine,
  Blocks,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  CreditCard,
  Database,
  FileCheck2,
  FileText,
  Fingerprint,
  FlaskConical,
  GitBranch,
  Globe2,
  History,
  Layers,
  LoaderCircle,
  Play,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Shuffle,
  Square,
  Terminal,
  TriangleAlert,
  X,
} from "lucide-react";
import Brand from "@/components/brand";
import {
  useIncidentSession,
  incidentRuntime,
  type IncidentSession,
  type SessionPhase,
} from "@/hooks/useIncidentSession";
import {
  createRegressionArtifact,
  policyFor,
  policySource,
} from "@/lib/verification";
import type { ReplayResult, StressCell } from "@/lib/verification/types";
import type { ScenarioId } from "@/lib/types";
import StressMap from "./stress-map";
import FailureWitnessView from "./failure-witness";
import Dialog from "./dialog";
import ConnectedInvestigationPanel from "./connected-investigation";
import ExecutionLab from "./execution-lab";
import ExecutionInspector from "./execution-inspector";
import ParadoxWorkspace from "./paradox-workspace";
import styles from "./workspace.module.css";

const phaseLabels: Record<SessionPhase, string> = {
  ready: "Ready to investigate",
  incident: "Failure detected",
  candidate: "Initial checks passed",
  challenging: "Stress test running",
  reducing: "Reducing the failure",
  counterexample: "Hidden failure found",
  strengthening: "Verifying stronger repair",
  verified: "Recovery verified",
  cancelled: "Run paused",
  error: "Investigation interrupted",
};
const story = {
  payments: {
    name: "Payment retries",
    short: "Checkout",
    description:
      "A gateway loses its reply after taking a payment. Checkout retries, and a customer is charged again.",
    invariant: "One order should mean one charge.",
    request: "Checkout request",
    system: "Payment ledger",
    problem:
      "The payment completed, but its acknowledgement did not. Changing the payment identity during a retry creates another charge.",
    change: "Preserve the customer and order identity across attempts.",
    outcome: "Every order needs its own payment, even when a response is lost.",
  },
  cache: {
    name: "Customer pricing",
    short: "Pricing",
    description:
      "A shared cache returns a successful response with a different customer's price. The error hides behind HTTP 200.",
    invariant: "A customer's price should stay their own.",
    request: "Price request",
    system: "Customer catalog",
    problem:
      "The cache address leaves out customer, currency, or price-version information. A successful response can still belong to someone else.",
    change:
      "Include the full customer, currency, product, and price-version identity.",
    outcome:
      "Every returned price must match the customer's authoritative catalog.",
  },
};
const currency = (amount: number, code = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 2,
  }).format(amount / 100);
function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const escapeHTML = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
function activeResult(session: IncidentSession) {
  if (session.phase === "counterexample" && session.witnesses[0])
    return session.witnesses[0].before;
  return (
    session.verification ??
    session.candidate ??
    session.incident ??
    session.healthy
  );
}
function savedSource(
  session: IncidentSession | null,
  id: "broken" | "candidate" | "strengthened",
) {
  if (!session) return "// Preparing the reference policy.";
  return (
    session.sourceSnapshots?.[id] ??
    "// The source snapshot is unavailable for this archived incident. Start a fresh incident to inspect the current source."
  );
}
function reportHTML(session: IncidentSession) {
  const result = activeResult(session);
  const campaign = session.strengthenedCampaign ?? session.candidateCampaign;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NIGHTSHIFT incident receipt</title><style>body{font:17px/1.7 system-ui,sans-serif;color:#182334;max-width:950px;padding:40px 24px;margin:auto}h1{font-size:44px;letter-spacing:-2px}h2{margin-top:34px}small{color:#677385}code,pre{font:14px/1.7 monospace;overflow-wrap:anywhere}pre{white-space:pre-wrap;background:#f4f7fb;padding:20px;border-radius:12px}li{padding:8px 0}.brand{font-size:22px;font-weight:800;color:#0874e8}.passed{color:#0874e8}.failed{color:#cc5148}</style></head><body><span class="brand">NIGHTSHIFT</span><h1>The recovery receipt.</h1><p>${escapeHTML(story[session.scenario].name)} · ${escapeHTML(phaseLabels[session.phase])}</p><small>Incident ${escapeHTML(session.id)} · Seed ${session.seed} · ${escapeHTML(session.updatedAt)}</small><h2>What happened</h2><p>${escapeHTML(story[session.scenario].problem)}</p><h2>What was checked</h2><p>${campaign?.completed ?? 0}/${campaign?.total ?? 32} challenge conditions executed. ${session.witnesses.length} reduced failure sequences retained.</p><ul>${result?.checks.map((check) => `<li class="${check.passed ? "passed" : "failed"}">${check.passed ? "PASS" : "FAIL"} — ${escapeHTML(check.label)}<br><small>${escapeHTML(check.detail)}</small></li>`).join("") ?? "<li>Verification has not completed.</li>"}</ul><h2>Tested source</h2><pre>${escapeHTML(session.sourceSnapshots?.[result?.policyId ?? "broken"] ?? "Source snapshot unavailable for this archived incident.")}</pre><small>SHA-256 ${escapeHTML(result?.sourceHash ?? "not yet available")}</small><h2>Retained failure</h2>${session.witnesses.map((w) => `<p>${w.originalCount} requests reduced to ${w.reducedCount}; ${escapeHTML(w.invariantLabel)}.</p><pre>${escapeHTML(JSON.stringify(w.suite, null, 2))}</pre>`).join("") || "<p>No failure sequence has been reduced yet.</p>"}<h2>Execution method</h2><p>The reference checkout executes in the browser. Declared repair strategies are evaluated against explicit requests, fixed faults, and independent business checks. Latencies are logical application timings. Results establish the behavior of the conditions tested, rather than every possible production incident. Historical duplicate charges are retained as incident impact.</p></body></html>`;
}

export default function ProductWorkspace({
  initialScenario = "payments",
  startIncident = false,
  initialView = "checkout",
}: {
  initialScenario?: ScenarioId;
  startIncident?: boolean;
  initialView?: "checkout" | "simulation" | "paradox";
}) {
  const control = useIncidentSession(initialScenario, startIncident);
  const { session, busy, selectedCell, setSelectedCell } = control;
  const [panel, setPanel] = useState<
    "source" | "evidence" | "report" | "history" | "method" | null
  >(null);
  const [mapView, setMapView] = useState<"candidate" | "strengthened">(
    "candidate",
  );
  const [toast, setToast] = useState("");
  const [workspaceView, setWorkspaceView] = useState<
    "checkout" | "simulation" | "connected" | "paradox"
  >(startIncident ? "checkout" : initialView);
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState("");
  const challengeRef = useRef<HTMLElement>(null);
  const witnessRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const phase = session?.phase ?? "ready";
  const scenario = session?.scenario ?? initialScenario;
  const content = story[scenario];
  const witness = session?.witnesses[0];
  const verified = phase === "verified";
  const result: ReplayResult | undefined = session
    ? activeResult(session)
    : undefined;
  const transaction =
    result?.transactions.find(
      (row) => row.status !== "fulfilled" || row.charges > 1,
    ) ?? result?.transactions[0];
  const campaign =
    mapView === "strengthened"
      ? session?.strengthenedCampaign
      : session?.candidateCampaign;
  const totalFailed =
    session?.candidateCampaign?.cells.filter((cell) => !cell.result.passed)
      .length ?? 0;
  const allPassed =
    session?.strengthenedCampaign?.cells.filter((cell) => cell.result.passed)
      .length ?? 0;
  const completed = campaign?.completed ?? 0;
  const passedChecks =
    result?.checks.filter((check) => check.passed).length ?? 0;
  const phaseIndex =
    phase === "ready" || phase === "incident"
      ? 0
      : phase === "candidate"
        ? 1
        : ["challenging", "reducing", "counterexample"].includes(phase)
          ? 2
          : phase === "strengthening"
            ? 3
            : phase === "verified"
              ? 4
              : session?.witnesses.length
                ? 2
                : session?.candidate
                  ? 1
                  : 0;
  const visibleEvidence = (
    witness?.before.evidence ??
    result?.evidence ??
    []
  ).filter((row) =>
    `${row.id} ${row.service} ${row.message} ${row.traceId}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const sourceBefore = savedSource(
    session,
    session?.candidate ? "candidate" : "broken",
  );
  const sourceAfter = savedSource(
    session,
    session?.candidate ? "strengthened" : "candidate",
  );

  useEffect(() => {
    try {
      if (
        startIncident ||
        initialView === "simulation" ||
        initialView === "paradox"
      )
        sessionStorage.setItem(
          "nightshift:workspace:view:v1",
          startIncident ? "checkout" : initialView,
        );
      else {
        const savedView = sessionStorage.getItem(
          "nightshift:workspace:view:v1",
        );
        if (
          savedView === "connected" ||
          savedView === "simulation" ||
          savedView === "paradox"
        )
          setWorkspaceView(savedView);
      }
    } catch {
      // Switching views still works when browser storage is unavailable.
    }
  }, [startIncident, initialView]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (
      session?.strengthenedCampaign &&
      ["strengthening", "verified"].includes(phase)
    ) {
      setMapView("strengthened");
      setSelectedCell(null);
    }
  }, [phase, session?.strengthenedCampaign]);
  useEffect(() => {
    if (phase === "challenging") setMapView("candidate");
  }, [phase]);

  function changeWorkspaceView(
    next: "checkout" | "simulation" | "connected" | "paradox",
  ) {
    setWorkspaceView(next);
    setPanel(null);
    setToast("");
    try {
      sessionStorage.setItem("nightshift:workspace:view:v1", next);
    } catch {
      /* The view remains usable without persistence. */
    }
  }

  async function saveRegression() {
    if (!witness) return;
    setExporting(true);
    try {
      const artifact = await createRegressionArtifact(witness);
      download(artifact.filename, artifact.content, artifact.mime);
      setToast(
        "Regression test saved. Run it with Node to repeat these checks.",
      );
    } catch {
      setToast(
        "The test file could not be created. Your retained failure is still available in the report.",
      );
    } finally {
      setExporting(false);
    }
  }
  async function challenge() {
    challengeRef.current?.scrollIntoView({
      behavior: reducedMotion ? "instant" : "smooth",
      block: "start",
    });
    await control.challenge();
  }
  async function explain(cell: StressCell) {
    setSelectedCell(cell);
  }
  function exportReport(format: "json" | "html") {
    if (!session) return;
    if (format === "html")
      download(
        `nightshift-${session.id.slice(0, 8)}.html`,
        reportHTML(session),
        "text/html",
      );
    else
      download(
        `nightshift-${session.id.slice(0, 8)}.json`,
        JSON.stringify(
          {
            ...session,
            execution: {
              method: "Browser-executed reference checkout",
              strategy:
                "Bounded repair search with generated workloads and independent invariant checks",
              timing:
                "Logical application timings; duration measures execution",
              scope:
                "Results describe the conditions tested. Existing incident impact is not reversed by a forward repair.",
            },
          },
          null,
          2,
        ),
        "application/json",
      );
  }
  const nextAction =
    phase === "ready"
      ? {
          label: scenario === "payments" ? "Break checkout" : "Break pricing",
          testid: "break-service",
          action: control.inject,
          Icon: Play,
          title: "Start with a real failure.",
          body: "The reference system is healthy. Introduce the fault and follow what happens to a customer's request.",
        }
      : phase === "incident"
        ? {
            label: "Find a repair",
            testid: "find-repair",
            action: control.findRepair,
            Icon: Search,
            title: "The response isn't the whole story.",
            body: "Reproduce the failure and compare repair strategies against the same requests. Customer outcomes decide what passes.",
          }
        : phase === "candidate"
          ? {
              label: "Challenge the repair",
              testid: "challenge-repair",
              action: challenge,
              Icon: ScanLine,
              title: "It passed. Now push harder.",
              body: "Ordinary requests look correct. Try 32 challenging conditions before trusting the repair.",
            }
          : phase === "counterexample"
            ? {
                label: "Strengthen the repair",
                testid: "strengthen-repair",
                action: control.strengthen,
                Icon: ShieldCheck,
                title: "Keep the failure. Improve the fix.",
                body: "Make the retained failure a requirement, then check the stronger repair against the entire challenge.",
              }
            : phase === "verified"
              ? {
                  label: "Save regression test",
                  testid: "save-regression",
                  action: saveRegression,
                  Icon: ArrowDownToLine,
                  title: "Don't let this one return.",
                  body: "The repair passed the challenge. Take the exact failure with you as a runnable regression test.",
                }
              : phase === "cancelled"
                ? {
                    label: session?.witnesses.length
                      ? "Strengthen the repair"
                      : session?.candidate
                        ? "Challenge the repair"
                        : "Find a repair",
                    testid: session?.witnesses.length
                      ? "strengthen-repair"
                      : session?.candidate
                        ? "challenge-repair"
                        : "find-repair",
                    action: session?.witnesses.length
                      ? control.strengthen
                      : session?.candidate
                        ? challenge
                        : control.findRepair,
                    Icon: Play,
                    title: "Your completed checks are here.",
                    body: "Unchecked conditions are still unchecked. Repeat the bounded run to complete the evidence.",
                  }
                : {
                    label:
                      phase === "error" ? "Start again" : "Checks in progress",
                    testid: "execution-progress",
                    action: () =>
                      control.create(scenario, session?.seed ?? 1842, true),
                    Icon: phase === "error" ? RotateCcw : LoaderCircle,
                    title:
                      phase === "reducing"
                        ? "Make the failure small enough to see."
                        : phase === "strengthening"
                          ? "The stronger repair is earning its result."
                          : phase === "error"
                            ? "The result stays unclaimed."
                            : "Every square has to be earned.",
                    body:
                      phase === "reducing"
                        ? "Removing unnecessary requests while keeping the same business failure and initial conditions."
                        : phase === "error"
                          ? (session?.error ??
                            "The execution was interrupted. Repeat the incident to continue.")
                          : "Running the actual workload, inspecting its outcomes, and retaining the evidence.",
                  };

  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <Link href="/" aria-label="Nightshift home">
          <Brand />
        </Link>
        <nav aria-label="Product navigation">
          <Link href="/#how-it-works">How it works</Link>
          <span className={styles.currentNav}>Workspace</span>
        </nav>
        <div className={styles.headerActions}>
          {workspaceView === "checkout" ? (
            <>
              <button
                className={styles.headerHistory}
                onClick={() => setPanel("history")}
                aria-label="Incident history"
              >
                <History size={18} />
                <span>History</span>
              </button>
              <button
                className="ns-btn ns-btn-secondary"
                data-testid="incident-report"
                onClick={() => setPanel("report")}
                disabled={!session}
              >
                <FileText size={17} />
                <span>Incident report</span>
              </button>
            </>
          ) : workspaceView === "connected" ? (
            <span className={styles.connectedHeaderLabel}>
              <Globe2 size={17} />
              n8n + Olostep
            </span>
          ) : (
            <span className={styles.connectedHeaderLabel}>
              <GitBranch size={17} />{" "}
              {workspaceView === "paradox" ? "PARADOX" : "Execution lab"}
            </span>
          )}
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.topline}>
          <div className={styles.breadcrumb}>
            <Link href="/">NIGHTSHIFT</Link>
            <ChevronRight size={13} />
            <span>Incident workspace</span>
          </div>
          <button
            className={styles.methodButton}
            onClick={() => setPanel("method")}
          >
            <CircleHelp size={15} />
            How this system runs
          </button>
        </div>
        <section
          className={styles.intro}
          hidden={workspaceView === "simulation" || workspaceView === "paradox"}
        >
          <div>
            <span className={styles.eyebrow}>
              <span className={styles.blueLine} />
              RECOVERY HAS TO EARN YOUR TRUST
            </span>
            <h1>
              {workspaceView === "simulation" ? (
                <>
                  Every path has
                  <br className={styles.mobileBreak} /> consequences
                  <span>.</span>
                </>
              ) : (
                <>
                  A green light is
                  <br className={styles.mobileBreak} /> not enough<span>.</span>
                </>
              )}
            </h1>
            <p>
              {workspaceView === "simulation"
                ? "Explore reproducible failures. Inspect the exact moment a business invariant breaks."
                : "Follow the customer outcome. Find the failure inside the fix."}
            </p>
          </div>
          <div className={styles.sessionMeta}>
            <span className={styles.sessionDot} />
            <div>
              <span>REFERENCE SYSTEM</span>
              <strong>
                {scenario === "payments"
                  ? "Commerce / checkout"
                  : "Commerce / pricing"}
              </strong>
            </div>
          </div>
        </section>
        <div
          className={styles.workspaceModes}
          role="tablist"
          aria-label="Investigation workspace"
        >
          {(
            [
              {
                id: "checkout",
                label: "Checkout workspace",
                Icon: FlaskConical,
              },
              {
                id: "simulation",
                label: "Execution lab",
                Icon: GitBranch,
              },
              {
                id: "paradox",
                label: "PARADOX",
                Icon: ScanLine,
              },
              {
                id: "connected",
                label: "Connected investigation",
                Icon: Globe2,
              },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              id={`workspace-view-${id}`}
              data-testid={`${id}-mode`}
              role="tab"
              aria-selected={workspaceView === id}
              aria-controls={`workspace-panel-${id}`}
              tabIndex={workspaceView === id ? 0 : -1}
              onClick={() => changeWorkspaceView(id)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const views = [
                  "checkout",
                  "simulation",
                  "paradox",
                  "connected",
                ] as const;
                const position = views.indexOf(id);
                const next =
                  event.key === "Home"
                    ? views[0]
                    : event.key === "End"
                      ? views[views.length - 1]
                      : views[
                          (position +
                            (event.key === "ArrowRight"
                              ? 1
                              : views.length - 1)) %
                            views.length
                        ];
                changeWorkspaceView(next);
                document.getElementById(`workspace-view-${next}`)?.focus();
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === "connected" && <small>n8n + Olostep</small>}
            </button>
          ))}
        </div>
        <div className={styles.toolbar}>
          <div
            className={styles.scenarioSwitch}
            role="group"
            aria-label="Choose an incident"
          >
            <button
              data-testid="scenario-payments"
              aria-pressed={scenario === "payments"}
              className={scenario === "payments" ? styles.activeScenario : ""}
              onClick={() =>
                void control.create("payments", session?.seed ?? 1842)
              }
              disabled={busy}
            >
              <CreditCard size={17} />
              Payment retries
            </button>
            <button
              data-testid="scenario-cache"
              aria-pressed={scenario === "cache"}
              className={scenario === "cache" ? styles.activeScenario : ""}
              onClick={() =>
                void control.create("cache", session?.seed ?? 1842)
              }
              disabled={busy}
            >
              <Layers size={17} />
              Customer pricing
            </button>
          </div>
          <div
            className={styles.seedControl}
            hidden={
              workspaceView === "simulation" || workspaceView === "paradox"
            }
          >
            <span>
              WORKLOAD <b>#{session?.seed ?? 1842}</b>
            </span>
            <button
              className={styles.iconButton}
              title="Start with a fresh workload"
              aria-label="Start with a fresh workload"
              disabled={busy}
              onClick={() =>
                void control.create(
                  scenario,
                  (crypto.getRandomValues(new Uint32Array(1))[0] % 900000) +
                    1000,
                )
              }
            >
              <Shuffle size={16} />
            </button>
          </div>
        </div>

        <section
          id="workspace-panel-connected"
          role="tabpanel"
          aria-labelledby="workspace-view-connected"
          hidden={workspaceView !== "connected"}
        >
          <ConnectedInvestigationPanel
            scenario={scenario}
            seed={session?.seed ?? 1842}
            visible={workspaceView === "connected"}
          />
        </section>

        <section
          id="workspace-panel-simulation"
          role="tabpanel"
          aria-labelledby="workspace-view-simulation"
          hidden={workspaceView !== "simulation"}
        >
          <ExecutionLab
            scenario={scenario}
            seed={session?.seed ?? 1842}
            active={workspaceView === "simulation"}
          />
        </section>

        <section
          id="workspace-panel-paradox"
          role="tabpanel"
          aria-labelledby="workspace-view-paradox"
          hidden={workspaceView !== "paradox"}
        >
          <ParadoxWorkspace
            scenario={scenario}
            seed={session?.seed ?? 1842}
            active={workspaceView === "paradox"}
          />
        </section>

        <section
          id="workspace-panel-checkout"
          role="tabpanel"
          aria-labelledby="workspace-view-checkout"
          hidden={workspaceView !== "checkout"}
        >
          <div className={styles.stageRail} aria-label="Recovery progress">
            {[
              { title: "Reproduce", Icon: Activity },
              { title: "Repair", Icon: GitBranch },
              { title: "Challenge", Icon: ScanLine },
              { title: "Strengthen", Icon: Fingerprint },
              { title: "Verify", Icon: ShieldCheck },
            ].map(({ title, Icon }, index) => (
              <div
                key={title}
                className={`${styles.stage} ${index === phaseIndex ? styles.stageActive : ""} ${index < phaseIndex ? styles.stageDone : ""}`}
              >
                <span>
                  {index < phaseIndex ? (
                    <Check size={15} />
                  ) : (
                    <Icon size={16} />
                  )}
                </span>
                <strong>{title}</strong>
                {index < 4 && <i />}
              </div>
            ))}
          </div>

          <div className={styles.outcomeGrid}>
            <section className={styles.outcomePanel}>
              <div className={styles.panelTop}>
                <span className={styles.eyebrow}>THE CUSTOMER OUTCOME</span>
                <span
                  data-testid="workspace-phase"
                  className={`${styles.phasePill} ${verified ? styles.phaseSuccess : phase === "incident" || phase === "counterexample" ? styles.phaseDanger : ""}`}
                >
                  <span />
                  {phaseLabels[phase]}
                </span>
              </div>
              <h2>
                {phase === "ready"
                  ? content.invariant
                  : verified
                    ? "Correct outcomes. Challenged repair."
                    : phase === "candidate" || phase === "challenging"
                      ? "The first checks passed. What did they miss?"
                      : phase === "counterexample" || phase === "reducing"
                        ? "The edge case changed everything."
                        : scenario === "payments"
                          ? "The order succeeded. The charge happened twice."
                          : "The response arrived. The price was someone else's."}
              </h2>
              <div className={styles.transactionScene}>
                <div className={styles.transactionRequest}>
                  <span className={styles.sceneIcon}>
                    {scenario === "payments" ? (
                      <CreditCard size={23} />
                    ) : (
                      <Layers size={23} />
                    )}
                  </span>
                  <div>
                    <span className={styles.eyebrow}>{content.request}</span>
                    <strong>
                      {transaction
                        ? currency(
                            transaction.expectedAmount,
                            transaction.currency,
                          )
                        : "Checking…"}
                    </strong>
                    <small>
                      {transaction?.id.split("/")[0] ??
                        "Preparing a clean workload"}
                    </small>
                  </div>
                  <span className={styles.httpPill}>
                    HTTP{" "}
                    {result && result.successRate === 100
                      ? "200"
                      : result
                        ? `${Math.round(result.successRate)}%`
                        : "—"}
                  </span>
                </div>
                <div className={styles.requestPath}>
                  <span />
                  <motion.i
                    animate={
                      !reducedMotion && busy
                        ? { x: [-30, 120], opacity: [0, 1, 0] }
                        : { x: 0, opacity: 1 }
                    }
                    transition={{ duration: 1.3, repeat: busy ? Infinity : 0 }}
                  />
                  <span className={styles.pathLabel}>
                    {scenario === "payments"
                      ? "payment records"
                      : "catalog response"}
                  </span>
                  <span />
                </div>
                <div
                  className={`${styles.ledgerOutcome} ${result && !result.passed ? styles.ledgerIncorrect : styles.ledgerCorrect}`}
                >
                  <div className={styles.ledgerHeading}>
                    <span className={styles.eyebrow}>{content.system}</span>
                    {result?.passed ? (
                      <CheckCheck size={20} />
                    ) : result ? (
                      <TriangleAlert size={20} />
                    ) : (
                      <Database size={20} />
                    )}
                  </div>
                  <div className={styles.ledgerMain}>
                    {scenario === "payments" ? (
                      <>
                        <strong>{transaction?.charges ?? "—"}</strong>
                        <span>
                          charge{transaction?.charges === 1 ? "" : "s"}
                          <small>for this order</small>
                        </span>
                      </>
                    ) : (
                      <>
                        <strong className={styles.priceValue}>
                          {transaction
                            ? currency(transaction.amount, transaction.currency)
                            : "—"}
                        </strong>
                        <span>
                          returned price
                          <small>
                            expected{" "}
                            {transaction
                              ? currency(
                                  transaction.expectedAmount,
                                  transaction.currency,
                                )
                              : "—"}
                          </small>
                        </span>
                      </>
                    )}
                  </div>
                  <span className={styles.outcomeLabel}>
                    {result
                      ? result.passed
                        ? "The business checks agree."
                        : "A successful response hid an incorrect outcome."
                      : "The workload is being prepared."}
                  </span>
                </div>
              </div>
              <div className={styles.outcomeFoot}>
                <span>
                  <span className={styles.miniDot} />
                  {result?.caseCount ?? "—"} executed requests
                </span>
                <button
                  className={styles.textButton}
                  onClick={() => setPanel("evidence")}
                >
                  Inspect the evidence
                  <ScanLine size={15} />
                </button>
              </div>
            </section>
            <aside
              className={`${styles.actionPanel} ${verified ? styles.actionSuccess : ""}`}
            >
              <div className={styles.actionIcon}>
                {verified ? (
                  <ShieldCheck size={25} />
                ) : phase === "counterexample" ? (
                  <Fingerprint size={25} />
                ) : (
                  <GitBranch size={25} />
                )}
              </div>
              <span className={styles.actionKicker}>YOUR NEXT MOVE</span>
              <h2>{nextAction.title}</h2>
              <p>{nextAction.body}</p>
              <button
                className={styles.actionButton}
                data-testid={nextAction.testid}
                onClick={() => void nextAction.action()}
                disabled={!session || busy || exporting}
              >
                {busy || exporting ? (
                  <LoaderCircle className={styles.spin} size={18} />
                ) : (
                  <nextAction.Icon size={18} />
                )}
                <span>
                  {busy
                    ? phase === "reducing"
                      ? "Reducing the failure"
                      : phase === "strengthening"
                        ? "Verifying repair"
                        : "Executing checks"
                    : exporting
                      ? "Preparing test"
                      : nextAction.label}
                </span>
              </button>
              {busy && (
                <button
                  className={styles.cancelButton}
                  onClick={control.cancel}
                >
                  <Square size={11} />
                  Pause execution
                </button>
              )}
              <div className={styles.actionFoot}>
                <ShieldCheck size={14} />
                <span>Business checks decide the result.</span>
              </div>
            </aside>
          </div>

          <section
            className={styles.insights}
            aria-label="Understand this incident"
          >
            <div>
              <span className={styles.insightIcon}>
                <Activity size={19} />
              </span>
              <span className={styles.eyebrow}>WHAT BROKE</span>
              <p>
                {witness
                  ? scenario === "payments"
                    ? "Different orders shared a separator-joined payment identity. One customer’s payment was reused for another customer’s order."
                    : "Different customer and currency fields produced the same cache address. A cached price was reused for a separate request."
                  : content.problem}
              </p>
            </div>
            <div>
              <span className={styles.insightIcon}>
                <GitBranch size={19} />
              </span>
              <span className={styles.eyebrow}>WHAT CHANGED</span>
              <p>
                {verified
                  ? "A structured identity keeps separate operations separate, even when their text contains the same separator."
                  : witness
                    ? "The candidate preserved retry identity, but joined separate fields ambiguously. The retained requests show the collision."
                    : session?.candidate
                      ? content.change
                      : "A repair must change the behavior that caused the failure, while preserving correct customer outcomes."}
              </p>
            </div>
            <div>
              <span className={styles.insightIcon}>
                <ShieldCheck size={19} />
              </span>
              <span className={styles.eyebrow}>
                {verified ? "WHY IT PASSED" : "WHAT MUST HOLD"}
              </span>
              <p>
                {verified
                  ? `${allPassed} challenge conditions passed. The retained failure also passed with the original fault still enabled.`
                  : content.outcome}
              </p>
            </div>
          </section>

          <section className={styles.challengePanel} ref={challengeRef}>
            <div className={styles.sectionHeading}>
              <div>
                <span className={styles.eyebrow}>GO BEYOND THE HAPPY PATH</span>
                <h2>
                  Put the repair under pressure<span>.</span>
                </h2>
                <p>
                  Different requests. Same repair. Customer outcomes decide
                  which conditions pass.
                </p>
              </div>
              <div
                className={styles.mapSwitch}
                role="group"
                aria-label="Repair comparison"
              >
                <button
                  aria-pressed={mapView === "candidate"}
                  className={
                    mapView === "candidate" ? styles.activeMapView : ""
                  }
                  onClick={() => {
                    setMapView("candidate");
                    setSelectedCell(null);
                  }}
                >
                  Candidate repair
                </button>
                <button
                  aria-pressed={mapView === "strengthened"}
                  className={
                    mapView === "strengthened" ? styles.activeMapView : ""
                  }
                  disabled={!session?.strengthenedCampaign}
                  onClick={() => {
                    setMapView("strengthened");
                    setSelectedCell(null);
                  }}
                >
                  Stronger repair
                </button>
              </div>
            </div>
            <StressMap
              scenario={scenario}
              seed={session?.seed ?? 1842}
              campaign={campaign}
              selected={selectedCell}
              onSelect={explain}
              busy={busy}
            />
            {selectedCell && (
              <div className={styles.selectedCondition}>
                <span
                  className={
                    selectedCell.result.passed
                      ? styles.conditionPassed
                      : styles.conditionFailed
                  }
                >
                  {selectedCell.result.passed ? (
                    <Check size={18} />
                  ) : (
                    <X size={18} />
                  )}
                </span>
                <div>
                  <strong>{selectedCell.label}</strong>
                  <p>{selectedCell.suite.conditions.join(" · ")}</p>
                </div>
                <span>
                  {
                    selectedCell.result.checks.filter((check) => check.passed)
                      .length
                  }
                  /{selectedCell.result.checks.length} checks
                </span>
                {!selectedCell.result.passed && (
                  <button
                    className={styles.textButton}
                    disabled={busy}
                    onClick={() => void control.explainCell(selectedCell)}
                  >
                    <Fingerprint size={15} /> Isolate condition
                  </button>
                )}
              </div>
            )}
            {selectedCell && session && (
              <div className={styles.executionTrace}>
                <ExecutionInspector
                  suite={selectedCell.suite}
                  mode="baseline"
                  initialPolicy={mapView}
                  expectedSourceHash={selectedCell.result.sourceHash}
                  expectedPolicyId={selectedCell.result.policyId}
                  runtimeVersion={incidentRuntime(session)}
                />
              </div>
            )}
          </section>

          {witness && (
            <div ref={witnessRef}>
              <FailureWitnessView
                witness={witness}
                verified={verified}
                onInspect={() => setPanel("source")}
                onStrengthen={() => void control.strengthen()}
                busy={busy}
              />
            </div>
          )}

          <section className={styles.receiptSection}>
            <div className={styles.receiptIcon}>
              <FileCheck2 size={30} />
            </div>
            <div>
              <span className={styles.eyebrow}>
                AN INCIDENT SHOULD LEAVE SOMETHING USEFUL
              </span>
              <h2>
                {verified
                  ? "Keep the test. Keep the confidence."
                  : "Recovery should come with a receipt."}
              </h2>
              <p>
                {verified
                  ? "Save the exact failure as a runnable check. The next repair has to pass it too."
                  : "Requests, failed alternatives, and the tested source stay together in one inspectable record."}
              </p>
            </div>
            <div className={styles.receiptActions}>
              {witness && verified && (
                <button
                  className="ns-btn ns-btn-primary"
                  onClick={saveRegression}
                  disabled={exporting}
                >
                  <ArrowDownToLine size={17} />
                  Save regression test
                </button>
              )}
              <button
                className="ns-btn ns-btn-secondary"
                onClick={() => setPanel("report")}
              >
                <FileText size={17} />
                Open incident receipt
              </button>
            </div>
          </section>
        </section>
        <footer className={styles.footer}>
          <Link href="/">
            <Brand compact />
          </Link>
          <span>A fix is a claim. Recovery is evidence.</span>
          <button onClick={() => setPanel("method")}>
            Execution details
            <CircleHelp size={15} />
          </button>
        </footer>
      </main>

      {(panel === "source" || panel === "evidence") && (
        <Dialog
          title={
            panel === "source"
              ? "The change behind the result"
              : "Follow the evidence"
          }
          onClose={() => setPanel(null)}
          wide
        >
          <div className={styles.drawerTabs}>
            <button
              className={panel === "source" ? styles.drawerTabActive : ""}
              onClick={() => setPanel("source")}
            >
              <Code2 size={16} />
              Source change
            </button>
            <button
              className={panel === "evidence" ? styles.drawerTabActive : ""}
              onClick={() => setPanel("evidence")}
            >
              <Database size={16} />
              Request evidence
            </button>
          </div>
          {panel === "source" ? (
            <>
              <p className={styles.drawerIntro}>
                The policy is the intervention. The request driver,
                authoritative records, and invariant checks stay independent.
              </p>
              <div className={styles.sourceColumns}>
                <section>
                  <span>
                    {session?.candidate ? "CANDIDATE REPAIR" : "CURRENT POLICY"}
                  </span>
                  <pre>
                    <code>{sourceBefore}</code>
                  </pre>
                </section>
                <section>
                  <span>
                    {session?.candidate ? "STRONGER REPAIR" : "NEXT POLICY"}
                  </span>
                  <pre>
                    <code>{sourceAfter}</code>
                  </pre>
                </section>
              </div>
              <div className={styles.fingerprint}>
                <Fingerprint size={16} />
                <span>Tested source SHA-256</span>
                <code>
                  {result?.sourceHash ?? "No source has been evaluated yet."}
                </code>
              </div>
            </>
          ) : (
            <>
              <div className={styles.evidenceSearch}>
                <Search size={17} />
                <input
                  placeholder="Search requests, services, or observations"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  aria-label="Filter request evidence"
                />
                {filter && (
                  <button
                    aria-label="Clear evidence filter"
                    onClick={() => setFilter("")}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className={styles.evidenceTableWrap}>
                <table className={styles.evidenceTable}>
                  <thead>
                    <tr>
                      <th>Level</th>
                      <th>Service</th>
                      <th>Observation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEvidence.slice(0, 100).map((row, index) => (
                      <tr key={`${row.id}-${index}`}>
                        <td>
                          <span
                            className={`${styles.logLevel} ${row.level === "error" ? styles.logError : row.level === "warn" ? styles.logWarning : ""}`}
                          >
                            {row.level}
                          </span>
                        </td>
                        <td>
                          <code>{row.service}</code>
                          <small>{row.traceId}</small>
                        </td>
                        <td>{row.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visibleEvidence.length === 0 && (
                  <p className={styles.emptyNote}>
                    No observations match these filters.
                  </p>
                )}
              </div>
              <p className={styles.drawerNote}>
                The evidence comes from executing the reference system. Up to
                100 matching observations are shown.
              </p>
            </>
          )}
        </Dialog>
      )}

      {panel === "report" && (
        <Dialog
          title="The recovery receipt"
          onClose={() => setPanel(null)}
          wide
        >
          {session ? (
            <>
              <div className={styles.reportTop}>
                <div>
                  <span className={styles.eyebrow}>
                    INCIDENT {session.id.slice(0, 8).toUpperCase()}
                  </span>
                  <h3>{content.name}</h3>
                  <p>
                    Workload #{session.seed} ·{" "}
                    {new Date(session.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <span
                  className={`${styles.phasePill} ${verified ? styles.phaseSuccess : ""}`}
                >
                  <span />
                  {phaseLabels[phase]}
                </span>
              </div>
              <div className={styles.reportStats}>
                <div>
                  <span>Initial requests</span>
                  <strong>
                    {session.candidate?.caseCount ??
                      session.incident?.caseCount ??
                      0}
                  </strong>
                </div>
                <div>
                  <span>Conditions checked</span>
                  <strong>
                    {session.strengthenedCampaign?.completed ??
                      session.candidateCampaign?.completed ??
                      0}
                    <small> / 32</small>
                  </strong>
                </div>
                <div>
                  <span>Failures retained</span>
                  <strong>{session.witnesses.length}</strong>
                </div>
              </div>
              <div className={styles.reportBlock}>
                <h4>Customer outcome</h4>
                <p>{content.problem}</p>
                <h4>Independent checks</h4>
                {result?.checks.map((check) => (
                  <div className={styles.reportCheck} key={check.id}>
                    <span
                      className={
                        check.passed ? styles.checkPassed : styles.checkFailed
                      }
                    >
                      {check.passed ? (
                        <CheckCheck size={19} />
                      ) : (
                        <X size={19} />
                      )}
                    </span>
                    <div>
                      <strong>{check.label}</strong>
                      <p>{check.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className={styles.reportBlock}>
                <h4>What happened, in order</h4>
                <div className={styles.eventList}>
                  {session.events.map((item) => (
                    <div key={item.id}>
                      <span className={styles.eventDot} />
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.detail}</p>
                        <time>{new Date(item.at).toLocaleTimeString()}</time>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className={styles.methodNote}>
                <ShieldCheck size={19} />
                <p>
                  Reference checkout policies execute in the browser. Fixed
                  faults and authoritative transaction checks determine the
                  verdict. Results cover the tested conditions; historical
                  incident impact is retained.
                </p>
              </div>
              <div className={styles.reportActions}>
                <button
                  className="ns-btn ns-btn-primary"
                  onClick={() => exportReport("html")}
                >
                  <FileText size={16} />
                  Download HTML receipt
                </button>
                <button
                  className="ns-btn ns-btn-secondary"
                  onClick={() => exportReport("json")}
                >
                  <ArrowDownToLine size={16} />
                  Download evidence JSON
                </button>
                {verified && witness && (
                  <button
                    className="ns-btn ns-btn-secondary"
                    onClick={saveRegression}
                    disabled={exporting}
                  >
                    <Code2 size={16} />
                    Save regression test
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className={styles.emptyNote}>
              The reference system is being prepared. Its incident receipt will
              appear here.
            </p>
          )}
        </Dialog>
      )}

      {panel === "history" && (
        <Dialog title="Your incident notebook" onClose={() => setPanel(null)}>
          <p className={styles.drawerIntro}>
            Saved in this browser, with the workload and evidence that earned
            each result.
          </p>
          {control.history.length ? (
            <div className={styles.historyList}>
              {control.history.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    control.restore(item);
                    setPanel(null);
                    setMapView(
                      item.strengthenedCampaign ? "strengthened" : "candidate",
                    );
                  }}
                >
                  <span className={styles.historyIcon}>
                    <FileCheck2 size={20} />
                  </span>
                  <div>
                    <strong>{story[item.scenario].name}</strong>
                    <small>
                      #{item.seed} ·{" "}
                      {new Date(item.updatedAt).toLocaleDateString()}
                    </small>
                  </div>
                  <span
                    className={
                      item.phase === "verified"
                        ? styles.checkPassed
                        : styles.historyPhase
                    }
                  >
                    {phaseLabels[item.phase]}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className={styles.emptyNote}>
              Your first investigation is the start of a useful notebook.
            </p>
          )}
          {control.legacyHistory.length > 0 && (
            <div className={styles.previousHistory}>
              <h3>Previous incidents</h3>
              <p>
                Reopen their workload under the current verification engine.
                Original records remain in this browser.
              </p>
              {control.legacyHistory.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    void control.create(
                      item.scenario,
                      item.seed,
                      true,
                      item.id,
                    );
                    setPanel(null);
                  }}
                >
                  <History size={17} />
                  {story[item.scenario].name}
                  <span>#{item.seed}</span>
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}

      {panel === "method" && (
        <Dialog
          title="How the system earns its result"
          onClose={() => setPanel(null)}
        >
          <div className={styles.methodSteps}>
            {[
              {
                Icon: Activity,
                title: "Reproduce the customer failure",
                text:
                  workspaceView === "connected"
                    ? "An n8n workflow runs the reference checkout on the server. Requests execute against its payment ledger or customer catalog, with a fixed fault still active."
                    : "A reference checkout runs in your browser. Requests execute against its payment ledger or customer catalog, while a fixed fault remains active.",
              },
              ...(workspaceView === "connected"
                ? [
                    {
                      Icon: Globe2,
                      title: "Ground the investigation in cited evidence",
                      text: "Olostep retrieves relevant documentation and supplies an investigation with source links. External context explains the observed behavior; independent checks determine the repair's result.",
                    },
                  ]
                : []),
              {
                Icon: GitBranch,
                title: "Compare executable repair strategies",
                text: "A bounded search checks declared identity and retry policies against the same requests. A candidate must pass ordinary business checks first.",
              },
              {
                Icon: ScanLine,
                title: "Look for the failure it missed",
                text: "Generated workloads vary retries, concurrency, customer identity, currency, and cache conditions. Failed conditions are reduced while preserving their initial state and fault.",
              },
              {
                Icon: ShieldCheck,
                title: "Keep the evidence and regression",
                text: "The stronger repair must pass the retained failure and the entire challenge. Export the check to rerun it independently with Node.",
              },
            ].map(({ Icon, title, text }) => (
              <div key={title}>
                <span>
                  <Icon size={21} />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className={styles.methodNote}>
            <Fingerprint size={19} />
            <p>
              Policy and runtime fingerprints tie the outcome to the source that
              was tested. Displayed application delays are logical timings;
              execution duration measures computation.
            </p>
          </div>
          <Link href="/#how-it-works" className="ns-btn ns-btn-secondary">
            Explore the illustrated explanation
          </Link>
        </Dialog>
      )}
      {toast && (
        <div className={styles.toast} role="status">
          <CheckCheck size={19} />
          <span>{toast}</span>
          <button aria-label="Dismiss message" onClick={() => setToast("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {control.storageError && (
        <div className={styles.storageNotice}>
          This browser could not save the incident. Download its receipt to keep
          the evidence.
        </div>
      )}
    </div>
  );
}
