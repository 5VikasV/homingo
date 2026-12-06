"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Fingerprint,
  GitBranch,
  Globe2,
  LoaderCircle,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { useConnectedInvestigation } from "@/hooks/useConnectedInvestigation";
import type { ScenarioId } from "@/lib/types";
import {
  CONNECTED_STEPS,
  type ConnectedInvestigation,
  type ConnectedStep,
  type InvestigationResearch,
} from "@/lib/connected/types";
import {
  createRegressionArtifact,
  RUNTIME_VERSION,
  supportsRuntime,
} from "@/lib/verification";
import type { CampaignResult, ReplayResult } from "@/lib/verification/types";
import Dialog from "./dialog";
import ExecutionInspector from "./execution-inspector";
import { RecordedExploration } from "./execution-lab";
import { Briefing } from "./ui";
import styles from "./connected-investigation.module.css";

const stepNames: Record<ConnectedStep, string> = {
  reproduce: "Reproduce",
  research: "Research",
  challenge: "Challenge",
  reduce: "Reduce",
  verify: "Verify",
  complete: "Keep the test",
};
const stepIcons = {
  reproduce: GitBranch,
  research: BookOpen,
  challenge: ScanLine,
  reduce: Fingerprint,
  verify: ShieldCheck,
  complete: FileCheck2,
};
const stepDetails: Record<ConnectedStep, string> = {
  reproduce: "The server replays the failing checkout",
  research: "Olostep gathers cited documentation",
  challenge: "32 conditions against the first repair",
  reduce: "Isolate the failure witness",
  verify: "The stronger repair must pass all of it",
  complete: "Save the receipt and regression test",
};
const stageNames = {
  queued: "Workflow queued",
  reproduce: "Reproducing the failure",
  research: "Gathering cited evidence",
  challenge: "Challenging the repair",
  reduce: "Isolating the failure",
  verify: "Verifying the stronger repair",
  complete: "Saving the recovery receipt",
};
const scenarioNames: Record<ScenarioId, string> = {
  payments: "Payment retries",
  cache: "Customer pricing",
};
function time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}
function validResearch(value: unknown): value is InvestigationResearch {
  if (!value || typeof value !== "object") return false;
  const research = value as Partial<InvestigationResearch>;
  return (
    research.provider === "Olostep" &&
    research.kind === "external-context" &&
    typeof research.answerId === "string" &&
    research.answerId.length > 0 &&
    typeof research.hypothesis === "string" &&
    typeof research.recommendation === "string" &&
    typeof research.caveat === "string" &&
    typeof research.retrievedAt === "string" &&
    Array.isArray(research.sources) &&
    research.sources.length > 0 &&
    research.sources.every(
      (source) =>
        source &&
        typeof source.url === "string" &&
        Boolean(safeUrl(source.url)) &&
        typeof source.title === "string" &&
        typeof source.retrievedAt === "string",
    )
  );
}
function passed(result: ReplayResult | undefined, run: ConnectedInvestigation) {
  return Boolean(
    result?.passed === true &&
    result.scenario === run.scenario &&
    result.seed === run.seed &&
    /^[a-f0-9]{64}$/.test(result.sourceHash) &&
    Array.isArray(result.checks) &&
    result.checks.length > 0 &&
    result.checks.every((check) => check && check.passed === true),
  );
}
function fullCampaign(
  campaign: CampaignResult | undefined,
  run: ConnectedInvestigation,
  sourceHash: string,
  allPass: boolean,
) {
  if (
    !campaign ||
    campaign.status !== "complete" ||
    campaign.completed !== 32 ||
    campaign.total !== 32 ||
    !Array.isArray(campaign.cells) ||
    campaign.cells.length !== 32 ||
    campaign.scenario !== run.scenario ||
    campaign.seed !== run.seed ||
    campaign.sourceHash !== sourceHash
  )
    return false;
  const positions = new Set(
    campaign.cells.map((cell) => `${cell.row}:${cell.column}`),
  );
  return (
    positions.size === 32 &&
    campaign.cells.every(
      (cell) =>
        Number.isInteger(cell.row) &&
        Number.isInteger(cell.column) &&
        cell.row >= 0 &&
        cell.row < 4 &&
        cell.column >= 0 &&
        cell.column < 8 &&
        cell.suite?.scenario === run.scenario &&
        cell.suite.seed === run.seed &&
        cell.result?.scenario === run.scenario &&
        cell.result.seed === run.seed &&
        cell.result.sourceHash === sourceHash &&
        Array.isArray(cell.result.checks) &&
        cell.result.checks.length > 0 &&
        (!allPass ||
          (cell.result.passed === true &&
            cell.result.checks.every(
              (check) => check && check.passed === true,
            ))),
    ) &&
    (allPass || campaign.cells.some((cell) => !cell.result.passed))
  );
}
export function hasCompleteConnectedProof(run: ConnectedInvestigation) {
  const witness = run.witness;
  const candidate = run.candidate;
  const verification = run.verification;
  return Boolean(
    run.status === "completed" &&
    run.stage === "complete" &&
    run.orchestration === "n8n-cloud" &&
    supportsRuntime(run.runtimeVersion) &&
    (!run.proofValidation || run.proofValidation.status === "verified") &&
    validResearch(run.research) &&
    run.incident &&
    run.incident.scenario === run.scenario &&
    run.incident.seed === run.seed &&
    run.incident.passed === false &&
    Array.isArray(run.incident.checks) &&
    run.incident.checks.some((check) => check && check.passed === false) &&
    passed(candidate, run) &&
    passed(verification, run) &&
    witness &&
    witness.scenario === run.scenario &&
    witness.seed === run.seed &&
    witness.runtimeVersion === run.runtimeVersion &&
    witness.suite?.scenario === run.scenario &&
    witness.suite.seed === run.seed &&
    Array.isArray(witness.suite?.requests) &&
    witness.suite.requests.length === witness.reducedCount &&
    witness.reducedCount > 0 &&
    witness.originalCount >= witness.reducedCount &&
    witness.before?.sourceHash === candidate?.sourceHash &&
    witness.before.passed === false &&
    witness.before.scenario === run.scenario &&
    witness.before.seed === run.seed &&
    witness.before.checks?.find((check) => check.id === witness.invariantId)
      ?.passed === false &&
    passed(witness.after, run) &&
    witness.after.sourceHash === verification?.sourceHash &&
    fullCampaign(
      run.candidateCampaign,
      run,
      candidate?.sourceHash ?? "",
      false,
    ) &&
    fullCampaign(
      run.strengthenedCampaign,
      run,
      verification?.sourceHash ?? "",
      true,
    ) &&
    (!run.explorationVersion ||
      (run.candidateExploration?.status === "complete" &&
        run.strengthenedExploration?.status === "complete" &&
        run.strengthenedExploration.runtimeVersion === run.runtimeVersion &&
        run.strengthenedExploration.scenario === run.scenario &&
        run.strengthenedExploration.seed === run.seed &&
        run.strengthenedExploration.completed ===
          run.strengthenedExploration.total &&
        run.strengthenedExploration.branches.length ===
          run.strengthenedExploration.total &&
        run.strengthenedExploration.total > 0 &&
        run.strengthenedExploration.branches.every(
          (branch) =>
            branch.result.passed &&
            branch.result.checks.every((check) => check.passed),
        ))),
  );
}
function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Research({ research }: { research: InvestigationResearch }) {
  return (
    <section className={styles.research} data-testid="connected-research">
      <div className={styles.sectionHeading}>
        <span className={styles.iconTile}>
          <BookOpen size={20} />
        </span>
        <div>
          <span className={styles.eyebrow}>OLOSTEP / CITED INVESTIGATION</span>
          <h3>Evidence from outside the checkout.</h3>
        </div>
      </div>
      <p className={styles.hypothesis}>{research.hypothesis}</p>
      <div className={styles.recommendation}>
        <strong>Suggested intervention</strong>
        <p>{research.recommendation}</p>
      </div>
      <p className={styles.caveat}>
        {research.caveat ||
          "Documentation provides context. The executed business checks decide whether the repair works."}
      </p>
      <div className={styles.sources} data-testid="connected-sources">
        {research.sources.map((source, index) => {
          const url = safeUrl(source.url);
          return url ? (
            <a
              key={`${source.url}-${index}`}
              href={url.href}
              target="_blank"
              rel="noreferrer noopener"
            >
              <Globe2 size={17} />
              <span>
                <strong>{source.title || url.hostname}</strong>
                <small>
                  {url.hostname} · Retrieved {time(source.retrievedAt)}
                </small>
              </span>
              <ExternalLink size={15} />
            </a>
          ) : null;
        })}
      </div>
      <small className={styles.researchTime}>
        {research.cachedFrom
          ? "Evidence retained from a previous investigation"
          : "Evidence retrieved for this investigation"}{" "}
        · {time(research.retrievedAt)}
      </small>
    </section>
  );
}
function Campaign({ run }: { run: ConnectedInvestigation }) {
  const [view, setView] = useState<"candidate" | "strengthened">(
    "strengthened",
  );
  const [selected, setSelected] = useState<string | null>(null);
  const campaign =
    view === "candidate" ? run.candidateCampaign : run.strengthenedCampaign;
  const cell = campaign?.cells.find((item) => item.id === selected);
  return (
    <section className={styles.campaign}>
      <div className={styles.campaignHeading}>
        <h3>The repair faced every condition.</h3>
        <div
          className={styles.policySwitch}
          role="group"
          aria-label="Connected campaign policy"
        >
          <button
            aria-pressed={view === "candidate"}
            onClick={() => {
              setView("candidate");
              setSelected(null);
            }}
          >
            First repair
          </button>
          <button
            aria-pressed={view === "strengthened"}
            onClick={() => {
              setView("strengthened");
              setSelected(null);
            }}
          >
            Stronger repair
          </button>
        </div>
      </div>
      <div className={styles.matrix} data-testid="connected-stress-map">
        {Array.from({ length: 4 }, (_, row) => (
          <div className={styles.matrixRow} key={row}>
            <span>
              {campaign?.cells.find((item) => item.row === row)?.family ??
                "Condition family"}
            </span>
            <div>
              {Array.from({ length: 8 }, (_, column) => {
                const item = campaign?.cells.find(
                  (entry) => entry.row === row && entry.column === column,
                );
                const state = item
                  ? item.result.passed
                    ? "passed"
                    : "failed"
                  : "unchecked";
                return (
                  <button
                    key={column}
                    data-status={state}
                    disabled={!item}
                    className={`${styles.cell} ${styles[state]} ${selected === item?.id ? styles.selectedCell : ""}`}
                    aria-label={`Connected ${item?.family ?? "condition"}, condition ${column + 1}: ${state}`}
                    onClick={() => item && setSelected(item.id)}
                  >
                    {item ? (
                      item.result.passed ? (
                        <Check size={17} />
                      ) : (
                        <X size={17} />
                      )
                    ) : (
                      <span />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {cell ? (
        <div className={styles.cellDetail}>
          <strong>{cell.label}</strong>
          <p>{cell.suite.conditions.join(" · ")}</p>
          {cell.result.checks
            .filter((check) => !check.passed)
            .map((check) => (
              <p key={check.id}>
                {check.label}: {check.detail}
              </p>
            ))}
        </div>
      ) : (
        <p className={styles.matrixHint}>
          Each square records one executed workload. Select a condition to
          inspect it.
        </p>
      )}
      {cell && (
        <ExecutionInspector
          suite={cell.suite}
          mode="baseline"
          initialPolicy={view}
          expectedSourceHash={cell.result.sourceHash}
          expectedPolicyId={cell.result.policyId}
          runtimeVersion={run.runtimeVersion}
        />
      )}
    </section>
  );
}

function GeneratedCampaign({ run }: { run: ConnectedInvestigation }) {
  const [view, setView] = useState<"candidate" | "strengthened">(
    "strengthened",
  );
  const result =
    view === "candidate"
      ? run.candidateExploration
      : run.strengthenedExploration;
  return (
    <section className={styles.generatedHeading}>
      <span className={styles.eyebrow}>
        SERVER-EXECUTED ADVERSARIAL EXPLORATION
      </span>
      <h3>The schedules the first fix missed.</h3>
      <p>
        {result?.completed ?? 0} generated conditions executed with explicit
        arrivals, network faults and event delivery. Each path retains its own
        seed and configuration.
      </p>
      <div
        className={styles.policySwitch}
        role="group"
        aria-label="Connected generated exploration policy"
      >
        <button
          aria-pressed={view === "candidate"}
          disabled={!run.candidateExploration}
          onClick={() => setView("candidate")}
        >
          Initial repair
        </button>
        <button
          aria-pressed={view === "strengthened"}
          disabled={!run.strengthenedExploration}
          onClick={() => setView("strengthened")}
        >
          Stronger repair
        </button>
      </div>
      {result && <RecordedExploration key={result.id} result={result} />}
    </section>
  );
}

export default function ConnectedInvestigationPanel({
  scenario,
  seed,
  visible = true,
}: {
  scenario: ScenarioId;
  seed: number;
  visible?: boolean;
}) {
  const connected = useConnectedInvestigation(scenario, seed);
  const {
    investigation: run,
    readiness,
    checking,
    starting,
    error,
    pollError,
  } = connected;
  const [expanded, setExpanded] = useState(true);
  const [receipt, setReceipt] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const active = Boolean(run && ["queued", "running"].includes(run.status));
  const research = validResearch(run?.research) ? run.research : null;
  const verified = run ? hasCompleteConnectedProof(run) : false;
  const incomplete = run?.status === "completed" && !verified;
  const finalPasses =
    run?.strengthenedCampaign?.cells?.filter((cell) => cell.result.passed)
      .length ?? 0;
  const foundFailures =
    run?.candidateCampaign?.cells?.filter((cell) => !cell.result.passed)
      .length ?? 0;
  const label = run
    ? run.status === "failed"
      ? "Investigation interrupted"
      : run.status === "cancelled"
        ? "Investigation stopped"
        : incomplete
          ? "Evidence needs review"
          : verified
            ? "Recovery verified"
            : stageNames[run.stage]
    : checking
      ? "Checking workflow availability"
      : "Connected investigation";

  useEffect(() => {
    setReceipt(false);
    setExportError("");
    setExpanded(true);
  }, [scenario, seed]);
  useEffect(() => {
    if (!visible) setReceipt(false);
  }, [visible]);

  async function saveRegression() {
    if (!run?.witness || !verified) return;
    setExporting(true);
    setExportError("");
    try {
      const artifact = await createRegressionArtifact(run.witness);
      download(artifact.filename, artifact.content, artifact.mime);
    } catch {
      setExportError(
        "The recorded source could not be confirmed for export. Start a fresh investigation before saving its test.",
      );
    } finally {
      setExporting(false);
    }
  }
  function saveReceipt() {
    if (!run) return;
    download(
      `nightshift-connected-${run.id}.json`,
      JSON.stringify(
        {
          ...run,
          verificationConfirmed: verified,
          execution: {
            orchestration:
              run.orchestration === "n8n-cloud"
                ? "n8n workflow"
                : run.orchestration === "server-canary"
                  ? "Server component check"
                  : "Workflow origin unconfirmed",
            context: "Olostep external documentation context",
            verification:
              "Server-executed reference checkout with explicit policies and independent business checks",
            timing:
              "Logical application timings; computation duration is measured",
            scope:
              "The recorded conditions were tested. This receipt does not establish arbitrary production correctness.",
          },
        },
        null,
        2,
      ),
      "application/json;charset=utf-8",
    );
  }

  return (
    <section
      className={styles.panel}
      data-testid="connected-investigation"
      aria-label="Connected investigation"
    >
      <Briefing
        index="04"
        eyebrow="N8N WORKFLOW + OLOSTEP EVIDENCE"
        title="Investigate with"
        accent="live sources."
        lead="An n8n workflow runs the reference checkout on the server, Olostep retrieves cited documentation, and the same independent business checks decide whether the repair works."
        stepsLabel="What the workflow does"
        steps={CONNECTED_STEPS.map((step) => ({
          title: stepNames[step],
          text: stepDetails[step],
          Icon: stepIcons[step],
        }))}
      />
      <div className={styles.summary}>
        <span className={styles.workflowIcon}>
          <GitBranch size={24} />
        </span>
        <div className={styles.summaryCopy}>
          <span className={styles.eyebrow}>
            {run ? "RECORDED WORKFLOW RUN" : "LAUNCH THE WORKFLOW"}
          </span>
          <h2>{run ? label : "Start a connected investigation."}</h2>
          <p>
            Evidence from live sources. Repairs verified in the reference
            checkout.
          </p>
        </div>
        <div className={styles.summaryActions}>
          {!run ? (
            <button
              className="ns-btn ns-btn-primary"
              data-testid="connected-start"
              onClick={() => void connected.start()}
              disabled={checking || starting || !readiness?.ready}
            >
              {starting ? (
                <LoaderCircle size={17} className={styles.spin} />
              ) : (
                <Globe2 size={17} />
              )}
              <span>
                {starting
                  ? "Starting investigation"
                  : "Start connected investigation"}
              </span>
            </button>
          ) : (
            <>
              <span
                className={`${styles.status} ${verified ? styles.success : run.status === "failed" || incomplete ? styles.danger : ""}`}
                data-testid="connected-stage"
                data-stage={run.stage}
                data-status={run.status}
              >
                {verified ? (
                  <ShieldCheck size={15} />
                ) : run.status === "failed" || incomplete ? (
                  <TriangleAlert size={15} />
                ) : (
                  <Clock3 size={15} />
                )}
                {label}
              </span>
              <button
                className={styles.expand}
                aria-label={
                  expanded
                    ? "Collapse connected investigation"
                    : "Expand connected investigation"
                }
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
              </button>
            </>
          )}
        </div>
        {!run && (
          <div className={styles.startNote}>
            <span>
              {scenarioNames[scenario]} · Workload #{seed}
            </span>
            {checking ? (
              <span className={styles.availability}>
                <LoaderCircle size={14} className={styles.spin} />
                Checking availability…
              </span>
            ) : !readiness?.ready ? (
              <button onClick={connected.reconnect}>
                <TriangleAlert size={14} />
                Workflow currently unavailable. Check again.
              </button>
            ) : (
              <span className={styles.availability} data-ready="true">
                <i />
                Runs the investigation and keeps its evidence.
              </span>
            )}
          </div>
        )}
      </div>
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {run && expanded && (
        <div className={styles.body}>
          <div className={styles.runMeta}>
            <span>
              {scenarioNames[run.scenario]} · Workload #{run.seed}
            </span>
            <span>
              Started {time(run.createdAt)}
              {connected.reused ? " · Existing run retrieved" : ""}
            </span>
            {active && connected.canCancel && (
              <button
                className={styles.cancel}
                data-testid="connected-cancel"
                onClick={() => void connected.cancel()}
                disabled={connected.cancelling}
              >
                {connected.cancelling ? (
                  <LoaderCircle size={13} className={styles.spin} />
                ) : (
                  <Square size={12} />
                )}{" "}
                {connected.cancelling
                  ? "Stopping investigation"
                  : "Stop investigation"}
              </button>
            )}
          </div>
          <ol className={styles.steps} aria-label="Connected workflow progress">
            {CONNECTED_STEPS.map((step, index) => {
              const done = run.events.some(
                (event) => event.stage === step && event.status === "completed",
              );
              const current = run.stage === step && active;
              const Icon = stepIcons[step];
              return (
                <li
                  key={step}
                  className={`${done ? styles.stepDone : ""} ${current ? styles.stepCurrent : ""}`}
                >
                  <span>
                    {done ? (
                      <Check size={16} />
                    ) : current ? (
                      <LoaderCircle size={16} className={styles.spin} />
                    ) : (
                      <Icon size={16} />
                    )}
                  </span>
                  <small>{String(index + 1).padStart(2, "0")}</small>
                  <strong>{stepNames[step]}</strong>
                </li>
              );
            })}
          </ol>
          {pollError && (
            <div className={styles.connectionIssue} role="status">
              <TriangleAlert size={19} />
              <p>
                {pollError}
                <small>The last received evidence remains here.</small>
              </p>
              <button
                data-testid="connected-poll-retry"
                onClick={connected.reconnect}
              >
                <RefreshCw size={15} />
                Check updates
              </button>
            </div>
          )}
          {run.error && (
            <div className={styles.error} role="alert">
              {run.error}
            </div>
          )}
          {incomplete && (
            <div className={styles.error} role="alert">
              This receipt does not contain a complete matching verification.
              Recovery remains unconfirmed; start a fresh investigation to
              repeat the checks.
            </div>
          )}
          <div className={styles.liveGrid}>
            <div className={styles.events} data-testid="connected-events">
              <span className={styles.eyebrow}>WORKFLOW OBSERVATIONS</span>
              {run.events.length ? (
                <ol>
                  {run.events.slice(-5).map((event) => (
                    <li key={event.id}>
                      <span
                        className={`${styles.eventIcon} ${event.status === "failed" ? styles.eventFailed : ""}`}
                      >
                        {event.status === "completed" ? (
                          <Check size={13} />
                        ) : event.status === "failed" ? (
                          <X size={13} />
                        ) : (
                          <span />
                        )}
                      </span>
                      <div>
                        <strong>{event.label}</strong>
                        <p>{event.detail}</p>
                        <time dateTime={event.at}>{time(event.at)}</time>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={styles.waiting}>
                  Waiting for the workflow&apos;s first recorded observation.
                </p>
              )}
              {active && (
                <p className={styles.waiting}>
                  Updates appear when the workflow records them.
                </p>
              )}
            </div>
            {research ? (
              <Research research={research} />
            ) : (
              <div className={styles.evidenceWaiting}>
                <span className={styles.iconTile}>
                  <BookOpen size={23} />
                </span>
                <h3>Sources belong beside the conclusion.</h3>
                <p>
                  {run.status === "failed"
                    ? "External evidence was not completed for this run. No research conclusion has been claimed."
                    : "The investigation will attach its retrieved documentation and explain how it relates to the observed failure."}
                </p>
              </div>
            )}
          </div>
          <div
            className={styles.proof}
            data-testid="connected-proof"
            data-verified={verified ? "true" : "false"}
          >
            <div className={styles.proofTitle}>
              <span className={styles.proofIcon}>
                <ShieldCheck size={22} />
              </span>
              <div>
                <strong>
                  {verified
                    ? "The repair earned its result."
                    : "The business checks decide the result."}
                </strong>
                <p>
                  {verified
                    ? `${run.witness?.reducedCount} requests retained. All 32 generated conditions passed for the recorded source.`
                    : "Recovery stays unconfirmed until the retained failure and the complete stress campaign pass."}
                </p>
              </div>
            </div>
            {run.candidateCampaign && (
              <div className={styles.proofStats}>
                <div>
                  <strong>{foundFailures}</strong>
                  <span>conditions broke the first repair</span>
                </div>
                <div>
                  <strong>{run.witness?.reducedCount ?? "—"}</strong>
                  <span>requests retained in the failure</span>
                </div>
                <div>
                  <strong>
                    {finalPasses}
                    <small> / 32</small>
                  </strong>
                  <span>stronger-repair conditions passed</span>
                </div>
              </div>
            )}
            <div className={styles.proofActions}>
              <button
                className="ns-btn ns-btn-secondary"
                data-testid="connected-receipt"
                onClick={() => setReceipt(true)}
              >
                <FileText size={16} />
                Inspect workflow receipt
              </button>
              <button
                className="ns-btn ns-btn-primary"
                data-testid="connected-regression"
                onClick={() => void saveRegression()}
                disabled={!verified || exporting}
              >
                {exporting ? (
                  <LoaderCircle size={16} className={styles.spin} />
                ) : (
                  <Download size={16} />
                )}
                Save regression test
              </button>
              {!active && (
                <button
                  className={styles.reset}
                  data-testid="connected-dismiss"
                  onClick={connected.dismiss}
                >
                  Back to investigation setup
                </button>
              )}
            </div>
            {exportError && (
              <p className={styles.error} role="alert">
                {exportError}
              </p>
            )}
          </div>
        </div>
      )}
      {receipt && run && (
        <Dialog
          title="Connected investigation receipt"
          onClose={() => setReceipt(false)}
          wide
        >
          <div className={styles.receiptIntro}>
            <span className={styles.eyebrow}>
              RECORDED WORKFLOW / {scenarioNames[run.scenario]}
            </span>
            <h3>
              {verified
                ? "Recovery verified against the recorded conditions."
                : "The investigation's evidence so far."}
            </h3>
            <p>
              This investigation uses n8n orchestration, Olostep context, and
              independent server checks of the reference checkout's customer
              outcomes. The recorded state shows which steps have completed.
            </p>
            <dl>
              <div>
                <dt>Incident</dt>
                <dd>{run.id}</dd>
              </div>
              <div>
                <dt>Workload</dt>
                <dd>#{run.seed}</dd>
              </div>
              <div>
                <dt>Latest record</dt>
                <dd>{time(run.updatedAt)}</dd>
              </div>
              <div>
                <dt>State</dt>
                <dd>{label}</dd>
              </div>
            </dl>
          </div>
          {research && <Research research={research} />}
          {run.proofValidation &&
            (!run.proofValidation.current ||
              run.proofValidation.status !== "verified") && (
              <p className={styles.archivedScope}>
                {run.proofValidation.detail}
              </p>
            )}
          {(run.candidateCampaign || run.strengthenedCampaign) && (
            <Campaign run={run} />
          )}
          {(run.candidateExploration || run.strengthenedExploration) && (
            <GeneratedCampaign run={run} />
          )}
          {run.witness && (
            <section className={styles.retained}>
              <span className={styles.eyebrow}>RETAINED FAILURE</span>
              <h3>
                {run.witness.originalCount} requests reduced to{" "}
                {run.witness.reducedCount}.
              </h3>
              <p>{run.witness.invariantLabel}</p>
              <div className={styles.requestPair}>
                {run.witness.suite.requests.map((request) => (
                  <div key={request.id}>
                    <strong>{request.tenant}</strong>
                    <span>
                      {request.orderId ?? request.productId} ·{" "}
                      {request.currency}
                    </span>
                    <code>{request.id}</code>
                  </div>
                ))}
              </div>
              <p className={styles.caveat}>
                The initial records and fault schedule are retained. Reduction
                finds a small reproducer within its bounded search.
              </p>
            </section>
          )}
          {run.verification && (
            <section className={styles.checks}>
              <h3>Independent business checks</h3>
              <ul>
                {run.verification.checks.map((check) => (
                  <li
                    key={check.id}
                    className={
                      check.passed ? styles.checkPassed : styles.checkFailed
                    }
                  >
                    {check.passed ? <Check size={17} /> : <X size={17} />}
                    <div>
                      <strong>{check.label}</strong>
                      <p>{check.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className={styles.fingerprint}>
                Source SHA-256 <code>{run.verification.sourceHash}</code>
              </p>
            </section>
          )}
          <div className={styles.receiptFoot}>
            <p>
              Verification executes declared strategies in a reference checkout.
              Service timings are modeled. These results establish the tested
              conditions, rather than every possible production failure.
            </p>
            <button
              className="ns-btn ns-btn-secondary"
              data-testid="connected-download-receipt"
              onClick={saveReceipt}
            >
              <Download size={17} />
              Download workflow evidence
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
