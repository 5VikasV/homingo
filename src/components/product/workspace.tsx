"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  Code2,
  Cpu,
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
  Lock,
  Play,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Shuffle,
  Square,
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
import AIRepairWorkspace from "./ai-repair-workspace";
import { HowTo, StepTag } from "./ui";
import ui from "./ui.module.css";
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
const modes = [
  {
    id: "ai",
    label: "AI Repair",
    caption:
      "Submit code. Inspect a model-written repair and independent proof.",
    badge: "Start here",
    Icon: Code2,
  },
  {
    id: "checkout",
    label: "Checkout workspace",
    caption: "Guided repair: five steps from failure to verified fix.",
    badge: "Reference checkout",
    Icon: FlaskConical,
  },
  {
    id: "simulation",
    label: "Execution lab",
    caption: "Generate seeded fault schedules and replay any execution.",
    badge: undefined,
    Icon: GitBranch,
  },
  {
    id: "paradox",
    label: "PARADOX",
    caption: "Find the smallest change that breaks a passing fix.",
    badge: undefined,
    Icon: ScanLine,
  },
  {
    id: "connected",
    label: "Connected investigation",
    caption: "n8n runs the workflow while Olostep cites live sources.",
    badge: "n8n + Olostep",
    Icon: Globe2,
  },
] as const;
const journey = [
  { title: "Reproduce", caption: "Watch the failure happen", Icon: Activity },
  { title: "Repair", caption: "Find a fix that passes", Icon: GitBranch },
  {
    title: "Challenge",
    caption: "Attack it with 32 conditions",
    Icon: ScanLine,
  },
  {
    title: "Strengthen",
    caption: "Fix what the challenge found",
    Icon: Fingerprint,
  },
  { title: "Verify", caption: "Prove it and keep the test", Icon: ShieldCheck },
];
function clickHints(
  phase: SessionPhase,
  scenario: ScenarioId,
  hasWitness: boolean,
  hasCandidate: boolean,
): ReactNode[] {
  switch (phase) {
    case "ready":
      return [
        scenario === "payments"
          ? "Turns on the fault: the gateway takes a payment, then its reply is lost."
          : "Turns on the fault: the shared cache stops keeping customers apart.",
        "Replays the same customer requests and checks every business outcome.",
      ];
    case "incident":
      return [
        "Tries declared repair strategies against the identical requests, one by one.",
        "The first strategy whose customer outcomes are all correct becomes the candidate.",
      ];
    case "candidate":
      return [
        "Runs 32 generated workloads: 4 condition families × 8 seeded variations.",
        "The first failure found is shrunk to a small set of requests that still breaks the repair.",
      ];
    case "counterexample":
      return [
        "The stronger repair must pass the retained failure with the fault still on.",
        "Then it faces all 32 challenge conditions again.",
      ];
    case "verified":
      return [
        "Downloads a standalone Node.js test that replays this exact failure.",
        <>
          Run it with <code>node --test</code>. The next repair has to pass it
          too.
        </>,
      ];
    case "cancelled":
      return [
        hasWitness
          ? "Runs the stronger-repair verification again from the start."
          : hasCandidate
            ? "Runs the 32-condition challenge again from the start."
            : "Searches for a repair again from the start.",
        "Unchecked conditions are never counted as passing.",
      ];
    case "error":
      return [
        "Creates a fresh incident with the same workload and fault.",
        "Nothing from the interrupted run is claimed as verified.",
      ];
    default:
      return [];
  }
}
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
  initialView = "ai",
}: {
  initialScenario?: ScenarioId;
  startIncident?: boolean;
  initialView?: "ai" | "checkout" | "simulation" | "paradox" | "connected";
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
    "ai" | "checkout" | "simulation" | "connected" | "paradox"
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
    setWorkspaceView(startIncident ? "checkout" : initialView);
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
    next: "ai" | "checkout" | "simulation" | "connected" | "paradox",
  ) {
    setWorkspaceView(next);
    setPanel(null);
    setToast("");
    try {
      sessionStorage.setItem("nightshift:workspace:view:v1", next);
      const url = new URL(window.location.href);
      url.searchParams.set("view", next);
      url.searchParams.delete("start");
      window.history.replaceState(null, "", url);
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

  const complete = phase === "verified";
  const activeStep = complete
    ? 4
    : phase === "ready"
      ? 0
      : phase === "incident"
        ? 1
        : ["candidate", "challenging", "reducing"].includes(phase)
          ? 2
          : phase === "counterexample"
            ? 3
            : phase === "strengthening"
              ? 4
              : session?.witnesses.length
                ? 3
                : session?.candidate
                  ? 2
                  : session?.incident
                    ? 1
                    : 0;
  const journeyProgress = complete ? 100 : (activeStep / 4) * 100;
  const liveCampaign =
    phase === "strengthening"
      ? session?.strengthenedCampaign
      : phase === "challenging"
        ? session?.candidateCampaign
        : undefined;
  const liveCount = liveCampaign?.completed ?? 0;
  const liveTotal = liveCampaign?.total ?? 32;
  const hints = clickHints(
    phase,
    scenario,
    Boolean(session?.witnesses.length),
    Boolean(session?.candidate),
  );
  const latestEvent = session?.events.at(-1);
  const recentEvents = session?.events.slice(-6) ?? [];
  const modeLabel =
    modes.find((mode) => mode.id === workspaceView)?.label ?? "Workspace";

  return (
    <div className={styles.workspace}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link
            href="/"
            aria-label="Nightshift home"
            className={styles.brandLink}
          >
            <Brand />
          </Link>
          <nav aria-label="Product navigation" className={styles.topNav}>
            <Link href="/#how-it-works">How it works</Link>
            <span className={styles.currentNav}>Workspace</span>
          </nav>
          <div className={styles.headerActions}>
            <button
              className={styles.headerLink}
              onClick={() => setPanel("method")}
              aria-label="How this system runs"
            >
              <CircleHelp size={18} />
              <span>How this system runs</span>
            </button>
            {workspaceView === "checkout" ? (
              <>
                <button
                  className={styles.headerLink}
                  onClick={() => setPanel("history")}
                  aria-label="Incident history"
                >
                  <History size={18} />
                  <span>History</span>
                </button>
                <button
                  className={styles.reportButton}
                  data-testid="incident-report"
                  onClick={() => setPanel("report")}
                  disabled={!session}
                  aria-label="Incident report"
                >
                  <FileText size={17} />
                  <span>Incident report</span>
                </button>
              </>
            ) : (
              <span className={styles.modeBadge}>
                {workspaceView === "ai" ? (
                  <>
                    <Code2 size={16} />
                    Model + independent verification
                  </>
                ) : workspaceView === "connected" ? (
                  <>
                    <Globe2 size={16} />
                    n8n + Olostep
                  </>
                ) : (
                  <>
                    <Cpu size={16} />
                    Runs in your browser
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.crumbs}>
          <Link href="/">NIGHTSHIFT</Link>
          <ChevronRight size={13} aria-hidden="true" />
          <span>Workspace</span>
          <ChevronRight size={13} aria-hidden="true" />
          <strong>{modeLabel}</strong>
        </div>
        <div
          className={styles.modeDeck}
          role="tablist"
          aria-label="Investigation workspace"
        >
          {modes.map(({ id, label, caption, badge, Icon }, index) => (
            <button
              key={id}
              id={`workspace-view-${id}`}
              data-testid={`${id}-mode`}
              role="tab"
              aria-selected={workspaceView === id}
              aria-controls={`workspace-panel-${id}`}
              aria-label={label}
              aria-describedby={`workspace-view-${id}-caption`}
              tabIndex={workspaceView === id ? 0 : -1}
              className={styles.modeCard}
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
                  "ai",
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
              <span className={styles.modeIcon}>
                <Icon size={20} />
              </span>
              <span className={styles.modeText}>
                <span className={styles.modeMeta}>
                  <small>MODE {String(index + 1).padStart(2, "0")}</small>
                  {badge && <em>{badge}</em>}
                </span>
                <strong>{label}</strong>
                <span
                  id={`workspace-view-${id}-caption`}
                  className={styles.modeCaption}
                >
                  {caption}
                </span>
              </span>
            </button>
          ))}
        </div>
        <div
          className={styles.incidentBar}
          style={workspaceView === "ai" ? { display: "none" } : undefined}
        >
          <div className={styles.incidentIntro}>
            <span className={styles.eyebrow}>
              <span className={styles.liveDot} />
              INCIDENT UNDER INVESTIGATION
            </span>
            <small>
              Shared by every mode ·{" "}
              {scenario === "payments"
                ? "Commerce / checkout"
                : "Commerce / pricing"}
            </small>
          </div>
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
              <span className={styles.scenarioIcon}>
                <CreditCard size={18} />
              </span>
              <span className={styles.scenarioText}>
                <strong>Payment retries</strong>
                <small>A lost reply charges one order twice</small>
              </span>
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
              <span className={styles.scenarioIcon}>
                <Layers size={18} />
              </span>
              <span className={styles.scenarioText}>
                <strong>Customer pricing</strong>
                <small>A cache serves another customer’s price</small>
              </span>
            </button>
          </div>
          <div
            className={styles.seedControl}
            hidden={
              workspaceView === "simulation" || workspaceView === "paradox"
            }
          >
            <div>
              <span>WORKLOAD</span>
              <b>#{session?.seed ?? 1842}</b>
              <small>Same number, same requests</small>
            </div>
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
              <Shuffle size={17} />
            </button>
          </div>
        </div>

        <section
          id="workspace-panel-ai"
          role="tabpanel"
          aria-labelledby="workspace-view-ai"
          hidden={workspaceView !== "ai"}
        >
          {workspaceView === "ai" && <AIRepairWorkspace active />}
        </section>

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
          <section className={styles.journey} aria-label="Recovery progress">
            <div className={styles.journeyHead}>
              <div className={styles.journeyCopy}>
                <span className={ui.modeIndex}>
                  <b>01</b>
                  GUIDED REPAIR · {content.name.toUpperCase()}
                </span>
                <h1>
                  A green light <em>is not enough.</em>
                </h1>
                <p>
                  Take a real customer failure from incident to verified repair
                  in five steps. Every step executes the reference checkout in
                  your browser, and business checks, not status codes, decide
                  what passes.
                </p>
              </div>
              <div className={styles.journeyStatus}>
                <span
                  data-testid="workspace-phase"
                  className={`${styles.phasePill} ${verified ? styles.phaseSuccess : phase === "incident" || phase === "counterexample" || phase === "error" ? styles.phaseDanger : busy ? styles.phaseBusy : ""}`}
                >
                  <span />
                  {phaseLabels[phase]}
                </span>
                <strong>
                  {complete
                    ? "All five steps complete"
                    : `Step ${activeStep + 1} of 5`}
                </strong>
                <span className={styles.segments} aria-hidden="true">
                  {journey.map(({ title }, index) => (
                    <i
                      key={title}
                      data-state={
                        complete || index < activeStep
                          ? "done"
                          : index === activeStep
                            ? "current"
                            : "upcoming"
                      }
                    />
                  ))}
                </span>
                <small>
                  {journey[activeStep].title} · {journey[activeStep].caption}
                </small>
                <span className={styles.srOnly} aria-live="polite">
                  {phaseLabels[phase]}
                </span>
              </div>
            </div>
            <div className={styles.stepper}>
              <span className={styles.stepTrack} aria-hidden="true">
                <motion.span
                  className={busy ? styles.stepBeamBusy : ""}
                  initial={false}
                  animate={{ width: `${journeyProgress}%` }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.8,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                />
              </span>
              <ol>
                {journey.map(({ title, caption, Icon }, index) => {
                  const done = complete || index < activeStep;
                  const current = !complete && index === activeStep;
                  return (
                    <li
                      key={title}
                      data-state={
                        done ? "done" : current ? "current" : "upcoming"
                      }
                      aria-current={current ? "step" : undefined}
                    >
                      <span className={styles.stepNode}>
                        {done ? (
                          <Check size={18} strokeWidth={2.5} />
                        ) : current && busy ? (
                          <LoaderCircle size={18} className={styles.spin} />
                        ) : (
                          <Icon size={18} />
                        )}
                      </span>
                      <span className={styles.stepText}>
                        <small>{String(index + 1).padStart(2, "0")}</small>
                        <strong>{title}</strong>
                        <span>{caption}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>

          <div className={styles.deck}>
            <div className={styles.deckMain}>
              <section className={styles.situation}>
                <div className={styles.cardHead}>
                  <span className={styles.eyebrow}>THE CUSTOMER OUTCOME</span>
                  <span className={styles.scenarioChip}>
                    {scenario === "payments" ? (
                      <CreditCard size={15} />
                    ) : (
                      <Layers size={15} />
                    )}
                    {content.name}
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
                <div className={styles.scene}>
                  <div className={styles.sceneRequest}>
                    <div className={styles.sceneLabel}>
                      <span className={styles.sceneIcon}>
                        {scenario === "payments" ? (
                          <CreditCard size={20} />
                        ) : (
                          <Layers size={20} />
                        )}
                      </span>
                      <span className={styles.eyebrow}>{content.request}</span>
                    </div>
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
                    <span className={styles.httpPill}>
                      HTTP{" "}
                      {result && result.successRate === 100
                        ? "200"
                        : result
                          ? `${Math.round(result.successRate)}%`
                          : "—"}
                    </span>
                  </div>
                  <div
                    className={`${styles.scenePath} ${busy ? styles.scenePathBusy : ""}`}
                    aria-hidden="true"
                  >
                    <span className={styles.pathLine} />
                    <motion.i
                      animate={
                        !reducedMotion && busy
                          ? { left: ["4%", "96%"], opacity: [0, 1, 0] }
                          : { left: "50%", opacity: 1 }
                      }
                      transition={{
                        duration: 1.3,
                        repeat: busy ? Infinity : 0,
                      }}
                    />
                    <span className={styles.pathLabel}>
                      {scenario === "payments"
                        ? "payment records"
                        : "catalog response"}
                    </span>
                  </div>
                  <div
                    className={`${styles.sceneLedger} ${result && !result.passed ? styles.ledgerIncorrect : styles.ledgerCorrect}`}
                  >
                    <div className={styles.sceneLabel}>
                      <span className={styles.sceneIcon}>
                        {result?.passed ? (
                          <CheckCheck size={20} />
                        ) : result ? (
                          <TriangleAlert size={20} />
                        ) : (
                          <Database size={20} />
                        )}
                      </span>
                      <span className={styles.eyebrow}>{content.system}</span>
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
                              ? currency(
                                  transaction.amount,
                                  transaction.currency,
                                )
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
                <div className={styles.situationFoot}>
                  <span>
                    <span className={styles.miniDot} />
                    {result?.caseCount ?? "—"} executed requests ·{" "}
                    {passedChecks}/{result?.checks.length ?? 0} business checks
                    passing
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

              <section
                className={styles.caseFile}
                aria-label="Understand this incident"
              >
                <div className={styles.cardHead}>
                  <span className={styles.eyebrow}>CASE FILE</span>
                  <small>Updates as the investigation moves forward</small>
                </div>
                <div className={styles.caseGrid}>
                  <div>
                    <span className={styles.caseIcon}>
                      <Activity size={18} />
                    </span>
                    <span className={styles.caseLabel}>WHAT BROKE</span>
                    <p>
                      {witness
                        ? scenario === "payments"
                          ? "Different orders shared a separator-joined payment identity. One customer’s payment was reused for another customer’s order."
                          : "Different customer and currency fields produced the same cache address. A cached price was reused for a separate request."
                        : content.problem}
                    </p>
                  </div>
                  <div>
                    <span className={styles.caseIcon}>
                      <GitBranch size={18} />
                    </span>
                    <span className={styles.caseLabel}>WHAT CHANGED</span>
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
                    <span className={styles.caseIcon}>
                      <ShieldCheck size={18} />
                    </span>
                    <span className={styles.caseLabel}>
                      {verified ? "WHY IT PASSED" : "WHAT MUST HOLD"}
                    </span>
                    <p>
                      {verified
                        ? `${allPassed} challenge conditions passed. The retained failure also passed with the original fault still enabled.`
                        : content.outcome}
                    </p>
                  </div>
                </div>
              </section>
            </div>

            <div className={styles.deckSide}>
              <aside
                className={`${styles.console} ${verified ? styles.consoleSuccess : ""}`}
              >
                <div className={styles.consoleTop}>
                  <span className={styles.consoleStep}>
                    {complete
                      ? "MISSION COMPLETE"
                      : `STEP ${activeStep + 1} OF 5 · ${journey[activeStep].title.toUpperCase()}`}
                  </span>
                  <span className={styles.actionKicker}>YOUR NEXT MOVE</span>
                </div>
                {!busy && latestEvent && (
                  <motion.div
                    key={latestEvent.id}
                    className={styles.justHappened}
                    initial={reducedMotion ? false : { opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <span>
                      {phase === "error" ||
                      latestEvent.title === "Run paused" ? (
                        <TriangleAlert size={15} />
                      ) : (
                        <CheckCheck size={15} />
                      )}
                    </span>
                    <div>
                      <small>JUST HAPPENED</small>
                      <strong>{latestEvent.title}</strong>
                      <p>{latestEvent.detail}</p>
                    </div>
                  </motion.div>
                )}
                <motion.div
                  key={`${phase}-${busy}`}
                  className={styles.consoleBody}
                  initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                >
                  <h2>{nextAction.title}</h2>
                  <p>{nextAction.body}</p>
                </motion.div>
                {busy ? (
                  <div className={styles.liveProgress} role="status">
                    <div className={styles.liveHead}>
                      <LoaderCircle size={16} className={styles.spin} />
                      <strong>
                        {phase === "challenging"
                          ? "Challenging the candidate repair"
                          : phase === "reducing"
                            ? "Shrinking the failure"
                            : phase === "strengthening"
                              ? "Verifying the stronger repair"
                              : "Executing the reference checkout"}
                      </strong>
                      {liveCampaign && (
                        <code>
                          {liveCount}/{liveTotal}
                        </code>
                      )}
                    </div>
                    <div
                      className={`${styles.liveTrack} ${liveCampaign ? "" : styles.liveTrackIndeterminate}`}
                    >
                      <span
                        style={
                          liveCampaign
                            ? {
                                width: `${Math.max(4, (liveCount / Math.max(1, liveTotal)) * 100)}%`,
                              }
                            : undefined
                        }
                      />
                    </div>
                    <small>
                      {phase === "challenging"
                        ? `Condition ${liveCount} of ${liveTotal} executed. Each one is a separate generated workload.`
                        : phase === "reducing"
                          ? "Removing requests that are not needed while keeping the same broken business check."
                          : phase === "strengthening"
                            ? `Retained failures replayed with the fault on. Condition ${liveCount} of ${liveTotal} executed.`
                            : "Running customer requests and checking every business outcome."}
                    </small>
                  </div>
                ) : (
                  hints.length > 0 && (
                    <div className={styles.whenClick}>
                      <span>WHEN YOU CLICK</span>
                      <ul>
                        {hints.map((hint, index) => (
                          <li key={index}>
                            <ChevronRight size={15} />
                            {hint}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                )}
                <button
                  className={styles.actionButton}
                  data-testid={nextAction.testid}
                  onClick={() => void nextAction.action()}
                  disabled={!session || busy || exporting}
                >
                  {busy || exporting ? (
                    <LoaderCircle className={styles.spin} size={19} />
                  ) : (
                    <nextAction.Icon size={19} />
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
                  <ShieldCheck size={15} />
                  <span>Business checks decide the result.</span>
                </div>
              </aside>

              <section className={styles.log} aria-label="Mission log">
                <div className={styles.cardHead}>
                  <span className={styles.eyebrow}>MISSION LOG</span>
                  <button
                    className={styles.textButton}
                    onClick={() => setPanel("report")}
                    disabled={!session}
                  >
                    Full receipt
                    <ArrowUpRight size={15} />
                  </button>
                </div>
                {recentEvents.length ? (
                  <ol className={styles.logList}>
                    {recentEvents.map((item, index) => (
                      <li
                        key={item.id}
                        data-latest={index === recentEvents.length - 1}
                      >
                        <span className={styles.logDot} />
                        <div>
                          <strong>{item.title}</strong>
                          <p>{item.detail}</p>
                          <time dateTime={item.at}>
                            {new Date(item.at).toLocaleTimeString()}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.emptyNote}>
                    Each step you take is recorded here with its evidence.
                  </p>
                )}
              </section>
            </div>
          </div>

          <section className={styles.arena} ref={challengeRef}>
            <div className={styles.arenaHead}>
              <div>
                <StepTag step={3}>Challenge the repair</StepTag>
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
            <HowTo>
              Each row is a family of conditions and each square is one
              generated workload, executed against the repair selected above. A
              check means every business check passed; a cross means a customer
              outcome was wrong. Select any completed square to replay it.
            </HowTo>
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
                  <small>SELECTED CONDITION</small>
                  <strong>{selectedCell.label}</strong>
                  <p>{selectedCell.suite.conditions.join(" · ")}</p>
                </div>
                <span className={styles.checkCount}>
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

          <section className={styles.deliver}>
            <div className={styles.deliverCopy}>
              <StepTag step={5}>Keep the evidence</StepTag>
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
            <div className={styles.deliverTiles}>
              <div
                className={styles.tile}
                data-ready={witness && verified ? "true" : "false"}
              >
                <span className={styles.tileIcon}>
                  {witness && verified ? (
                    <Code2 size={21} />
                  ) : (
                    <Lock size={19} />
                  )}
                </span>
                <strong>Regression test</strong>
                <small>
                  {witness && verified
                    ? "A standalone Node.js test of this exact failure and its repair."
                    : "Unlocks once the stronger repair is verified."}
                </small>
                {witness && verified ? (
                  <button
                    className="ns-btn ns-btn-primary"
                    onClick={saveRegression}
                    disabled={exporting}
                  >
                    <ArrowDownToLine size={17} />
                    Save regression test
                  </button>
                ) : (
                  <span className={styles.tileLocked}>
                    Step 5 · Verify first
                  </span>
                )}
              </div>
              <div className={styles.tile} data-ready="true">
                <span className={styles.tileIcon}>
                  <FileCheck2 size={21} />
                </span>
                <strong>Incident receipt</strong>
                <small>
                  Conditions, checks and tested source, as HTML or JSON.
                </small>
                <button
                  className="ns-btn ns-btn-secondary"
                  onClick={() => setPanel("report")}
                >
                  <FileText size={17} />
                  Open incident receipt
                </button>
              </div>
            </div>
          </section>
        </section>
        <footer className={styles.footer}>
          <Link href="/" aria-label="Nightshift home">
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
            {(workspaceView === "ai"
              ? [
                  {
                    Icon: Lock,
                    title: "Reserve a private investigation",
                    text: "Email sign-in and an approved invitation identify the account. The server reserves its execution and inference allowance before starting provider work.",
                  },
                  {
                    Icon: Code2,
                    title: "Investigate your actual source",
                    text: "The model inspects the submitted JavaScript handler, diagnostic examples and independent execution observations. It writes a new candidate rather than selecting a reference policy.",
                  },
                  {
                    Icon: ScanLine,
                    title: "Execute and challenge the candidate",
                    text: "The installed source hash, process result, generated fixtures and independently checked business records determine whether the candidate passes.",
                  },
                  {
                    Icon: ShieldCheck,
                    title: "Certify a frozen repair",
                    text: "After the source is frozen, independent final fixtures challenge its business behavior. Custom handlers are verified only against their declared examples and relationships.",
                  },
                  {
                    Icon: FileCheck2,
                    title: "Keep the evidence",
                    text: "A private investigation record retains actual model provenance, rejected candidates and execution receipts. The Repair Passport lets the evidence leave the website.",
                  },
                ]
              : [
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
                ]
            ).map(({ Icon, title, text }) => (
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
              {workspaceView === "ai"
                ? "Source and fixture hashes bind the receipt to the exact candidate and executed corpus. A configured provider does not establish that an investigation has run."
                : "Policy and runtime fingerprints tie the outcome to the source that was tested. Displayed application delays are logical timings; execution duration measures computation."}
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
