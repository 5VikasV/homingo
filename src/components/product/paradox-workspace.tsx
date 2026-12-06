"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  Fingerprint,
  FlaskConical,
  GitBranch,
  Grid2X2,
  LoaderCircle,
  Network,
  Play,
  ShieldCheck,
  Square,
  Swords,
  TriangleAlert,
} from "lucide-react";
import type { ScenarioId } from "@/lib/types";
import type {
  ConditionChange,
  ParadoxExecution,
  ParadoxPolicyId,
  ParadoxReport,
} from "@/lib/paradox/types";
import type {
  SandboxReadiness,
  SandboxVerification,
  SandboxVerificationResponse,
} from "@/lib/paradox/isolation-types";
import { policySource } from "@/lib/verification";
import useParadoxSession from "@/hooks/useParadoxSession";
import ParadoxExecutionViewer, {
  policyLabel,
  useParadoxExecution,
} from "./paradox-execution";
import ParadoxDomino from "./paradox-domino";
import { Briefing, HowTo, StepTag } from "./ui";
import styles from "./paradox-workspace.module.css";

type View = "breaking" | "arena" | "domino" | "landscape";
const views = [
  {
    id: "breaking",
    label: "Alternate futures",
    caption: "Every controlled branch from the passing baseline",
    icon: GitBranch,
  },
  {
    id: "arena",
    label: "Repair arena",
    caption: "Did the selected repair overfit its examples?",
    icon: Swords,
  },
  {
    id: "domino",
    label: "Domino engine",
    caption: "Follow the damage across five services",
    icon: Network,
  },
  {
    id: "landscape",
    label: "Survival landscape",
    caption: "Where each repair stops surviving",
    icon: Grid2X2,
  },
] as const;
const pipeline = [
  { id: "baseline", label: "Baseline", text: "Confirm the repair passes" },
  {
    id: "counterfactuals",
    label: "Interventions",
    text: "One change at a time",
  },
  { id: "repair-search", label: "Repair search", text: "Find a stronger policy" },
  { id: "withheld", label: "Withheld checks", text: "Challenge unseen cases" },
  { id: "metamorphic", label: "Metamorphic", text: "Transform the inputs" },
  { id: "landscape", label: "Landscape", text: "Map where it survives" },
  { id: "isolation", label: "Isolation", text: "Shrink the failure" },
] as const;
const assessmentLabel = {
  "failure-created": "Failure introduced",
  "target-prevented": "Target violation prevented",
  "failure-persists": "Target violation persists",
  "no-failure": "No failure observed",
};
const verdictLabel = {
  "overfitting-detected": "Patch overfitting detected",
  "survived-withheld-checks": "Survived withheld checks",
  "fails-public-checks": "Fails public checks",
  incomplete: "Verification incomplete",
};
function changeValue(change: ConditionChange, value: boolean | number) {
  return typeof value === "boolean"
    ? value
      ? "enabled"
      : "disabled"
    : change.condition === "latencyMs"
      ? `${value}ms`
      : String(value);
}
function changesLabel(changes: ConditionChange[]) {
  return changes
    .map(
      (change) =>
        `${change.label}: ${changeValue(change, change.before)} → ${changeValue(change, change.after)}`,
    )
    .join(" · ");
}
function execution(report: ParadoxReport, id: string | undefined) {
  return report.executions.find((item) => item.id === id);
}

function matchingVerification(
  value: unknown,
  report: ParadoxReport,
): value is SandboxVerification {
  if (!value || typeof value !== "object") return false;
  const receipt = value as Partial<SandboxVerification>;
  const count = (number: unknown) =>
    typeof number === "number" &&
    Number.isInteger(number) &&
    number >= 0 &&
    number <= 10000;
  const hashes = receipt.sourceHashes;
  const sources = [
    "replay-runtime.mjs",
    "paradox-commerce.mjs",
    "paradox-oracle.mjs",
  ];
  return Boolean(
    receipt.provider === "Vercel Sandbox" &&
    typeof receipt.complete === "boolean" &&
    receipt.scope === "isolated-reference-execution" &&
    (receipt.status === "passed" || receipt.status === "failed") &&
    receipt.configurationHash === report.configHash &&
    receipt.scenario === report.scenario &&
    receipt.seed === report.seed &&
    receipt.runtimeVersion === report.runtimeVersion &&
    receipt.modelVersion === report.modelVersion &&
    receipt.oracleVersion === report.oracleVersion &&
    count(receipt.testsPassed) &&
    count(receipt.testsFailed) &&
    typeof receipt.exitCode === "number" &&
    Number.isInteger(receipt.exitCode) &&
    receipt.exitCode >= -255 &&
    receipt.exitCode <= 255 &&
    (receipt.status !== "passed" ||
      (receipt.complete &&
        receipt.exitCode === 0 &&
        receipt.testsFailed === 0 &&
        receipt.testsPassed! > 0)) &&
    typeof receipt.sandboxId === "string" &&
    /^[A-Za-z0-9_-]{1,200}$/.test(receipt.sandboxId) &&
    typeof receipt.completedAt === "string" &&
    receipt.completedAt.length <= 40 &&
    Number.isFinite(Date.parse(receipt.completedAt)) &&
    typeof receipt.stdout === "string" &&
    receipt.stdout.length <= 8000 &&
    hashes &&
    typeof hashes === "object" &&
    !Array.isArray(hashes) &&
    Object.keys(hashes).length <= 16 &&
    sources.every((source) => /^[a-f0-9]{64}$/.test(hashes[source] ?? "")) &&
    Object.entries(hashes).every(
      ([name, hash]) =>
        name.length <= 200 &&
        typeof hash === "string" &&
        /^[a-f0-9]{64}$/.test(hash),
    ),
  );
}

function Futures({
  report,
  preview = [],
  selectedId,
  onSelect,
}: {
  report?: ParadoxReport | null;
  preview?: ParadoxExecution[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const filter = useId().replaceAll(":", "");
  const branches = report
    ? report.experiments.flatMap((experiment) => {
        const run = execution(report, experiment.executionId);
        return run
          ? [
              {
                run,
                label: changesLabel(experiment.changes),
                parent: experiment.fromExecutionId,
              },
            ]
          : [];
      })
    : preview.map((run) => ({
        run,
        label: `${policyLabel(run.policyId)} · seed ${run.suite.seed}`,
        parent: "Execution origin",
      }));
  const height = Math.max(330, Math.min(570, branches.length * 32));
  return (
    <div className={styles.futures} data-testid="paradox-futures">
      <div className={styles.visualLabels}>
        <span>PASSING REPAIR BASELINE</span>
        <span>CONTROLLED INTERVENTIONS</span>
        <span>EXECUTED BUSINESS OUTCOMES</span>
      </div>
      <div className={styles.svgScroll}>
        <svg
          viewBox={`0 0 1000 ${height}`}
          role="group"
          aria-label="PARADOX alternate execution futures"
        >
          <defs>
            <filter id={filter}>
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>
          <path d={`M45 ${height / 2}H220`} className={styles.trunk} />
          <circle cx="45" cy={height / 2} r="5" fill="#42a5ff" />
          {branches.map(({ run, label, parent }, index) => {
            const y =
                30 + (index * (height - 60)) / Math.max(1, branches.length - 1),
              end = run.passed ? 955 : 760;
            const path = `M220 ${height / 2}C400 ${height / 2},440 ${y},${end} ${y}`;
            const selected = selectedId === run.id;
            return (
              <g
                key={`${run.id}-${index}`}
                className={`${styles.future} ${run.passed ? styles.futurePassed : styles.futureFailed} ${selected ? styles.futureSelected : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`${label}: ${run.passed ? "passed" : "failed"}`}
                aria-pressed={selected}
                data-testid="paradox-future"
                data-passed={run.passed}
                onClick={() => onSelect(run.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(run.id);
                  }
                }}
              >
                <title>
                  {parent} → {run.id} / {label}
                </title>
                {selected && (
                  <path
                    d={path}
                    className={styles.glow}
                    filter={`url(#${filter})`}
                  />
                )}
                <path d={path} />
                <path
                  d={path}
                  pathLength="1000"
                  className={styles.futureSignal}
                  style={{ animationDelay: `${index * -0.37}s` }}
                />
                <path d={path} className={styles.hit} />
                <circle cx={end} cy={y} r={selected ? 5 : 3} />
                {(selected || (!run.passed && index % 4 === 0)) && (
                  <text x={end + 12} y={y + 4}>
                    {selected
                      ? `#${index + 1} ${run.passed ? "holds" : "breaks"}`
                      : "violation"}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className={styles.legend}>
        <span>
          <i /> Business invariants hold
        </span>
        <span>
          <i /> Invariant violated
        </span>
        <span>
          {report
            ? "Each branch changes only its retained conditions."
            : "Only completed executions are drawn."}
        </span>
      </div>
    </div>
  );
}

function Arena({
  report,
  onSelect,
}: {
  report: ParadoxReport;
  onSelect: (id: string) => void;
}) {
  const initial = report.policies.find((policy) => policy.id === "initial"),
    stronger = report.policies.find((policy) => policy.id === "stronger");
  const oldSource = initial
    ? policySource(initial.checkout) +
      `\nservicePolicy = ${JSON.stringify(initial.services, null, 2)}`
    : "";
  const newSource = stronger
    ? policySource(stronger.checkout) +
      `\nservicePolicy = ${JSON.stringify(stronger.services, null, 2)}`
    : "";
  const beforeLines = oldSource.split("\n"),
    afterLines = newSource.split("\n");
  return (
    <div className={styles.viewBody} data-testid="paradox-arena">
      <div className={styles.sectionHeading}>
        <div>
          <h2>A repair must survive what it wasn’t shown.</h2>
          <p>
            Public examples guide repair selection. A disjoint set of seeded
            executions challenges the locked policy afterward, including
            legitimate customer behavior.
          </p>
        </div>
        <span>INDEPENDENT BUSINESS CHECKS</span>
      </div>
      <HowTo>
        Public examples decided which repair was selected; withheld challenges
        ran only afterwards. A repair that passes the first but fails the second
        has been fitted to its examples, not to the business rules.
      </HowTo>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Implementation</th>
              <th>Public examples</th>
              <th>Withheld challenges</th>
              <th>Verdict</th>
              <th>Counterexample</th>
            </tr>
          </thead>
          <tbody>
            {report.arena.map((row) => (
              <tr key={row.policyId}>
                <td>
                  <strong>{policyLabel(row.policyId)}</strong>
                </td>
                <td>
                  {row.trainingPassed} / {row.trainingTotal}
                  <small>Used for policy selection</small>
                </td>
                <td>
                  {row.withheldPassed} / {row.withheldTotal}
                  <small>Evaluated after selection</small>
                </td>
                <td>
                  <span
                    className={
                      row.verdict === "survived-withheld-checks"
                        ? styles.passText
                        : styles.failText
                    }
                  >
                    {verdictLabel[row.verdict]}
                  </span>
                </td>
                <td>
                  {row.regressionExecutionIds[0] ? (
                    <button
                      className={styles.textButton}
                      onClick={() => onSelect(row.regressionExecutionIds[0])}
                    >
                      Inspect failure <ArrowRight size={13} />
                    </button>
                  ) : (
                    <span className={styles.muted}>No retained failure</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.scope}>{report.repairSearch.selectionScope}</p>
      <section className={styles.borderSection}>
        <div className={styles.sectionHeading}>
          <div>
            <h3>Executable repair differences</h3>
            <p>
              The selected checkout policy and explicit service guards determine
              behavior. A repair’s name does not determine its result.
            </p>
          </div>
          <span>BOUNDED POLICY SEARCH</span>
        </div>
        <div
          className={styles.patch}
          aria-label="Initial and stronger repair source differences"
        >
          {Array.from(
            { length: Math.max(beforeLines.length, afterLines.length) },
            (_, index) =>
              beforeLines[index] === afterLines[index] ? (
                <span key={index}> {beforeLines[index]}</span>
              ) : (
                <div key={index}>
                  {beforeLines[index] !== undefined && (
                    <span className={styles.removed}>
                      − {beforeLines[index]}
                    </span>
                  )}
                  {afterLines[index] !== undefined && (
                    <span className={styles.added}>+ {afterLines[index]}</span>
                  )}
                </div>
              ),
          )}
        </div>
        <details className={styles.details}>
          <summary>
            {report.repairSearch.trials.length} executed repair-search
            candidates <ChevronDown size={13} />
          </summary>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Training checks</th>
                  <th>Selection</th>
                  <th>Source fingerprint</th>
                </tr>
              </thead>
              <tbody>
                {report.repairSearch.trials.map((trial) => (
                  <tr key={trial.id}>
                    <td>{trial.label}</td>
                    <td>
                      {trial.passed}/{trial.total}
                    </td>
                    <td>
                      {trial.id === report.repairSearch.selectedTrialId
                        ? "Selected"
                        : trial.accepted
                          ? "Training-compatible"
                          : "Rejected"}
                    </td>
                    <td>
                      <code>{trial.sourceHash.slice(0, 18)}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section
        className={styles.borderSection}
        data-testid="paradox-metamorphic"
      >
        <div className={styles.sectionHeading}>
          <div>
            <h3>Metamorphic relationships</h3>
            <p>
              Transform an input, execute both forms, and check whether the
              expected business relationship survives.
            </p>
          </div>
          <span>
            {report.metamorphic.filter((check) => check.passed).length}/
            {report.metamorphic.length} RELATION CHECKS HOLD
          </span>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Relationship / policy</th>
                <th>Expected</th>
                <th>Observed</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {report.metamorphic.map((check) => (
                <tr key={check.id}>
                  <td>
                    <strong>{check.label}</strong>
                    <small>{policyLabel(check.policyId)}</small>
                  </td>
                  <td>{check.expected}</td>
                  <td>
                    {check.observed}
                    <small>
                      <button
                        className={styles.textButton}
                        onClick={() => onSelect(check.sourceExecutionId)}
                      >
                        Source
                      </button>{" "}
                      ·{" "}
                      <button
                        className={styles.textButton}
                        onClick={() => onSelect(check.followupExecutionId)}
                      >
                        Transformed execution
                      </button>
                    </small>
                  </td>
                  <td>
                    <span
                      className={`${styles.pill} ${check.passed ? styles.passText : styles.failText}`}
                    >
                      {check.passed ? (
                        <Check size={13} />
                      ) : (
                        <TriangleAlert size={13} />
                      )}
                      {check.passed ? "Holds" : "Violated"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Landscape({
  report,
  selectedId,
  onSelect,
}: {
  report: ParadoxReport;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const [policy, setPolicy] = useState<"initial" | "stronger">("initial");
  const { rows, columns, cells } = report.landscape;
  return (
    <div className={styles.viewBody} data-testid="paradox-landscape">
      <div className={styles.sectionHeading}>
        <div>
          <h2>Where does the repair stop surviving?</h2>
          <p>
            Every cell is an executed condition. Select one to replay its exact
            schedule, source and financial state.
          </p>
        </div>
        <div
          className={styles.policyTabs}
          role="group"
          aria-label="Survival landscape repair"
        >
          <button
            aria-pressed={policy === "initial"}
            onClick={() => setPolicy("initial")}
          >
            Initial repair
          </button>
          <button
            aria-pressed={policy === "stronger"}
            onClick={() => setPolicy("stronger")}
          >
            Stronger repair
          </button>
        </div>
      </div>
      <HowTo>
        Rows change latency and columns change the second condition. Every cell
        is an executed run of the selected repair; switch repairs to compare
        where each one survives.
      </HowTo>
      <div className={styles.axisLabel}>{report.landscape.columnLabel}</div>
      <div className={styles.heatmap}>
        <div
          className={styles.heatGrid}
          style={{
            gridTemplateColumns: `110px repeat(${Math.max(1, columns.length)}, minmax(60px,1fr))`,
          }}
          role="group"
          aria-label="Executed repair survival conditions"
        >
          <span>{report.landscape.rowLabel}</span>
          {columns.map((column, index) => (
            <span key={index}>{column.label}</span>
          ))}
          {rows.flatMap((row, rowIndex) => [
            <span key={`row-${rowIndex}`}>{row.label}</span>,
            ...columns.map((column, columnIndex) => {
              const cell = cells.find(
                  (item) =>
                    item.row === rowIndex && item.column === columnIndex,
                ),
                id =
                  policy === "initial"
                    ? cell?.initialExecutionId
                    : cell?.strongerExecutionId,
                result = execution(report, id);
              return (
                <button
                  key={`${rowIndex}-${columnIndex}`}
                  disabled={!result}
                  data-testid="paradox-heat-cell"
                  data-passed={result?.passed}
                  aria-pressed={selectedId === id}
                  aria-label={`${row.label}, ${column.label}, ${policyLabel(policy)}: ${result ? (result.passed ? "passed" : "failed") : "unchecked"}`}
                  onClick={() => id && onSelect(id)}
                >
                  {result ? (
                    result.passed ? (
                      <Check size={14} />
                    ) : (
                      <TriangleAlert size={14} />
                    )
                  ) : (
                    "—"
                  )}
                  {result ? (result.passed ? "holds" : "breaks") : "unchecked"}
                </button>
              );
            }),
          ])}
        </div>
      </div>
      <div className={styles.legend}>
        <span>
          <i /> Invariants hold for this condition
        </span>
        <span>
          <i /> Business invariant violated
        </span>
        <span>Select a cell to inspect its retained configuration.</span>
      </div>
    </div>
  );
}

function Isolation({
  report,
  active,
  verification,
  onVerification,
}: {
  report: ParadoxReport;
  active: boolean;
  verification?: SandboxVerification;
  onVerification: (value: SandboxVerification | undefined) => void;
}) {
  const [readiness, setReadiness] = useState<SandboxReadiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [controller, setController] = useState<AbortController | null>(null);
  useEffect(() => {
    if (!active) return;
    const request = new AbortController();
    fetch("/api/paradox/sandbox", { signal: request.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            "Isolated verification availability could not be checked.",
          );
        const availability = await response.json();
        if (request.signal.aborted) return;
        if (
          availability?.provider !== "Vercel Sandbox" ||
          typeof availability.ready !== "boolean" ||
          typeof availability.reason !== "string"
        )
          throw new Error(
            "Isolated verification availability returned an invalid response.",
          );
        setReadiness(availability);
      })
      .catch((failure: unknown) => {
        if (!request.signal.aborted)
          setMessage(
            failure instanceof Error
              ? failure.message
              : "Isolated verification is unavailable.",
          );
      });
    return () => request.abort();
  }, [active, report.configHash]);
  useEffect(() => () => controller?.abort(), [controller]);
  useEffect(() => {
    if (!active) {
      controller?.abort();
      setBusy(false);
    }
  }, [active, controller]);

  async function verify() {
    if (busy || !readiness?.ready || report.status !== "complete") return;
    const request = new AbortController();
    setController(request);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/paradox/sandbox", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario: report.scenario, seed: report.seed }),
        signal: request.signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : (data.error?.message ??
                data.message ??
                "The isolated verification could not complete."),
        );
      if (request.signal.aborted) return;
      const receipt: unknown = (data as SandboxVerificationResponse)
        .verification;
      if (!matchingVerification(receipt, report))
        throw new Error(
          "The isolated receipt could not be confirmed against this configuration and its test outcomes. No verification result was attached.",
        );
      onVerification(receipt);
      setMessage(
        (data as SandboxVerificationResponse).reused
          ? "The matching isolated execution receipt was reused."
          : "The isolated process has finished. Its actual test output is retained below.",
      );
    } catch (failure) {
      if (!request.signal.aborted)
        setMessage(
          failure instanceof Error
            ? failure.message
            : "The isolated verification could not complete.",
        );
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className={styles.integration} data-testid="paradox-isolation">
      <div>
        <span className={styles.eyebrow}>
          <ShieldCheck size={14} /> OPTIONAL · INDEPENDENT RECHECK
        </span>
        <h3>Verify the passport in Vercel Sandbox.</h3>
        <p>
          {(readiness?.reason ?? message) ||
            "Checking server-side isolation availability."}{" "}
          Running this optional check reexecutes the reference checkout and its
          simulated services in an isolated process. Provider credentials stay
          on the server.
        </p>
        {verification && (
          <p
            className={
              verification.status === "passed"
                ? styles.passText
                : styles.failText
            }
          >
            {verification.status === "passed"
              ? "Isolated verification passed"
              : "Isolated verification failed"}{" "}
            · {verification.testsPassed} passed / {verification.testsFailed}{" "}
            failed · exit {verification.exitCode}
            {verification.complete
              ? " · complete corpus"
              : " · incomplete corpus"}
          </p>
        )}
        {message && <p role="status">{message}</p>}
      </div>
      <div className={styles.actions}>
        <button
          className={styles.secondary}
          disabled={!readiness?.ready || busy || report.status !== "complete"}
          onClick={() => void verify()}
          data-testid="paradox-isolate"
        >
          {busy ? (
            <LoaderCircle size={14} className={styles.spin} />
          ) : (
            <ShieldCheck size={14} />
          )}
          {busy ? "Running isolated verification" : "Run in Sandbox"}
        </button>
        {busy && (
          <button
            className={styles.textButton}
            onClick={() => {
              controller?.abort();
              setBusy(false);
              setMessage(
                "The browser request stopped. The isolated run may continue until server cleanup or its execution timeout.",
              );
            }}
          >
            Stop waiting
          </button>
        )}
      </div>
      {verification && (
        <details className={styles.details}>
          <summary>
            Actual isolated process output <ChevronDown size={13} />
          </summary>
          <pre>{verification.stdout}</pre>
        </details>
      )}
    </section>
  );
}

export default function ParadoxWorkspace({
  scenario,
  seed,
  active = true,
}: {
  scenario: ScenarioId;
  seed: number;
  active?: boolean;
}) {
  const session = useParadoxSession(scenario, seed, active),
    { report } = session;
  const [view, setView] = useState<View>("breaking");
  const [selectedId, setSelectedId] = useState<string>();
  const [policyId, setPolicyId] = useState<ParadoxPolicyId>("initial");
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const [verification, setVerification] = useState<SandboxVerification>();
  const exportEpoch = useRef(0);
  useEffect(() => {
    exportEpoch.current += 1;
    setExporting(false);
  }, [report?.configHash, active]);
  const selected = report
    ? (execution(report, selectedId) ??
      execution(report, report.breakingPoint?.executionId) ??
      execution(report, report.baselineExecutionId))
    : undefined;
  const { details, loading, error } = useParadoxExecution(
    report,
    selected,
    active,
    revision,
  );
  const baseline = report
    ? execution(report, report.baselineExecutionId)
    : undefined;
  const currentDetail = details[policyId];
  useEffect(() => {
    setSelectedId(undefined);
    setPolicyId("initial");
    setView("breaking");
    setVerification(undefined);
    setExportMessage("");
  }, [report?.configHash]);
  function select(id: string) {
    setSelectedId(id);
    const item = report && execution(report, id);
    if (item) setPolicyId(item.policyId);
  }
  async function passport() {
    if (!report || exporting || report.status !== "complete") return;
    const operation = ++exportEpoch.current;
    setExporting(true);
    setExportMessage("");
    try {
      const { createRepairPassport } = await import("@/lib/paradox/passport");
      const artifact = await createRepairPassport(report, verification);
      if (operation !== exportEpoch.current) return;
      const url = URL.createObjectURL(
        new Blob([artifact.bytes], { type: artifact.mime }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = artifact.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportMessage(
        "Repair Passport saved: retained inputs, traces, policy differences, counterexamples and runnable Node regression tests.",
      );
    } catch (failure) {
      if (operation === exportEpoch.current)
        setExportMessage(
          failure instanceof Error
            ? failure.message
            : "The Repair Passport could not be created.",
        );
    } finally {
      if (operation === exportEpoch.current) setExporting(false);
    }
  }
  const stageIndex = session.progress
    ? pipeline.findIndex((item) => item.id === session.progress!.stage)
    : session.busy
      ? 0
      : -1;
  const pipelineState = (index: number) =>
    session.busy
      ? index < stageIndex
        ? "done"
        : index === stageIndex
          ? "current"
          : "upcoming"
      : report?.status === "complete"
        ? pipeline[index].id === "isolation" && !report.witness
          ? "skipped"
          : "done"
        : "upcoming";
  const executedCount = session.progress?.completed ?? report?.completed ?? 0;
  return (
    <section
      className={styles.paradox}
      hidden={!active}
      aria-labelledby="paradox-title"
      data-testid="paradox-workspace"
    >
      <Briefing
        index="03"
        eyebrow={`PARADOX · ${scenario === "payments" ? "Payments" : "Customer pricing"}`}
        titleId="paradox-title"
        title="Find the smallest change"
        accent="that breaks the fix."
        lead="Keep the repair constant. Change the circumstances. Follow the failure into the records ordinary tests missed."
        steps={[
          {
            title: "Intervene",
            text: "Latency, retries, concurrency and event delivery",
            Icon: FlaskConical,
          },
          {
            title: "Explain",
            text: "Controlled comparisons identify tested causes",
            Icon: GitBranch,
          },
          {
            title: "Challenge",
            text: "Withheld cases and metamorphic relationships",
            Icon: Swords,
          },
          {
            title: "Retain",
            text: "A portable Repair Passport with executable evidence",
            Icon: ArrowDownToLine,
          },
        ]}
      />
      <div className={styles.console}>
        <div className={styles.consoleIntro}>
          <StepTag step={1}>Run the investigation</StepTag>
          <h2>Keep the repair. Change the circumstances.</h2>
          <p className={styles.scope}>
            The checkout and five downstream services are executable reference
            models. Their events, financial records and history checks are real
            model executions; no production merchant services are connected
            here.
          </p>
          <span className={styles.modelBadge}>
            <i /> CONTROLLED ADVERSARIAL EXECUTION
          </span>
        </div>
        <form
          className={styles.controls}
          onSubmit={(event) => {
            event.preventDefault();
            void session.run();
          }}
        >
          <label>
            REPRODUCTION SEED
            <input
              aria-label="PARADOX seed"
              inputMode="numeric"
              value={session.seed}
              onChange={(event) => session.setSeed(event.target.value)}
              disabled={!session.ready || session.busy}
              aria-invalid={!session.inputValid}
            />
            <small>The same seed replays the same conditions</small>
          </label>
          <div className={styles.controlActions}>
            <button
              type="submit"
              className={styles.primary}
              disabled={!session.ready || !session.inputValid || session.busy}
              data-testid="run-paradox"
            >
              {session.busy ? (
                <LoaderCircle size={16} className={styles.spin} />
              ) : (
                <Play size={16} />
              )}
              {session.busy
                ? "Investigating conditions"
                : "Find the breaking point"}
            </button>
            {session.busy && session.ready && (
              <button
                type="button"
                className={styles.secondary}
                onClick={session.cancel}
              >
                <Square size={12} /> Pause investigation
              </button>
            )}
            {report && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void passport()}
                disabled={
                  exporting || report.status !== "complete" || session.busy
                }
                data-testid="paradox-passport"
              >
                {exporting ? (
                  <LoaderCircle size={15} className={styles.spin} />
                ) : (
                  <ArrowDownToLine size={15} />
                )}{" "}
                Download Repair Passport
              </button>
            )}
          </div>
          {!session.inputValid && (
            <span className={styles.failText}>
              Use a whole number from 0 to 4294967295.
            </span>
          )}
        </form>
        <div className={styles.pipeline}>
          <div className={styles.pipelineHead}>
            <span>ENGINE PIPELINE</span>
            <small>
              {session.busy
                ? `${executedCount} executions checked`
                : report
                  ? `${report.completed} executions · ${report.status === "complete" ? "every stage finished" : "partial run"}`
                  : "Seven stages run in order when you start"}
            </small>
          </div>
          <ol>
            {pipeline.map(({ id, label, text }, index) => (
              <li key={id} data-state={pipelineState(index)}>
                <span className={styles.pipeNode}>
                  {pipelineState(index) === "done" ? (
                    <Check size={14} strokeWidth={2.6} />
                  ) : pipelineState(index) === "current" ? (
                    <LoaderCircle size={14} className={styles.spin} />
                  ) : (
                    String(index + 1)
                  )}
                </span>
                <strong>{label}</strong>
                <small>{text}</small>
              </li>
            ))}
          </ol>
          {session.progress && (
            <div className={styles.progress} role="status">
              <LoaderCircle size={15} className={styles.spin} />
              <strong>{session.progress.stage.replaceAll("-", " ")}</strong>
              <span>
                {session.progress.message} · {session.progress.completed}{" "}
                executions
              </span>
            </div>
          )}
        </div>
      </div>
      {session.error && (
        <p className={`${styles.notice} ${styles.error}`} role="alert">
          {session.error}
        </p>
      )}
      {session.notice && (
        <p className={styles.notice} role="status">
          {session.notice}
        </p>
      )}
      {exportMessage && (
        <p className={styles.notice} role="status">
          {exportMessage}
        </p>
      )}
      {!report && !session.preview.length && (
        <div className={styles.empty}>
          <div className={styles.emptyIntro}>
            <GitBranch size={30} strokeWidth={1.5} />
            <h2>A successful repair is the starting point.</h2>
            <p>
              PARADOX first confirms the baseline, then changes individual
              conditions, isolates a counterexample, searches stronger policies
              and challenges them with withheld executions.
            </p>
          </div>
          <div className={styles.method}>
            {views.map(({ id, label, caption, icon: Icon }) => (
              <div key={id}>
                <code>
                  <Icon size={17} />
                </code>
                <span>
                  <strong>{label}</strong>
                  <small>{caption}</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {!report && session.preview.length > 0 && (
        <div className={styles.livePreview}>
          <div className={styles.sectionHeading}>
            <div>
              <h2>Executions arriving live</h2>
              <p>
                Each line is drawn only after its execution completes. Findings
                appear when every stage has finished.
              </p>
            </div>
            <span>LIVE EXECUTION FEED</span>
          </div>
          <Futures preview={session.preview} onSelect={() => undefined} />
        </div>
      )}
      {report && (
        <>
          <div
            className={`${styles.finding} ${report.breakingPoint ? styles.findingBreak : ""}`}
            data-testid="paradox-finding"
          >
            <div>
              <span className={styles.eyebrow}>
                <i />
                {report.status === "complete"
                  ? "CONTROLLED INVESTIGATION COMPLETE"
                  : "PARTIAL INVESTIGATION / UNEXECUTED CONDITIONS REMAIN"}
              </span>
              <h2>
                {report.breakingPoint ? (
                  <>
                    A passing repair.
                    <br />
                    <em>
                      {report.breakingPoint.changes.length} changed condition
                      {report.breakingPoint.changes.length === 1 ? "" : "s"}. A
                      different outcome.
                    </em>
                  </>
                ) : (
                  "No breaking point found within this run."
                )}
              </h2>
              <p>
                {baseline?.passed
                  ? "The initial repair passed its baseline. "
                  : "Baseline correctness was not established. "}
                {report.breakingPoint
                  ? changesLabel(report.breakingPoint.changes)
                  : "The finite executed conditions did not produce a retained counterexample."}
              </p>
            </div>
            <div className={styles.findingStats}>
              <span>
                <strong>{report.completed}</strong>executions
              </span>
              <span>
                <strong className={styles.failText}>
                  {report.executions.filter((item) => !item.passed).length}
                </strong>
                violated outcomes
              </span>
              {report.witness && (
                <span>
                  <strong>{report.witness.retainedRequestCount}</strong>retained
                  requests
                </span>
              )}
            </div>
          </div>
          <div className={styles.exploreHead}>
            <StepTag step={2}>Explore the findings</StepTag>
            <p>
              Four views of the same executed evidence. Anything you select
              opens in the inspector below.
            </p>
          </div>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="PARADOX investigation views"
          >
            {views.map(({ id, label, caption, icon: Icon }, index) => (
              <button
                key={id}
                id={`paradox-view-${id}`}
                role="tab"
                aria-selected={view === id}
                aria-controls={`paradox-panel-${id}`}
                aria-label={label}
                aria-describedby={`paradox-view-${id}-caption`}
                tabIndex={view === id ? 0 : -1}
                onClick={() => setView(id)}
                onKeyDown={(event) => {
                  const direction =
                    event.key === "ArrowRight"
                      ? 1
                      : event.key === "ArrowLeft"
                        ? -1
                        : 0;
                  if (!direction && !["Home", "End"].includes(event.key))
                    return;
                  event.preventDefault();
                  const next =
                    event.key === "Home"
                      ? views[0]
                      : event.key === "End"
                        ? views[views.length - 1]
                        : views[
                            (index + direction + views.length) % views.length
                          ];
                  setView(next.id);
                  document.getElementById(`paradox-view-${next.id}`)?.focus();
                }}
              >
                <span className={styles.tabIcon}>
                  <Icon size={18} />
                </span>
                <span className={styles.tabText}>
                  <strong>{label}</strong>
                  <small id={`paradox-view-${id}-caption`}>{caption}</small>
                </span>
              </button>
            ))}
          </div>
          <div
            className={styles.view}
            role="tabpanel"
            id="paradox-panel-breaking"
            aria-labelledby="paradox-view-breaking"
            hidden={view !== "breaking"}
          >
            <div className={styles.sectionHeading}>
              <div>
                <h2>Alternate futures explorer</h2>
                <p>
                  Same initial state and repair. Each branch retains the exact
                  conditions that changed. Click a failure point to inspect or
                  replay it.
                </p>
              </div>
              <button
                className={styles.textButton}
                onClick={() => select(report.baselineExecutionId)}
              >
                <Fingerprint size={14} /> Inspect baseline
              </button>
            </div>
            <HowTo>
              Every branch starts from the passing baseline on the left and
              changes only the conditions in its label. Coral endpoints broke a
              business invariant; blue endpoints held.
            </HowTo>
            <Futures
              report={report}
              selectedId={selected?.id}
              onSelect={select}
            />
            <div className={styles.selectionBar}>
              <label htmlFor="paradox-experiment-select">
                Inspect a controlled execution
              </label>
              <select
                id="paradox-experiment-select"
                aria-label="Select PARADOX execution"
                value={selected?.id ?? ""}
                onChange={(event) => select(event.target.value)}
              >
                {report.executions.map((item, index) => (
                  <option key={item.id} value={item.id}>
                    #{index + 1} {policyLabel(item.policyId)} ·{" "}
                    {item.passed ? "PASS" : "FAIL"} · {item.suite.label}
                  </option>
                ))}
              </select>
            </div>
            {report.breakingPoint && (
              <div className={`${styles.notice} ${styles.breakNotice}`}>
                <strong>
                  Smallest tested change: {report.breakingPoint.label}
                </strong>
                <br />
                {report.breakingPoint.minimalityScope}
              </div>
            )}
            {report.counterfactuals.length > 0 && (
              <section
                className={styles.borderSection}
                data-testid="paradox-counterfactuals"
              >
                <div className={styles.sectionHeading}>
                  <div>
                    <h3>Counterfactual debugger</h3>
                    <p>
                      Remove a condition while retaining the rest of the failing
                      fixture. Check whether the same target violation remains.
                    </p>
                  </div>
                  <span>PAIRED CONTROLLED EXPERIMENTS</span>
                </div>
                <div className={styles.tableScroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Intervention</th>
                        <th>Controlled outcome</th>
                        <th>Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.counterfactuals.map((item) => (
                        <tr key={item.id}>
                          <td>{changesLabel(item.changes)}</td>
                          <td>
                            <span
                              className={`${styles.pill} ${
                                item.assessment === "target-prevented"
                                  ? styles.passText
                                  : styles.failText
                              }`}
                            >
                              {assessmentLabel[item.assessment]}
                            </span>
                            <small>Target: {item.targetInvariant}</small>
                          </td>
                          <td>
                            <button
                              className={styles.textButton}
                              onClick={() => select(item.executionId)}
                            >
                              Replay control <ArrowRight size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            {report.witness && (
              <div className={styles.borderSection}>
                <div className={styles.sectionHeading}>
                  <div>
                    <h3>Minimal failure sequence isolation</h3>
                    <p>
                      {report.witness.originalRequestCount} requests reduced to{" "}
                      {report.witness.retainedRequestCount}.{" "}
                      {report.witness.scope}
                    </p>
                  </div>
                  <button
                    className={styles.textButton}
                    onClick={() => select(report.witness!.beforeExecutionId)}
                  >
                    Inspect retained witness <ArrowRight size={13} />
                  </button>
                </div>
                <p className={styles.scope}>
                  {report.witness.evaluations} reduction evaluations.{" "}
                  {report.witness.minimalWithinBudget
                    ? "No further removable request unit retained the target violation within the bounded reducer."
                    : "The reduction budget ended before minimality was established."}
                </p>
              </div>
            )}
          </div>
          <div
            className={styles.view}
            role="tabpanel"
            id="paradox-panel-arena"
            aria-labelledby="paradox-view-arena"
            hidden={view !== "arena"}
          >
            <Arena report={report} onSelect={select} />
          </div>
          <div
            className={styles.view}
            role="tabpanel"
            id="paradox-panel-landscape"
            aria-labelledby="paradox-view-landscape"
            hidden={view !== "landscape"}
          >
            <Landscape
              report={report}
              selectedId={selected?.id}
              onSelect={select}
            />
          </div>
          <div
            className={styles.view}
            role="tabpanel"
            id="paradox-panel-domino"
            aria-labelledby="paradox-view-domino"
            hidden={view !== "domino"}
          >
            <div className={styles.selectionBar}>
              <span>Downstream consequences of the selected execution</span>
              <div
                className={styles.policyTabs}
                role="group"
                aria-label="Domino repair policy"
              >
                {report.policies.map((policy) => (
                  <button
                    key={policy.id}
                    aria-pressed={policyId === policy.id}
                    onClick={() => setPolicyId(policy.id)}
                  >
                    {policyLabel(policy.id)}
                  </button>
                ))}
              </div>
            </div>
            {currentDetail ? (
              <ParadoxDomino
                key={`${currentDetail.id}-${policyId}`}
                run={currentDetail.commerce}
              />
            ) : (
              <p className={styles.notice}>
                {loading
                  ? "Executing the selected service model."
                  : error ||
                    "Select an executed condition to inspect downstream effects."}
              </p>
            )}
          </div>
          {selected && (
            <div className={styles.inspectBlock}>
              <StepTag step={3}>Inspect the selected execution</StepTag>
              <ParadoxExecutionViewer
                report={report}
                selected={selected}
                policyId={policyId}
                onPolicyChange={setPolicyId}
                details={details}
                loading={loading}
                error={error}
                onReplay={() => setRevision((value) => value + 1)}
              />
            </div>
          )}
          <Isolation
            key={report.configHash}
            report={report}
            active={active}
            verification={verification}
            onVerification={setVerification}
          />
          <p className={styles.footnote}>
            {report.scope}
            <br />
            Configuration {report.configHash.slice(0, 20)} ·{" "}
            {report.runtimeVersion} · {report.modelVersion}. Research and
            orchestration remain available in Connected investigation; PARADOX’s
            business verdict comes from the executed records.
          </p>
        </>
      )}
    </section>
  );
}
