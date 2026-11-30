"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowDownToLine,
  Bell,
  BookOpen,
  Box,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  Command,
  Database,
  ExternalLink,
  FileCheck2,
  FileText,
  FlaskConical,
  GitBranch,
  History,
  LayoutDashboard,
  ListFilter,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Moon,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Terminal,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import { SCENARIOS, getSources } from "@/lib/scenarios";
import { runExperiment } from "@/lib/engine";
import type {
  Evidence,
  ExperimentResult,
  IncidentRun,
  RunEvent,
  RunPhase,
  ScenarioId,
} from "@/lib/types";
import SourceDiff from "./source-diff";

const ServiceMap = dynamic(() => import("./service-map"), {
  ssr: false,
  loading: () => (
    <div className="topology-canvas map-loading">
      <LoaderCircle className="spin" size={20} />
    </div>
  ),
});
const ExperimentChart = dynamic(() => import("./experiment-chart"), {
  ssr: false,
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const currency = (amount: number, code = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 2,
  }).format(amount / 100);
const phaseLabels: Record<RunPhase, string> = {
  healthy: "Healthy baseline",
  detected: "Incident detected",
  investigating: "Investigating",
  testing: "Testing repair",
  verified: "Recovery verified",
  escalated: "Needs attention",
  expired: "Session expired",
};
const newEvent = (
  phase: RunPhase,
  title: string,
  detail: string,
  evidenceIds?: string[],
): RunEvent => ({
  id: crypto.randomUUID(),
  at: new Date().toISOString(),
  phase,
  title,
  detail,
  evidenceIds,
});
const newRun = (scenario: ScenarioId, seed: number): IncidentRun => ({
  id: crypto.randomUUID(),
  scenario,
  seed,
  mode: "guided",
  phase: "healthy",
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  events: [
    newEvent(
      "healthy",
      "A clean starting point",
      "A fresh, isolated workload establishes the healthy service baseline.",
    ),
  ],
  challenges: [],
  source: getSources(scenario),
  tokenUsage: 0,
});

interface Readiness {
  live: boolean;
  checks: { name: string; ready: boolean; detail: string }[];
  model?: string;
}
type Tab = "investigation" | "experiments" | "changes" | "evidence";
type Modal = "about" | "report" | "history" | "live" | null;

function Mark({ small = false }: { small?: boolean }) {
  return (
    <span className={`brand-mark ${small ? "small" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 28 28" fill="none">
        <path
          d="M5 21V7h4l10 14h4V7h-4v14L9 7H5"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function Status({ phase }: { phase: RunPhase }) {
  return (
    <span className={`status-pill ${phase}`} data-testid="run-phase">
      <span className="status-dot" />
      {phaseLabels[phase]}
    </span>
  );
}
function IconButton({
  children,
  label,
  onClick,
  className = "",
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`dialog ${wide ? "wide" : ""}`}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Tab") {
            const els = ref.current?.querySelectorAll<HTMLElement>(
              'button:not(:disabled),a[href],input,select,[tabindex="0"]',
            );
            if (els?.length) {
              const first = els[0],
                last = els[els.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }
          }
        }}
      >
        <div className="dialog-top">
          <div>
            <span className="eyebrow">NIGHTSHIFT / WORKSPACE</span>
            <h2>{title}</h2>
          </div>
          <IconButton label="Close dialog" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Workspace() {
  const [scenario, setScenario] = useState<ScenarioId>("payments");
  const [seed, setSeed] = useState(1842);
  const [run, setRun] = useState<IncidentRun | null>(null);
  const [healthy, setHealthy] = useState<ExperimentResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("investigation");
  const [modal, setModal] = useState<Modal>(null);
  const [history, setHistory] = useState<IncidentRun[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [toast, setToast] = useState("");
  const [filter, setFilter] = useState("");
  const [selectedEvidence, setSelectedEvidence] = useState<Evidence | null>(
    null,
  );
  const [selectedService, setSelectedService] = useState("");
  const [orderResult, setOrderResult] = useState<ExperimentResult | null>(null);
  const [nav, setNav] = useState("Overview");
  const [showCheckout, setShowCheckout] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const phase = run?.phase ?? "healthy";
  const activeScenario = SCENARIOS[scenario];
  const current =
    (phase === "healthy"
      ? healthy
      : (run?.challenges.at(-1) ??
        run?.verification ??
        run?.candidate?.result ??
        run?.baseline)) ?? healthy;
  const baseline = run?.baseline;
  const isActive =
    !!run && !["healthy", "verified", "escalated", "expired"].includes(phase);
  const isLive = run?.mode === "live";
  const hasViolations =
    (current?.duplicateCharges ?? 0) + (current?.incorrectPrices ?? 0) > 0;

  useEffect(() => {
    let cancelled = false;
    runExperiment(scenario, "healthy", seed)
      .then((result) => {
        if (!cancelled) setHealthy(result);
      })
      .catch(() =>
        setToast(
          "This browser could not initialize the lab. Use a current browser over HTTPS.",
        ),
      );
    return () => {
      cancelled = true;
    };
  }, [scenario, seed]);
  useEffect(() => {
    try {
      const data = JSON.parse(
        localStorage.getItem("nightshift-history") ?? "[]",
      ) as IncidentRun[];
      setHistory(
        data.filter((r) => r.id && r.source && r.mode === "guided").slice(0, 8),
      );
      const saved = JSON.parse(
        sessionStorage.getItem("nightshift-current") ?? "null",
      ) as IncidentRun | null;
      if (saved?.mode === "guided" && saved?.source) {
        setRun(saved);
        setScenario(saved.scenario);
        setSeed(saved.seed);
      }
    } catch {
      /* Corrupt browser storage is safely ignored. */
    }
    fetch("/api/status")
      .then((r) => r.json())
      .then(setReadiness)
      .catch(() => setReadiness({ live: false, checks: [] }));
  }, []);
  useEffect(() => {
    if (!run || run.mode !== "guided") return;
    try {
      sessionStorage.setItem("nightshift-current", JSON.stringify(run));
      if (["verified", "escalated"].includes(run.phase)) {
        setHistory((previous) => {
          const next = [run, ...previous.filter((r) => r.id !== run.id)].slice(
            0,
            8,
          );
          localStorage.setItem("nightshift-history", JSON.stringify(next));
          return next;
        });
      }
    } catch {
      /* The current run remains available if browser storage is full. */
    }
  }, [run]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 6500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setTab("evidence");
        sectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
        setTimeout(() => searchRef.current?.focus(), 120);
      }
      if (e.key === "Escape") {
        setModal(null);
        setSelectedEvidence(null);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (
      !run ||
      run.mode !== "live" ||
      ["verified", "escalated", "expired"].includes(run.phase)
    )
      return;
    const id = setInterval(async () => {
      try {
        const response = await fetch(`/api/runs/${run.id}`);
        if (response.ok) {
          const body = await response.json();
          setRun(body.run);
        }
      } catch {
        /* Polling reconnects on the next tick. */
      }
    }, 1800);
    return () => clearInterval(id);
  }, [run?.id, run?.mode, run?.phase]);

  const mutate = useCallback(
    (change: Partial<IncidentRun>, event?: RunEvent) =>
      setRun((previous) =>
        previous
          ? {
              ...previous,
              ...change,
              updatedAt: new Date().toISOString(),
              events: event ? [...previous.events, event] : previous.events,
            }
          : previous,
      ),
    [],
  );
  async function startGuided() {
    setBusy(true);
    try {
      const fresh = newRun(scenario, seed);
      setRun(fresh);
      setOrderResult(null);
      setSelectedService("");
      setFilter("");
      setNav("Live lab");
      setTab("investigation");
      await runExperiment(scenario, "healthy", seed);
      setToast("Your isolated lab is ready. Inject an incident to begin.");
    } catch {
      setToast("The lab could not start. Please refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  async function inject() {
    if (!run) return;
    setBusy(true);
    try {
      if (isLive) {
        const response = await fetch(`/api/runs/${run.id}/inject`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setRun(data.run);
      } else {
        const result = await runExperiment(scenario, "broken", seed);
        mutate(
          { phase: "detected", baseline: result },
          newEvent(
            "detected",
            scenario === "payments"
              ? "Transaction integrity alert"
              : "Tenant isolation alert",
            scenario === "payments"
              ? `${result.duplicateCharges} extra charges found. Successful responses are hiding an incorrect ledger.`
              : `${result.incorrectPrices} prices disagree with the authoritative catalog, despite HTTP 200 responses.`,
            result.evidence
              .filter((e) => e.level === "error")
              .slice(0, 3)
              .map((e) => e.id),
          ),
        );
      }
      setTab("investigation");
      setToast("Incident injected. Follow the evidence to investigate.");
    } catch (error) {
      setToast(
        error instanceof Error
          ? error.message
          : "Could not inject the incident.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function investigate() {
    if (!run || isLive) return;
    setBusy(true);
    setTab("investigation");
    try {
      mutate(
        { phase: "investigating" },
        newEvent(
          "investigating",
          "Follow the evidence",
          scenario === "payments"
            ? "Correlating gateway failures with committed charges and checkout retry identities."
            : "Comparing warm-cache responses with tenant-specific authoritative prices.",
          baseline?.evidence.slice(0, 2).map((e) => e.id),
        ),
      );
      await wait(450);
      mutate(
        {},
        newEvent(
          "investigating",
          scenario === "payments"
            ? "The first payment already happened"
            : "The cache forgot who was asking",
          activeScenario.fault,
          baseline?.evidence
            .filter((e) => e.level === "error")
            .slice(0, 2)
            .map((e) => e.id),
        ),
      );
      await wait(450);
      const control = await runExperiment(scenario, "control", seed);
      mutate(
        { phase: "testing", control },
        newEvent(
          "testing",
          `Comparison rejected: ${activeScenario.control.toLowerCase()}`,
          activeScenario.controlExplanation,
          control.evidence
            .filter((e) => e.level === "error")
            .slice(0, 2)
            .map((e) => e.id),
        ),
      );
      await wait(450);
      const candidate = await runExperiment(scenario, "repaired", seed);
      mutate(
        {
          candidate: {
            id: crypto.randomUUID(),
            source: run.source.after,
            sourceHash: candidate.sourceHash,
            rationale: activeScenario.repair,
            evidenceIds:
              baseline?.evidence
                .filter((e) => e.level === "error")
                .slice(0, 3)
                .map((e) => e.id) ?? [],
            result: candidate,
          },
        },
        newEvent(
          "testing",
          "A repair with a testable claim",
          activeScenario.repair,
        ),
      );
      await wait(450);
      const verification = await runExperiment(
        scenario,
        "repaired",
        seed,
        true,
      );
      mutate(
        { phase: verification.passed ? "verified" : "escalated", verification },
        newEvent(
          verification.passed ? "verified" : "escalated",
          verification.passed
            ? "Recovery earned its green light"
            : "Verification blocked recovery",
          `${verification.checks.filter((c) => c.passed).length}/${verification.checks.length} independent checks passed on ${verification.caseCount} held-out cases. The injected fault stayed enabled.`,
        ),
      );
      setToast(
        "Repair verified. Challenge it with another workload or inspect the report.",
      );
    } catch (error) {
      mutate(
        {
          phase: "escalated",
          error: error instanceof Error ? error.message : "Experiment failed.",
        },
        newEvent(
          "escalated",
          "Investigation needs attention",
          "An execution error interrupted the walkthrough. No recovery was claimed.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function challenge() {
    if (!run?.verification) return;
    setBusy(true);
    try {
      if (isLive) {
        const response = await fetch(`/api/runs/${run.id}/challenge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setRun(data.run);
      } else {
        const nextSeed =
          (crypto.getRandomValues(new Uint32Array(1))[0] % 900000) + 1000;
        const result = await runExperiment(
          scenario,
          "repaired",
          nextSeed,
          true,
        );
        mutate(
          {
            phase: result.passed ? "verified" : "escalated",
            challenges: [...run.challenges, result],
          },
          newEvent(
            result.passed ? "verified" : "escalated",
            result.passed
              ? "Challenge passed"
              : "Challenge exposed a regression",
            `Fresh workload #${nextSeed}: ${result.caseCount} held-out cases, ${result.checks.filter((c) => c.passed).length}/${result.checks.length} checks. Source ${result.sourceHash.slice(0, 10)}.`,
          ),
        );
        setToast(
          `Fresh seed #${nextSeed}: ${result.passed ? "all checks passed" : "a regression was found"}.`,
        );
      }
    } catch (error) {
      setToast(
        error instanceof Error ? error.message : "Challenge could not run.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function tryCheckout() {
    setBusy(true);
    try {
      if (isLive) {
        setToast(
          "Use the live investigation's measured HTTP results in the evidence view.",
        );
        return;
      }
      const variant =
        phase === "healthy"
          ? "healthy"
          : phase === "verified"
            ? "repaired"
            : "broken";
      const result = await runExperiment(scenario, variant, seed);
      setOrderResult(result);
      setShowCheckout(true);
    } finally {
      setBusy(false);
    }
  }
  async function startLive() {
    setBusy(true);
    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, seed }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error ?? "Live mode is unavailable.");
      setRun(data.run);
      setModal(null);
      setNav("Live lab");
    } catch (error) {
      setToast(
        error instanceof Error ? error.message : "Could not start live repair.",
      );
    } finally {
      setBusy(false);
    }
  }
  function selectScenario(id: ScenarioId) {
    if (busy) return;
    setScenario(id);
    setRun(null);
    setOrderResult(null);
    setSelectedService("");
    setFilter("");
    try {
      sessionStorage.removeItem("nightshift-current");
    } catch {}
    setTab("investigation");
  }
  function download(format: "json" | "md") {
    if (!run) return;
    const report = {
      ...run,
      disclosure:
        run.mode === "guided"
          ? "Executable deterministic browser model. No AI calls. Latencies are modeled; durationMs is measured computation time. Known repair is selected by the walkthrough. Synthetic transactions only."
          : "Live source repair. Inspect evidence for actual HTTP measurements and model usage.",
      historicalImpact:
        "Baseline duplicate charges remain incident impact; verification uses isolated new workload state and does not refund earlier charges.",
    };
    const body =
      format === "json"
        ? JSON.stringify(report, null, 2)
        : `# NIGHTSHIFT incident report\n\nRun: ${run.id}\nMode: ${run.mode}\nScenario: ${SCENARIOS[run.scenario].title}\nSeed: ${run.seed}\nVerdict: ${phaseLabels[run.phase]}\n\n${report.disclosure}\n\n## Finding\n${run.mode === "live" ? (run.candidate?.rationale ?? "Not established.") : SCENARIOS[run.scenario].fault}\n\n## Repair\n${run.candidate?.rationale ?? "No candidate yet."}\n\nSource SHA-256: ${run.candidate?.sourceHash ?? "unavailable"}\n\n## Independent checks\n${run.verification?.checks.map((c) => `- ${c.passed ? "PASS" : "FAIL"}: ${c.label} — ${c.detail}`).join("\n") ?? "Not yet executed."}\n\n## Timeline\n${run.events.map((e) => `- ${e.at}: ${e.title} — ${e.detail}`).join("\n")}\n\n${report.historicalImpact}\n`;
    const url = URL.createObjectURL(
      new Blob([body], {
        type: format === "json" ? "application/json" : "text/markdown",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `nightshift-${run.id.slice(0, 8)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }
  function openTab(next: Tab) {
    setTab(next);
    setNav(next === "evidence" ? "Evidence" : "Overview");
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const allEvidence =
    tab === "evidence"
      ? [...(run?.verification?.evidence ?? []), ...(baseline?.evidence ?? [])]
      : (baseline?.evidence ?? healthy?.evidence ?? []);
  const filteredEvidence = allEvidence
    .filter((e) =>
      `${e.id} ${e.message} ${e.service} ${e.traceId}`
        .toLowerCase()
        .includes(filter.toLowerCase()),
    )
    .filter(
      (e) =>
        !selectedService ||
        e.service
          .toLowerCase()
          .includes(
            selectedService
              .toLowerCase()
              .replace(/ /g, "-")
              .replace("payment-ledger", "payment-provider")
              .replace("catalog-service", "catalog-api")
              .replace("price-cache", "catalog-api"),
          ),
    );
  const experimentResults = [
    baseline,
    run?.control,
    run?.candidate?.result,
  ].filter((r): r is ExperimentResult => !!r);
  const latestChallenge = run?.challenges.at(-1);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Nightshift home">
          <Mark />
          <span>
            NIGHTSHIFT<span className="brand-period">.</span>
          </span>
        </a>
        <div className="workspace-switch">
          <span className="workspace-avatar">S</span>
          <div>
            <strong>Sandbox workspace</strong>
            <small>Reliability, under observation</small>
          </div>
          <ChevronDown size={13} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav aria-label="Main navigation">
          {[
            { label: "Overview", icon: LayoutDashboard },
            { label: "Live lab", icon: FlaskConical },
            { label: "Incidents", icon: History },
            { label: "Evidence", icon: Database },
          ].map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${nav === label ? "active" : ""}`}
              onClick={() => {
                setNav(label);
                if (label === "Incidents") setModal("history");
                else if (label === "Evidence") openTab("evidence");
                else if (label === "Live lab")
                  document
                    .getElementById("incident-launcher")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                else window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <Icon size={17} strokeWidth={1.7} />
              <span>{label}</span>
              {label === "Incidents" && history.length > 0 && (
                <small className="nav-count">{history.length}</small>
              )}
              {label === "Live lab" && <span className="tiny-tag">TRY IT</span>}
            </button>
          ))}
        </nav>
        <span className="nav-label second">RESOURCES</span>
        <button className="nav-item" onClick={() => setModal("about")}>
          <BookOpen size={17} strokeWidth={1.7} />
          How it works
          <ExternalLink size={12} className="nav-end" />
        </button>
        <button className="nav-item" onClick={() => setModal("live")}>
          <Settings2 size={17} strokeWidth={1.7} />
          Live configuration
        </button>
        <div className="sidebar-bottom">
          <div className="quiet-card">
            <div className="quiet-icon">
              <Moon size={18} />
              <span>
                Let the evidence do
                <br />
                the night shift.
              </span>
            </div>
            <p>Good fixes come with receipts.</p>
            <button onClick={() => setModal("about")}>
              Meet your on-call lab
              <ChevronRight size={13} />
            </button>
          </div>
          <button className="profile" onClick={() => setModal("about")}>
            <span className="profile-avatar">YO</span>
            <div>
              <strong>Your workspace</strong>
              <small>Guest engineer</small>
            </div>
            <MoreHorizontal size={17} />
          </button>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <span className="mobile-brand">
              <Mark small />
            </span>
            <span>Workspace</span>
            <ChevronRight size={12} />
            <strong>{nav}</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="search-trigger"
              onClick={() => {
                openTab("evidence");
                setTimeout(() => searchRef.current?.focus(), 150);
              }}
            >
              <Search size={14} />
              <span>Find evidence...</span>
              <kbd>⌘ K</kbd>
            </button>
            <span className="topbar-divider" />
            <IconButton
              label="About Nightshift"
              onClick={() => setModal("about")}
            >
              <CircleHelp size={17} />
            </IconButton>
            <button
              className="top-avatar"
              aria-label="Open workspace information"
              onClick={() => setModal("about")}
            >
              YO
            </button>
          </div>
        </header>

        <main className="workspace-main">
          <div className="page-kicker">
            <span className="eyebrow">
              <span className="green-line" />
              THE ON-CALL REPAIR LAB
            </span>
            <button className="mode-label" onClick={() => setModal("live")}>
              <span
                className={`status-dot ${isLive ? "healthy" : "neutral"}`}
              />
              {isLive ? "Live AI repair" : "Guided lab"}
              <ChevronDown size={12} />
            </button>
          </div>
          <section className="page-intro">
            <div>
              <h1>
                Recovery, with receipts<span>.</span>
              </h1>
              <p>
                Break a service. Follow the investigation.
                <br className="mobile-break" /> Make the repair prove itself.
              </p>
            </div>
            <button
              className="button secondary report-button"
              data-testid="incident-report"
              onClick={() => setModal("report")}
            >
              <FileText size={15} />
              Incident report
              <ExternalLink size={12} />
            </button>
          </section>

          <div className="workspace-status">
            <div>
              <span className={`status-light ${isActive ? "alert" : ""}`} />
              <span>
                {phase === "verified"
                  ? "The repair passed independent verification"
                  : isActive
                    ? "An incident is active in your isolated workspace"
                    : "A small system. A real reliability question."}
              </span>
            </div>
            <span className="mono subtle">
              {run
                ? `RUN ${run.id.slice(0, 8).toUpperCase()}`
                : "NO PRODUCTION SYSTEMS CONNECTED"}
            </span>
          </div>

          <section className="metrics-grid" aria-label="Service measurements">
            <Metric
              label="HTTP success"
              value={current ? `${current.successRate}%` : "—"}
              icon={<Activity size={16} />}
              badge={isActive ? "Responses ≠ correctness" : "Observed workload"}
              badgeTone={isActive ? "amber" : "neutral"}
            >
              <span className="mini-spark">
                <svg viewBox="0 0 130 27">
                  <path
                    d={
                      isActive
                        ? "M1 9L18 9L23 18L28 6L38 17L49 8L61 9L68 22L75 7L89 9L95 18L104 8L129 9"
                        : "M1 18L16 18L24 13L31 16L44 12L50 15L61 8L72 10L81 6L88 10L100 5L112 7L129 3"
                    }
                  />
                </svg>
              </span>
            </Metric>
            <Metric
              label={
                scenario === "payments" ? "Extra charges" : "Incorrect prices"
              }
              value={String(
                scenario === "payments"
                  ? (current?.duplicateCharges ?? 0)
                  : (current?.incorrectPrices ?? 0),
              )}
              icon={<GitBranch size={16} />}
              badge={
                hasViolations
                  ? "Business invariant failed"
                  : "No integrity violations"
              }
              badgeTone={hasViolations ? "amber" : "green"}
            >
              <span className="metric-context">
                {scenario === "payments"
                  ? "One order. One charge."
                  : "Every tenant gets their own price."}
              </span>
            </Metric>
            <Metric
              label="Business checks"
              value={
                current
                  ? `${current.checks.filter((c) => c.passed).length} / ${current.checks.length}`
                  : "—"
              }
              icon={<ShieldCheck size={16} />}
              badge={
                phase === "verified"
                  ? "Independently verified"
                  : "Deterministic verifier"
              }
              badgeTone={phase === "verified" ? "green" : "neutral"}
            >
              <span className="check-bars">
                {(
                  current?.checks ??
                  Array.from({ length: 5 }, (_, i) => ({
                    passed: true,
                    id: String(i),
                  }))
                ).map((c) => (
                  <i key={c.id} className={c.passed ? "pass" : "fail"} />
                ))}
              </span>
            </Metric>
            <Metric
              label="Workload cases"
              value={String(current?.caseCount ?? 24)}
              icon={<FlaskConical size={16} />}
              badge={
                phase === "verified"
                  ? "Held-out verification set"
                  : "Repeatable by seed"
              }
              badgeTone="neutral"
            >
              <span className="metric-context mono">
                SEED #{latestChallenge?.seed ?? seed}
              </span>
            </Metric>
          </section>

          <div className="system-grid">
            <section className="panel topology-panel">
              <div className="panel-heading">
                <div>
                  <h2>
                    Inside the system{" "}
                    <span className="count-tag">4 services</span>
                  </h2>
                  <p>Follow the request. Find where the story changes.</p>
                </div>
                <IconButton
                  label="Explore service evidence"
                  onClick={() => openTab("evidence")}
                >
                  <Maximize2 size={15} />
                </IconButton>
              </div>
              <ServiceMap
                phase={phase}
                scenario={scenario}
                onSelect={(service) => {
                  setSelectedService(service);
                  openTab("evidence");
                  setToast(
                    `Inspecting ${service}. Clear the service filter to see all evidence.`,
                  );
                }}
              />
              <div className="topology-footer">
                <span>
                  <i className="status-dot healthy" />
                  Healthy
                </span>
                <span>
                  <i className="status-dot degraded" />
                  Degraded
                </span>
                <div className="footer-right">
                  <LockKeyhole size={11} />
                  Isolated test environment
                </div>
              </div>
            </section>

            <section className="panel incident-launcher" id="incident-launcher">
              <div className="launcher-header">
                <span className="square-icon">
                  <FlaskConical size={17} />
                </span>
                <span className="eyebrow">CONTROLLED CHAOS</span>
                <span className="step-tag">
                  {phase === "healthy"
                    ? "01"
                    : phase === "verified"
                      ? "04"
                      : phase === "detected"
                        ? "02"
                        : "03"}{" "}
                  / 04
                </span>
              </div>
              <h2>
                {phase === "verified"
                  ? "Trust is a test result."
                  : phase === "detected"
                    ? "The status code lied."
                    : busy
                      ? "Let’s follow the evidence."
                      : "What could go wrong?"}
              </h2>
              <p>
                {phase === "verified"
                  ? "The fix survived the fault. Give it a fresh workload and make it prove itself again."
                  : phase === "detected"
                    ? "The system is responding. Its business checks tell a different story."
                    : "Choose an incident. The application is small. The failure mode is not."}
              </p>
              <div
                className="scenario-options"
                role="group"
                aria-label="Incident scenario"
              >
                <button
                  data-testid="scenario-payments"
                  aria-pressed={scenario === "payments"}
                  className={scenario === "payments" ? "selected" : ""}
                  onClick={() => selectScenario("payments")}
                  disabled={busy}
                >
                  <span className="radio-ring" />
                  <span>
                    Payment retries<small>Lost acknowledgements</small>
                  </span>
                  <GitBranch size={15} />
                </button>
                <button
                  data-testid="scenario-cache"
                  aria-pressed={scenario === "cache"}
                  className={scenario === "cache" ? "selected" : ""}
                  onClick={() => selectScenario("cache")}
                  disabled={busy}
                >
                  <span className="radio-ring" />
                  <span>
                    Tenant cache<small>Silent price corruption</small>
                  </span>
                  <Database size={15} />
                </button>
              </div>
              <div className="seed-row">
                <span className="mono">WORKLOAD #{seed}</span>
                <button
                  aria-label="Randomize workload seed"
                  title="Randomize workload seed"
                  disabled={busy || !!run}
                  onClick={() =>
                    setSeed(
                      (crypto.getRandomValues(new Uint32Array(1))[0] % 9000) +
                        1000,
                    )
                  }
                >
                  <Shuffle size={12} />
                  Randomize
                </button>
              </div>
              {!run ? (
                <button
                  className="button primary full"
                  data-testid="start-guided"
                  disabled={busy}
                  onClick={startGuided}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Play size={15} fill="currentColor" />
                  )}
                  Start guided lab
                </button>
              ) : phase === "healthy" ? (
                <button
                  className="button primary full"
                  data-testid="inject-incident"
                  disabled={busy || (isLive && !baseline)}
                  onClick={inject}
                >
                  {busy || (isLive && !baseline) ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Zap size={16} />
                  )}
                  {isLive && !baseline
                    ? "Preparing live baseline"
                    : "Inject incident"}
                </button>
              ) : phase === "detected" && !isLive ? (
                <button
                  className="button primary full"
                  data-testid="run-investigation"
                  disabled={busy}
                  onClick={investigate}
                >
                  <Search size={16} />
                  Run investigation
                </button>
              ) : phase === "verified" ? (
                <button
                  className="button primary full"
                  data-testid="challenge-repair"
                  disabled={busy}
                  onClick={challenge}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <ShieldCheck size={16} />
                  )}
                  Challenge the repair
                </button>
              ) : (
                <button
                  className="button primary full"
                  disabled={busy || isLive}
                  onClick={startGuided}
                >
                  {busy || isLive ? (
                    <>
                      <LoaderCircle className="spin" size={16} />
                      Investigation in progress
                    </>
                  ) : (
                    <>
                      <RotateCcw size={15} />
                      Reset lab
                    </>
                  )}
                </button>
              )}
              <div className="launcher-disclosure">
                <LockKeyhole size={11} />
                {isLive
                  ? "Real AI · isolated source repair"
                  : "Browser execution · no AI calls · synthetic data"}
              </div>
            </section>
          </div>

          <section className="panel investigation-panel" ref={sectionRef}>
            <div className="investigation-header">
              <div className="investigation-title">
                <span className={`square-icon ${isActive ? "amber" : ""}`}>
                  <Terminal size={17} />
                </span>
                <div>
                  <h2>
                    {run
                      ? activeScenario.title
                      : "An incident is a story. Follow the evidence."}
                  </h2>
                  <span>
                    {run ? (
                      <>
                        <span className="mono">
                          INC-{run.id.slice(0, 4).toUpperCase()}
                        </span>
                        <span className="dot-divider">·</span>
                        {isLive
                          ? "Model-driven investigation"
                          : "Guided investigation"}
                      </>
                    ) : (
                      "Your investigation will appear here when you start the lab."
                    )}
                  </span>
                </div>
              </div>
              <Status phase={phase} />
            </div>
            <div
              className="tabs"
              role="tablist"
              aria-label="Investigation views"
            >
              {[
                { id: "investigation", label: "Investigation", icon: Activity },
                { id: "experiments", label: "Experiments", icon: FlaskConical },
                { id: "changes", label: "Code changes", icon: Code2 },
                { id: "evidence", label: "Raw evidence", icon: Database },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`panel-${id}`}
                  className={tab === id ? "active" : ""}
                  onClick={() => {
                    setTab(id as Tab);
                    if (id !== "evidence") {
                      setSelectedService("");
                      setFilter("");
                    }
                  }}
                >
                  <Icon size={14} />
                  {label}
                  {id === "evidence" && baseline && (
                    <span>{baseline.evidence.length}</span>
                  )}
                  {id === "experiments" && experimentResults.length > 0 && (
                    <span>{experimentResults.length}</span>
                  )}
                </button>
              ))}
            </div>

            <div
              className="tab-content"
              role="tabpanel"
              id={`panel-${tab}`}
              aria-label={`${tab} view`}
            >
              {tab === "investigation" && (
                <div className="investigation-grid">
                  <div className="timeline">
                    {!run ? (
                      <>
                        <div className="timeline-entry preview-entry">
                          <span className="timeline-symbol">
                            <Radio size={14} />
                          </span>
                          <div>
                            <div className="timeline-entry-title">
                              <strong>Listening for the first signal</strong>
                              <span>READY</span>
                            </div>
                            <p>
                              Start an isolated lab, inject a fault, then follow
                              the investigation from symptom to independently
                              verified repair.
                            </p>
                            <div className="evidence-chips">
                              <span>
                                <Activity size={11} />
                                Actual outcomes
                              </span>
                              <span>
                                <Code2 size={11} />
                                Inspectable changes
                              </span>
                              <span>
                                <ShieldCheck size={11} />
                                Independent checks
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="empty-timeline">
                          <span />
                          <span />
                          <span />
                        </div>
                        <div className="timeline-wait">
                          <i className="status-dot neutral" />
                          Waiting for your first incident
                        </div>
                      </>
                    ) : (
                      run.events.map((event, index) => (
                        <div
                          className={`timeline-entry ${event.phase}`}
                          key={event.id}
                        >
                          <span className={`timeline-symbol ${event.phase}`}>
                            {event.phase === "verified" ? (
                              <Check size={14} />
                            ) : event.phase === "detected" ? (
                              <TriangleAlert size={14} />
                            ) : event.phase === "testing" ? (
                              <FlaskConical size={14} />
                            ) : event.phase === "healthy" ? (
                              <Radio size={14} />
                            ) : (
                              <Search size={14} />
                            )}
                          </span>
                          <div>
                            <div className="timeline-entry-title">
                              <strong>{event.title}</strong>
                              <span className="mono">
                                {new Date(event.at).toLocaleTimeString(
                                  "en-GB",
                                  {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    second: "2-digit",
                                  },
                                )}
                              </span>
                            </div>
                            <p>{event.detail}</p>
                            {event.evidenceIds &&
                              event.evidenceIds.length > 0 && (
                                <div className="evidence-chips">
                                  {event.evidenceIds.slice(0, 2).map((id) => (
                                    <button
                                      key={id}
                                      onClick={() => {
                                        setTab("evidence");
                                        setSelectedService("");
                                        setFilter(id);
                                      }}
                                    >
                                      <Database size={10} />
                                      {id}
                                    </button>
                                  ))}
                                </div>
                              )}
                            {event.phase === "testing" &&
                              event.title.startsWith("Comparison rejected") && (
                                <div className="rejected-inline">
                                  <X size={12} />
                                  <span>
                                    HTTP health cannot overrule a failed
                                    business check.
                                  </span>
                                  <button onClick={() => setTab("experiments")}>
                                    Inspect test
                                    <ChevronRight size={11} />
                                  </button>
                                </div>
                              )}
                            {index === run.events.length - 1 && busy && (
                              <span className="working-label">
                                <span className="loading-dots">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                                Executing the next experiment
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <aside className="verification-aside">
                    <div className="aside-heading">
                      <ShieldCheck size={16} />
                      <h3>Recovery contract</h3>
                      <span className="count-tag">
                        {current?.checks.length ?? 5} checks
                      </span>
                    </div>
                    <p>
                      A green response is a beginning.
                      <br />
                      Correct outcomes are the finish line.
                    </p>
                    <div className="contract-checks">
                      {current?.checks.map((check) => (
                        <div
                          key={check.id}
                          className={check.passed ? "passed" : "failed"}
                        >
                          <span>
                            {check.passed ? (
                              <Check size={11} />
                            ) : (
                              <X size={11} />
                            )}
                          </span>
                          <span>{check.label}</span>
                        </div>
                      ))}
                    </div>
                    <div className="independence-note">
                      <LockKeyhole size={12} />
                      <span>
                        {isLive
                          ? "The repair agent cannot edit the verifier."
                          : "Checks run separately from the guided repair selection."}
                      </span>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setModal("about")}
                    >
                      Why independent verification?
                      <ExternalLink size={11} />
                    </button>
                  </aside>
                </div>
              )}

              {tab === "experiments" && (
                <div className="experiments-view">
                  {experimentResults.length === 0 ? (
                    <Empty
                      icon={<FlaskConical size={24} />}
                      title="Every repair starts as a hypothesis."
                      text="Inject an incident and run the investigation to compare the same workload across different interventions."
                    />
                  ) : (
                    <>
                      <div className="experiment-heading">
                        <div>
                          <h3>Same workload. Different outcomes.</h3>
                          <p>
                            The fault stays enabled. The source change has to
                            earn the result.
                          </p>
                        </div>
                        <span className="mono tiny">
                          SEED #{seed} · {baseline?.caseCount} CASES
                        </span>
                      </div>
                      <div className="experiment-cards">
                        {experimentResults.map((result) => (
                          <div
                            key={result.variant}
                            className={`experiment-card ${result.passed ? "passed" : "failed"}`}
                            data-testid={`experiment-${result.variant === "broken" ? "baseline" : result.variant === "control" ? "control" : "candidate"}`}
                          >
                            <div>
                              <span className="eyebrow">
                                {result.variant === "broken"
                                  ? "BASELINE"
                                  : result.variant === "control"
                                    ? "NAIVE COMPARISON"
                                    : "REPAIR CANDIDATE"}
                              </span>
                              <span
                                className={`result-tag ${result.passed ? "pass" : "fail"}`}
                              >
                                {result.passed ? (
                                  <Check size={11} />
                                ) : (
                                  <X size={11} />
                                )}{" "}
                                {result.passed ? "Passed" : "Rejected"}
                              </span>
                            </div>
                            <h4>
                              {result.variant === "broken"
                                ? "Leave it broken"
                                : result.variant === "control"
                                  ? activeScenario.control
                                  : scenario === "payments"
                                    ? "Preserve operation identity"
                                    : "Scope the cache key"}
                            </h4>
                            <dl>
                              <div>
                                <dt>HTTP success</dt>
                                <dd>{result.successRate}%</dd>
                              </div>
                              <div>
                                <dt>
                                  {scenario === "payments"
                                    ? "Extra charges"
                                    : "Wrong prices"}
                                </dt>
                                <dd
                                  className={
                                    result.duplicateCharges +
                                      result.incorrectPrices >
                                    0
                                      ? "error-text"
                                      : "success-text"
                                  }
                                >
                                  {scenario === "payments"
                                    ? result.duplicateCharges
                                    : result.incorrectPrices}
                                </dd>
                              </div>
                              <div>
                                <dt>Business checks</dt>
                                <dd>
                                  {result.checks.filter((c) => c.passed).length}
                                  /{result.checks.length}
                                </dd>
                              </div>
                              <div>
                                <dt>
                                  p95{" "}
                                  {result.clock === "modeled"
                                    ? "(modeled)"
                                    : "(HTTP)"}
                                </dt>
                                <dd>{result.p95Ms} ms</dd>
                              </div>
                            </dl>
                            <span className="source-hash mono">
                              <GitBranch size={10} />
                              {result.sourceHash.slice(0, 12)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="experiment-details">
                        <div>
                          <h4>
                            Responses and correctness tell different stories
                          </h4>
                          <ExperimentChart results={experimentResults} />
                        </div>
                        <div className="holdout-card">
                          <FileCheck2 size={22} />
                          <h4>
                            {run?.verification
                              ? `${run.verification.caseCount} cases the repair did not see.`
                              : "Verification is a separate step."}
                          </h4>
                          <p>
                            {run?.verification
                              ? `${run.verification.checks.filter((c) => c.passed).length}/${run.verification.checks.length} invariant checks passed on the held-out workload. ${run.challenges.length} additional challenge${run.challenges.length === 1 ? "" : "s"} executed.`
                              : "A candidate must pass held-out requests before recovery can be declared."}
                          </p>
                          {run?.verification && (
                            <button
                              className="button secondary"
                              onClick={challenge}
                              disabled={busy}
                            >
                              <Shuffle size={13} />
                              Try a fresh workload
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === "changes" && (
                <div className="changes-view">
                  <div className="experiment-heading">
                    <div>
                      <h3>A small change. A measurable difference.</h3>
                      <p>
                        {run?.candidate
                          ? run.candidate.rationale
                          : "The application policy is inspectable. The guided walkthrough applies this known repair."}
                      </p>
                    </div>
                    <span className="small-label">
                      <GitBranch size={12} />
                      {run?.candidate
                        ? "Tested source"
                        : "Known repair preview"}
                    </span>
                  </div>
                  <SourceDiff
                    before={run?.source.before ?? getSources(scenario).before}
                    after={
                      run?.candidate?.source ??
                      run?.source.after ??
                      getSources(scenario).after
                    }
                    file={activeScenario.file}
                  />
                  <div className="source-note">
                    <LockKeyhole size={12} />
                    <span>
                      {isLive
                        ? "Generated source runs inside Vercel Sandbox. Trusted payment state and verification stay outside."
                        : "Guided mode executes corresponding policy logic in the browser; this is a known repair, not an AI-generated patch."}
                    </span>
                  </div>
                </div>
              )}

              {tab === "evidence" && (
                <div className="evidence-view">
                  <div className="evidence-toolbar">
                    <div className="evidence-search">
                      <Search size={14} />
                      <input
                        ref={searchRef}
                        placeholder="Filter by trace, service, or message..."
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        aria-label="Filter evidence"
                      />
                      {filter && (
                        <button
                          aria-label="Clear evidence search"
                          onClick={() => setFilter("")}
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                    {selectedService && (
                      <button
                        className="filter-chip"
                        onClick={() => setSelectedService("")}
                      >
                        {selectedService}
                        <X size={11} />
                      </button>
                    )}
                    <span className="mono tiny">
                      {filteredEvidence.length} EVENTS
                    </span>
                  </div>
                  <div className="evidence-table-wrap">
                    <table className="evidence-table">
                      <thead>
                        <tr>
                          <th>LEVEL</th>
                          <th>SERVICE</th>
                          <th>OBSERVATION</th>
                          <th>TRACE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredEvidence.slice(0, 100).map((e, index) => (
                          <tr
                            key={`${e.id}-${index}`}
                            onClick={() => setSelectedEvidence(e)}
                            tabIndex={0}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") setSelectedEvidence(e);
                            }}
                            aria-label={`Inspect ${e.id}`}
                          >
                            <td>
                              <span className={`log-level ${e.level}`}>
                                {e.level.toUpperCase()}
                              </span>
                            </td>
                            <td className="mono">{e.service}</td>
                            <td>{e.message}</td>
                            <td className="mono">{e.traceId.slice(0, 18)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredEvidence.length === 0 && (
                      <Empty
                        icon={<Search size={23} />}
                        title="No matching evidence"
                        text="Clear your filters or start a workload to collect observations."
                      />
                    )}
                  </div>
                  <div className="evidence-footnote">
                    {isLive
                      ? "Captured service observations"
                      : "Browser model observations"}{" "}
                    · Select a row to inspect its raw record · Maximum 100 rows
                    shown
                  </div>
                </div>
              )}
            </div>
            <div className="investigation-footer">
              <span>
                <LockKeyhole size={11} />
                {isLive
                  ? "Source changes are isolated from the verifier"
                  : "Guided execution · deterministic model · no model calls"}
              </span>
              <button onClick={() => setShowCheckout(!showCheckout)}>
                <Box size={12} />
                {showCheckout
                  ? "Hide test application"
                  : "Open test application"}
                <ChevronDown size={11} />
              </button>
            </div>
          </section>

          {showCheckout && (
            <section className="panel checkout-panel">
              <div className="panel-heading">
                <div>
                  <h2>
                    The test application{" "}
                    <span className="count-tag">SYNTHETIC</span>
                  </h2>
                  <p>
                    Run the current policy and inspect actual model transaction
                    outcomes.
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={tryCheckout}
                  disabled={busy || isLive}
                >
                  <Play size={13} />
                  Run checkout workload
                </button>
              </div>
              {orderResult ? (
                <div className="transaction-table">
                  <table>
                    <thead>
                      <tr>
                        <th>ORDER / REQUEST</th>
                        <th>TENANT</th>
                        <th>AMOUNT</th>
                        <th>
                          {scenario === "payments" ? "CHARGES" : "EXPECTED"}
                        </th>
                        <th>OUTCOME</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderResult.transactions
                        .slice(0, 8)
                        .map((row, index) => (
                          <tr key={`${row.id}-${index}`}>
                            <td className="mono">{row.id}</td>
                            <td>{row.tenant}</td>
                            <td>{currency(row.amount, row.currency)}</td>
                            <td>
                              {scenario === "payments"
                                ? row.charges
                                : currency(row.expectedAmount, row.currency)}
                            </td>
                            <td>
                              <span
                                className={`transaction-status ${row.status}`}
                              >
                                {row.status === "fulfilled"
                                  ? "Correct"
                                  : row.status === "incorrect"
                                    ? "Incorrect"
                                    : "Failed"}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  <p className="evidence-footnote">
                    First 8 outcomes shown · {orderResult.caseCount} workload
                    cases · No real money moves
                  </p>
                </div>
              ) : (
                <div className="checkout-empty">
                  <Box size={25} />
                  <div>
                    <h3>A tiny store with a consequential bug.</h3>
                    <p>
                      Exercise the current service policy. Responses and ledger
                      outcomes are checked separately.
                    </p>
                  </div>
                  <button
                    className="text-button"
                    onClick={tryCheckout}
                    disabled={busy || isLive}
                  >
                    Run a workload
                    <Play size={12} />
                  </button>
                </div>
              )}
            </section>
          )}

          <div className="bottom-note">
            <span>
              <Mark small />
              Built for the moment after “it should be fixed.”
            </span>
            <button onClick={() => setModal("about")}>
              How NIGHTSHIFT verifies recovery
              <ExternalLink size={11} />
            </button>
          </div>
        </main>
        <footer className="app-footer">
          <span>
            <span className="status-dot neutral" />
            {isLive ? "Live isolated application" : "Executable guided lab"}
          </span>
          <span>
            {isLive
              ? "Wall-clock HTTP measurements"
              : "Modeled latency is labeled · computation time is measured"}
          </span>
          <span className="mono">NIGHTSHIFT / v1.0</span>
        </footer>
      </div>

      {modal === "about" && (
        <Dialog
          title="A fix is a claim. Recovery is evidence."
          onClose={() => setModal(null)}
        >
          <div className="about-body">
            <div className="about-lead">
              <Mark />
              <p>
                NIGHTSHIFT is an on-call repair lab for the failures that a
                green dashboard can miss.
              </p>
            </div>
            <div className="how-steps">
              {[
                {
                  icon: Zap,
                  title: "Break a working service",
                  text: "Choose a payment retry or tenant-cache incident. A seeded workload produces inspectable incorrect outcomes.",
                },
                {
                  icon: Search,
                  title: "Follow the investigation",
                  text: "Read the traces, compare an obvious intervention, and inspect the exact source change.",
                },
                {
                  icon: ShieldCheck,
                  title: "Make recovery prove itself",
                  text: "Independent invariant checks test the repair, then a fresh workload can challenge it again.",
                },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title}>
                  <span className="square-icon">
                    <Icon size={18} />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="disclosure-box">
              <strong>What you are running</strong>
              <p>
                The guided lab executes a deterministic application model in
                your browser. It uses known repair policies and makes no AI
                calls. Latency is modeled; computation time is measured. Live
                mode requires configured free cloud accounts and a successful
                smoke test.
              </p>
              <p>
                All money, tenants, and transaction records are synthetic. A
                repaired policy prevents new duplicates; it does not refund
                historical charges.
              </p>
            </div>
            <button
              className="button primary"
              onClick={() => {
                setModal(null);
                document
                  .getElementById("incident-launcher")
                  ?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
            >
              <FlaskConical size={15} />
              Explore the lab
            </button>
          </div>
        </Dialog>
      )}

      {modal === "live" && (
        <Dialog
          title="Live repair configuration"
          onClose={() => setModal(null)}
        >
          <div className="about-body">
            <p className="dialog-description">
              Live mode uses a real model, an isolated application, and an
              independent verifier. The guided lab is available without
              accounts.
            </p>
            <div className="readiness-heading">
              <span
                className={`status-pill ${readiness?.live ? "verified" : "healthy"}`}
              >
                <span className="status-dot" />
                {readiness?.live
                  ? "Ready for live repair"
                  : "Guided mode is available"}
              </span>
            </div>
            <div className="readiness-list">
              {readiness?.checks?.length ? (
                readiness.checks.map((c) => (
                  <div key={c.name}>
                    <span className={c.ready ? "ready-check" : "pending-check"}>
                      {c.ready ? <Check size={14} /> : <Clock3 size={14} />}
                    </span>
                    <div>
                      <strong>{c.name}</strong>
                      <p>{c.detail}</p>
                    </div>
                  </div>
                ))
              ) : (
                <p>
                  Live configuration has not been connected. The guided lab
                  needs no credentials.
                </p>
              )}
            </div>
            <div className="disclosure-box">
              <strong>Free services only</strong>
              <p>
                Vercel Hobby, Groq Free, and Neon Free. Public live runs are
                quota-limited. Cloud keys stay on the server and are never sent
                to the browser.
              </p>
            </div>
            {readiness?.live ? (
              <button
                className="button primary"
                onClick={startLive}
                disabled={busy}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <Sparkles size={15} />
                )}
                Start live AI repair
              </button>
            ) : (
              <button
                className="button primary"
                onClick={() => {
                  setModal(null);
                  startGuided();
                }}
              >
                <Play size={14} />
                Start guided lab
              </button>
            )}
          </div>
        </Dialog>
      )}

      {modal === "history" && (
        <Dialog title="Your incident notebook" onClose={() => setModal(null)}>
          <div className="about-body">
            {history.length === 0 ? (
              <Empty
                icon={<History size={26} />}
                title="A clean incident notebook."
                text="Completed guided investigations are saved in this browser. Start your first lab to create an incident receipt."
              />
            ) : (
              <>
                <p className="dialog-description">
                  Saved in this browser. Each receipt retains its workload,
                  evidence, and source version.
                </p>
                <div className="history-list">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setRun(item);
                        setScenario(item.scenario);
                        setSeed(item.seed);
                        setModal(null);
                        setTab("investigation");
                        setNav("Overview");
                      }}
                    >
                      <span className="square-icon">
                        <FileCheck2 size={17} />
                      </span>
                      <div>
                        <strong>{SCENARIOS[item.scenario].title}</strong>
                        <small>
                          Seed #{item.seed} ·{" "}
                          {new Date(item.startedAt).toLocaleDateString()} ·{" "}
                          {item.mode}
                        </small>
                      </div>
                      <Status phase={item.phase} />
                      <ChevronRight size={13} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}

      {modal === "report" && (
        <Dialog
          title="The recovery receipt"
          onClose={() => setModal(null)}
          wide
        >
          <div className="about-body">
            {!run ? (
              <Empty
                icon={<FileText size={28} />}
                title="First, give us something to investigate."
                text="Start a lab and inject an incident. Its evidence, experiments, and verification results will appear in this report."
              />
            ) : (
              <>
                <div className="report-summary">
                  <div>
                    <span className="eyebrow">
                      INCIDENT {run.id.slice(0, 8).toUpperCase()}
                    </span>
                    <h3>{activeScenario.title}</h3>
                    <span className="mono subtle">
                      Seed #{run.seed} ·{" "}
                      {run.mode === "guided"
                        ? "Guided browser execution"
                        : "Live AI source repair"}
                    </span>
                  </div>
                  <Status phase={run.phase} />
                </div>
                <div className="report-numbers">
                  <div>
                    <span>Diagnostic cases</span>
                    <strong>{run.baseline?.caseCount ?? 0}</strong>
                  </div>
                  <div>
                    <span>Held-out cases</span>
                    <strong>{run.verification?.caseCount ?? 0}</strong>
                  </div>
                  <div>
                    <span>Fresh challenges</span>
                    <strong>{run.challenges.length}</strong>
                  </div>
                  <div>
                    <span>Model tokens</span>
                    <strong>{run.tokenUsage.toLocaleString()}</strong>
                  </div>
                </div>
                <div className="report-section">
                  <h4>Finding</h4>
                  <p>
                    {run.phase === "healthy"
                      ? "No incident injected yet."
                      : run.mode === "live"
                        ? (run.candidate?.rationale ??
                          "The live investigation has not established a finding yet.")
                        : activeScenario.fault}
                  </p>
                  <h4>Applied repair</h4>
                  <p>
                    {run.candidate?.rationale ??
                      "No candidate has been applied."}
                  </p>
                  {run.candidate && (
                    <code className="hash-block">
                      SHA-256 {run.candidate.sourceHash}
                    </code>
                  )}
                </div>
                <div className="report-section">
                  <h4>Independent verification</h4>
                  {run.verification ? (
                    <div className="report-checks">
                      {run.verification.checks.map((c) => (
                        <div key={c.id}>
                          <span
                            className={c.passed ? "success-text" : "error-text"}
                          >
                            {c.passed ? (
                              <CheckCheck size={16} />
                            ) : (
                              <X size={16} />
                            )}
                          </span>
                          <div>
                            <strong>{c.label}</strong>
                            <p>{c.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p>
                      Verification has not run. Recovery has not been
                      established.
                    </p>
                  )}
                </div>
                <div className="disclosure-box">
                  <strong>What this receipt establishes</strong>
                  <p>
                    {run.mode === "guided"
                      ? "A known repair was evaluated in an executable browser model. This run contains no model calls. Modeled timing is not production latency."
                      : "The candidate was evaluated against this application's tested workload. Inspect the raw report for execution measurements."}{" "}
                    A passing workload does not establish correctness for every
                    possible incident.
                  </p>
                  <p>
                    Baseline duplicate charges remain historical incident
                    impact; isolated verification does not reverse them.
                  </p>
                </div>
                <div className="report-actions">
                  <button
                    className="button primary"
                    onClick={() => download("json")}
                  >
                    <ArrowDownToLine size={14} />
                    Download evidence JSON
                  </button>
                  <button
                    className="button secondary"
                    onClick={() => download("md")}
                  >
                    <FileText size={14} />
                    Download Markdown
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}

      {selectedEvidence && (
        <Dialog
          title="Inspect raw evidence"
          onClose={() => setSelectedEvidence(null)}
        >
          <div className="about-body">
            <div className="raw-evidence-heading">
              <span className={`log-level ${selectedEvidence.level}`}>
                {selectedEvidence.level.toUpperCase()}
              </span>
              <span className="mono">{selectedEvidence.id}</span>
            </div>
            <p className="raw-message">{selectedEvidence.message}</p>
            <pre className="raw-json">
              {JSON.stringify(selectedEvidence, null, 2)}
            </pre>
            <p className="dialog-description">
              {isLive
                ? "Captured application observation."
                : "Generated by the executing browser model. elapsedMs is modeled service time."}
            </p>
          </div>
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          <span className="toast-icon">
            <Check size={14} />
          </span>
          <span>{toast}</span>
          <button
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  badge,
  badgeTone,
  children,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  badge: string;
  badgeTone: string;
  children: ReactNode;
}) {
  return (
    <div className="metric-card">
      <div className="metric-heading">
        <span>{label}</span>
        <span>{icon}</span>
      </div>
      <div className="metric-main">
        <strong>{value}</strong>
        {children}
      </div>
      <div className={`metric-badge ${badgeTone}`}>
        {badgeTone === "green" ? (
          <Check size={10} />
        ) : badgeTone === "amber" ? (
          <TriangleAlert size={10} />
        ) : (
          <span className="small-dot" />
        )}
        {badge}
      </div>
    </div>
  );
}
function Empty({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="empty-state">
      <span>{icon}</span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
