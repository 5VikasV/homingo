"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  Code2,
  FileCode2,
  History,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Mail,
  KeyRound,
  Play,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Square,
  Share2,
  Link2,
  TriangleAlert,
  Upload,
  Workflow,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { STARTER_TARGETS } from "@/lib/ai-repair/contracts";
import { assertValidationExamples } from "@/lib/ai-repair/validation-examples";
import type { ContractId } from "@/lib/ai-repair/types";
import type { AiRepairRun } from "@/lib/ai-repair/run-types";
import { Briefing, HowTo, StepTag } from "./ui";
import {
  useAiAccess,
  useAiRepair,
  type RepairSubmission,
} from "./use-ai-repair";
import styles from "./ai-repair-workspace.module.css";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const json = (value: unknown) => JSON.stringify(value, null, 2);
const running = (run: AiRepairRun | null) =>
  run?.status === "queued" || run?.status === "running";
const labels = {
  queued: "Queued for execution",
  running: "Investigation running",
  verified: "Repair verified",
  rejected: "Repair rejected",
  failed: "Investigation interrupted",
  cancelled: "Investigation cancelled",
};
const verificationLabel = (run: AiRepairRun) =>
  run.status === "verified" && run.contractId === "custom-json"
    ? run.verificationScope === "held-out-examples"
      ? "Held-out examples verified"
      : "Declared examples verified"
    : labels[run.status];
const defaultValidationExamples = () =>
  json([{ input: { items: [8, -2, 3] }, expected: { total: 9 } }]);
const date = (value: string) =>
  Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString()
    : "Timestamp unavailable";

/** A verified headline requires an installed-source receipt, not just a status string. */
function hasVerifiedEvidence(run: AiRepairRun) {
  const result = run.finalVerification,
    candidate = run.candidates.at(-1);
  return (
    run.status === "verified" &&
    run.providerEvidence === "observed" &&
    result?.passed === true &&
    result.complete === true &&
    result.testsTotal > 0 &&
    result.testsPassed === result.testsTotal &&
    result.testsFailed === 0 &&
    result.checks.length === result.testsTotal &&
    result.checks.every((check) => check.passed) &&
    result.execution?.results?.length > 0 &&
    result.execution?.receipt?.completed === true &&
    result.execution?.receipt?.provider === "Vercel Sandbox" &&
    run.modelAttempts.some(
      (attempt) =>
        attempt.status === "completed" && Boolean(attempt.responseId),
    ) &&
    Boolean(candidate?.sourceHash) &&
    result.sourceHash === candidate?.sourceHash &&
    result.installedSourceHash === candidate?.sourceHash &&
    run.certification?.candidateHash === candidate?.sourceHash &&
    run.certification?.fixtureHash === result.fixtureHash
  );
}

function sourceDiff(before: string, after: string) {
  const left = before.split("\n"),
    right = after.split("\n");
  let prefix = 0,
    suffix = 0;
  while (
    prefix < left.length &&
    prefix < right.length &&
    left[prefix] === right[prefix]
  )
    prefix++;
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    left[left.length - suffix - 1] === right[right.length - suffix - 1]
  )
    suffix++;
  if (prefix === left.length && prefix === right.length)
    return "No source changes.";
  return [
    "--- submitted.mjs",
    "+++ candidate.mjs",
    `@@ -1,${left.length} +1,${right.length} @@`,
    ...left.slice(0, prefix).map((line) => ` ${line}`),
    ...left.slice(prefix, left.length - suffix).map((line) => `-${line}`),
    ...right.slice(prefix, right.length - suffix).map((line) => `+${line}`),
    ...left.slice(left.length - suffix).map((line) => ` ${line}`),
  ].join("\n");
}

function ExecutionEvidence({
  value,
  label,
}: {
  value: unknown;
  label: string;
}) {
  const summary = record(value),
    execution = record(summary.execution),
    receipt = record(execution.receipt);
  if (!Object.keys(execution).length)
    return (
      <p className={styles.empty}>
        No {label.toLowerCase()} execution has been recorded yet.
      </p>
    );
  const results = Array.isArray(execution.results)
    ? execution.results.map(record)
    : [];
  const checks = results.flatMap((item) =>
    Array.isArray(item.checks) ? item.checks.map(record) : [],
  );
  const passed = checks.filter((item) => item.passed === true).length;
  const complete = summary.complete === true && receipt.completed === true;
  const accepted =
    complete && summary.passed === true && receipt.exitCode === 0;
  return (
    <section className={styles.execution} aria-label={label}>
      <div className={styles.evidenceTop}>
        <h3>{label}</h3>
        <span data-passed={accepted}>
          {accepted ? <Check size={16} /> : <TriangleAlert size={16} />}
          {!complete
            ? "Execution incomplete"
            : accepted
              ? "Business checks hold"
              : "Business checks failed"}
        </span>
      </div>
      <div className={styles.metrics}>
        <span>
          <strong>{results.length}</strong> executed fixtures
        </span>
        <span>
          <strong>
            {passed}/{checks.length}
          </strong>{" "}
          business checks hold
        </span>
        <span>
          <strong>
            {typeof receipt.exitCode === "number" ? receipt.exitCode : "—"}
          </strong>{" "}
          process exit
        </span>
        <span>
          <strong>{complete ? "Complete" : "Incomplete"}</strong> expected
          execution corpus
        </span>
      </div>
      {checks.length > 0 && (
        <div className={styles.checks}>
          {checks.map((item, index) => (
            <div
              key={`${index}-${String(item.id ?? "check")}`}
              data-passed={item.passed === true}
            >
              {item.passed === true ? (
                <Check size={16} />
              ) : (
                <TriangleAlert size={16} />
              )}
              <span>
                <strong>{String(item.label ?? "Business invariant")}</strong>
                <small>{String(item.detail ?? "")}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      <dl className={styles.receipt}>
        <div>
          <dt>Execution provider</dt>
          <dd>
            {String(
              execution.executionProvider ?? receipt.provider ?? "Not recorded",
            )}
          </dd>
        </div>
        <div>
          <dt>Installed source SHA-256</dt>
          <dd>{String(execution.installedSourceHash ?? "Not recorded")}</dd>
        </div>
        <div>
          <dt>Fixture SHA-256</dt>
          <dd>{String(execution.fixtureHash ?? "Not recorded")}</dd>
        </div>
        {Boolean(receipt.sandboxId) && (
          <div>
            <dt>Sandbox identity</dt>
            <dd>{String(receipt.sandboxId)}</dd>
          </div>
        )}
      </dl>
      {results.map((result, index) => (
        <details
          className={styles.detail}
          key={String(result.fixtureId ?? index)}
        >
          <summary>
            {result.passed === true ? (
              <Check size={15} />
            ) : (
              <TriangleAlert size={15} />
            )}
            Fixture {String(result.fixtureId ?? index + 1)} — requests,
            responses and recorded effects
            <ChevronDown size={15} />
          </summary>
          <pre>{json(result)}</pre>
        </details>
      ))}
    </section>
  );
}

function RunEvidence({
  run,
  cancelling,
  onCancel,
  accountId,
}: {
  accountId: string;
  run: AiRepairRun;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const [view, setView] = useState("investigation");
  const [candidateIndex, setCandidateIndex] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState("");
  const [publicUrl, setPublicUrl] = useState("");
  const [sharing, setSharing] = useState(false),
    [revoking, setRevoking] = useState(false),
    [shareError, setShareError] = useState(""),
    [shareMessage, setShareMessage] = useState("");
  const scopeEpoch = useRef(0);
  const requests = useRef(new Set<AbortController>());
  useEffect(() => {
    scopeEpoch.current += 1;
    setPublicUrl("");
    setShareError("");
    setShareMessage("");
    setSharing(false);
    setRevoking(false);
    return () => {
      scopeEpoch.current += 1;
      requests.current.forEach((controller) => controller.abort());
      requests.current.clear();
    };
  }, [run.id, accountId]);
  const candidate =
    run.candidates[candidateIndex ?? Math.max(0, run.candidates.length - 1)];
  const verified = hasVerifiedEvidence(run);
  const visibleLabel =
    run.status === "verified" && !verified
      ? "Verification receipt needs review"
      : verificationLabel(run);
  async function passport() {
    if (exporting) return;
    const epoch = scopeEpoch.current,
      controller = new AbortController();
    requests.current.add(controller);
    setExporting(true);
    setExportError("");
    try {
      const response = await fetch(
        `/api/ai-runs/${encodeURIComponent(run.id)}/passport`,
        {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : "The Repair Passport could not be downloaded.",
        );
      }
      const blob = await response.blob();
      if (epoch !== scopeEpoch.current || controller.signal.aborted) return;
      const url = URL.createObjectURL(blob),
        anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `nightshift-ai-repair-${run.id}.zip`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      if (epoch === scopeEpoch.current && !controller.signal.aborted)
        setExportError(
          cause instanceof Error
            ? cause.message
            : "The evidence could not be downloaded.",
        );
    } finally {
      requests.current.delete(controller);
      if (epoch === scopeEpoch.current) setExporting(false);
    }
  }
  async function changeSharing(revoke: boolean) {
    if (!verified || sharing || revoking) return;
    const epoch = scopeEpoch.current,
      controller = new AbortController();
    requests.current.add(controller);
    setShareError("");
    setShareMessage("");
    if (revoke) setRevoking(true);
    else setSharing(true);
    try {
      const response = await fetch(
        `/api/ai-runs/${encodeURIComponent(run.id)}/share`,
        {
          method: revoke ? "DELETE" : "POST",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : "Public sharing could not be updated.",
        );
      if (epoch !== scopeEpoch.current || controller.signal.aborted) return;
      if (revoke) {
        if (body.revoked !== true)
          throw new Error("Revocation could not be confirmed.");
        setPublicUrl("");
        setShareMessage("Public proof links revoked.");
      } else {
        if (
          typeof body.url !== "string" ||
          body.expiresInDays !== 7 ||
          body.scope !== "read-only-source-and-evidence"
        )
          throw new Error(
            "The server did not return a valid public proof link.",
          );
        const url = new URL(body.url, window.location.origin);
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          !/^\/share\/ai\/[A-Za-z0-9_-]{32,128}$/.test(url.pathname)
        )
          throw new Error(
            "The server did not return a valid public proof link.",
          );
        setPublicUrl(url.href);
        setShareMessage("Public proof link created. It expires in 7 days.");
      }
    } catch (cause) {
      if (epoch === scopeEpoch.current && !controller.signal.aborted)
        setShareError(
          cause instanceof Error
            ? cause.message
            : "Public sharing could not be updated.",
        );
    } finally {
      requests.current.delete(controller);
      if (epoch === scopeEpoch.current) {
        setSharing(false);
        setRevoking(false);
      }
    }
  }
  return (
    <section className={styles.run} data-testid="ai-repair-run">
      <div className={styles.runHead}>
        <div>
          <StepTag step="02">THE INVESTIGATION</StepTag>
          <h2>{visibleLabel}</h2>
          <p>
            {running(run)
              ? `Current stage: ${run.currentStage.replaceAll("-", " ")}`
              : verified
                ? "The exact model-written source passed the retained checks."
                : "The recorded outcome and its evidence remain available for inspection."}
          </p>
        </div>
        <span
          className={styles.status}
          data-status={
            verified
              ? "verified"
              : run.status === "verified"
                ? "failed"
                : run.status
          }
        >
          {running(run) ? (
            <LoaderCircle size={16} className={styles.spin} />
          ) : verified ? (
            <ShieldCheck size={16} />
          ) : (
            <ScanLine size={16} />
          )}
          {visibleLabel}
        </span>
      </div>
      <div className={styles.runMeta}>
        <code>{run.id}</code>
        <span>{date(run.createdAt)}</span>
        <span>
          {run.candidates.length} actual candidate
          {run.candidates.length === 1 ? "" : "s"}
        </span>
      </div>
      <p className={styles.scope}>{run.scope}</p>
      {run.finalVerification && (
        <p className={styles.scope}>
          Runtime: {run.finalVerification.execution.receipt.runtimeVersion}.
          Final corpus: {run.finalVerification.execution.results.length}{" "}
          fixtures. Exact inputs, seeds and conditions travel in the Repair
          Passport.
        </p>
      )}
      {run.finalVerification?.execution.receipt.runtimeVersion ===
        "nightshift-source-execution/1.0.0" && (
        <p className={styles.error} role="note">
          Archived v1 evidence predates concurrent payment execution and
          stricter payment ownership checks. Start a fresh investigation for
          current verification.
        </p>
      )}
      {run.error && (
        <p className={styles.error} role="alert">
          <TriangleAlert size={17} />
          {run.error}
        </p>
      )}
      <div className={styles.runActions}>
        {running(run) ? (
          <button
            className={styles.secondary}
            onClick={onCancel}
            disabled={cancelling}
          >
            {cancelling ? (
              <LoaderCircle size={16} className={styles.spin} />
            ) : (
              <Square size={16} />
            )}
            {cancelling ? "Stopping investigation…" : "Cancel investigation"}
          </button>
        ) : (
          <button
            className={styles.secondary}
            onClick={() => void passport()}
            disabled={exporting}
          >
            {exporting ? (
              <LoaderCircle size={16} className={styles.spin} />
            ) : (
              <ArrowDownToLine size={16} />
            )}
            Download Repair Passport
          </button>
        )}
        <span>
          Model actions and verification results are recorded independently.
        </span>
      </div>
      {exportError && (
        <p className={styles.error} role="alert">
          {exportError}
        </p>
      )}
      {verified && (
        <section
          className={styles.publicShare}
          aria-label="Public proof sharing"
          data-testid="ai-proof-sharing"
        >
          <div>
            <Share2 size={21} />
            <span>
              <strong>Share verified evidence</strong>
              <p>
                Publishes submitted source and evidence for 7 days. Anyone with
                the link can read and download the proof; the link cannot start
                investigations or spend your allowance.
              </p>
            </span>
          </div>
          <div className={styles.shareActions}>
            <button
              className={styles.secondary}
              onClick={() => void changeSharing(false)}
              disabled={sharing || revoking}
            >
              {sharing ? (
                <LoaderCircle size={16} className={styles.spin} />
              ) : (
                <Link2 size={16} />
              )}
              Create public proof link
            </button>
            <button
              className={styles.textButton}
              onClick={() => void changeSharing(true)}
              disabled={sharing || revoking}
            >
              {revoking ? "Revoking…" : "Revoke public proof links"}
            </button>
          </div>
          {publicUrl && (
            <a
              className={styles.publicLink}
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {publicUrl}
              <ArrowRight size={16} />
            </a>
          )}
          {shareMessage && (
            <p className={styles.shareMessage} role="status">
              {shareMessage}
            </p>
          )}
          {shareError && (
            <p className={styles.error} role="alert">
              {shareError}
            </p>
          )}
        </section>
      )}
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="AI repair evidence"
      >
        {[
          ["investigation", "Investigation"],
          ["source", "Source comparison"],
          ["verification", "Verification"],
          ["requests", "Model requests"],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={view === id}
            aria-controls={`ai-evidence-${id}`}
            id={`ai-evidence-tab-${id}`}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`ai-evidence-${view}`}
        aria-labelledby={`ai-evidence-tab-${view}`}
        className={styles.evidenceBody}
      >
        {view === "investigation" && (
          <>
            <HowTo label="What the agent actually did">
              Each event below comes from the stored server investigation.
              Candidate proposals and independent execution verdicts are
              distinct actions.
            </HowTo>
            <ol className={styles.timeline}>
              {run.events.map((event) => (
                <li key={event.id} data-kind={event.kind}>
                  <span className={styles.eventDot} />
                  <div>
                    <span className={styles.eventTime}>
                      {date(event.at)} · {event.kind.replaceAll("-", " ")}
                    </span>
                    <h3>{event.title}</h3>
                    <p>{event.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            {run.events.length === 0 && (
              <p className={styles.empty}>
                Waiting for the first server event.
              </p>
            )}
          </>
        )}
        {view === "source" && (
          <>
            {run.candidates.length > 0 && (
              <label className={styles.candidatePicker}>
                Inspect candidate
                <select
                  value={candidateIndex ?? run.candidates.length - 1}
                  onChange={(event) =>
                    setCandidateIndex(Number(event.target.value))
                  }
                >
                  {run.candidates.map((item, index) => (
                    <option value={index} key={item.id}>
                      Candidate {index + 1} · {item.sourceHash.slice(0, 12)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {candidate ? (
              <>
                <p className={styles.rationale}>{candidate.rationale}</p>
                <div className={styles.sourceCompare}>
                  <div>
                    <h3>Submitted implementation</h3>
                    <pre>{run.originalSource}</pre>
                  </div>
                  <div>
                    <h3>Model-written candidate</h3>
                    <pre>{candidate.source}</pre>
                  </div>
                </div>
                <details className={styles.detail}>
                  <summary>
                    <Code2 size={16} />
                    Patch differences
                    <ChevronDown size={15} />
                  </summary>
                  <pre>{sourceDiff(run.originalSource, candidate.source)}</pre>
                </details>
                <dl className={styles.receipt}>
                  <div>
                    <dt>Candidate source SHA-256</dt>
                    <dd>{candidate.sourceHash}</dd>
                  </div>
                  <div>
                    <dt>Observed evidence references</dt>
                    <dd>
                      {candidate.evidenceIds.join(", ") ||
                        "No references recorded"}
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className={styles.empty}>
                The model has not submitted a candidate. A repair is never
                filled in from the reference-policy library.
              </p>
            )}
          </>
        )}
        {view === "verification" && (
          <>
            <HowTo label="How the verdict is decided">
              The model cannot mark its own patch as correct. Recorded source
              execution is checked against business invariants, then a frozen
              candidate faces independent final fixtures.
            </HowTo>
            <ExecutionEvidence
              value={run.baseline}
              label="Submitted source baseline"
            />
            {candidate && (
              <ExecutionEvidence
                value={candidate.verification}
                label="Candidate diagnostic execution"
              />
            )}
            <ExecutionEvidence
              value={run.finalVerification}
              label="Independent final verification"
            />
          </>
        )}
        {view === "requests" && (
          <>
            <HowTo label="Actual model provenance">
              Provider response identifiers, model usage and recorded tool calls
              belong to real requests. Empty records do not establish that a
              model ran.
            </HowTo>
            {run.modelAttempts.length ? (
              run.modelAttempts.map((attempt, index) => (
                <details
                  key={index}
                  className={styles.detail}
                  open={index === run.modelAttempts.length - 1}
                >
                  <summary>
                    <Workflow size={16} />
                    Model request {index + 1}
                    <ChevronDown size={15} />
                  </summary>
                  <pre>{json(attempt)}</pre>
                </details>
              ))
            ) : (
              <p className={styles.empty}>
                No model response has been recorded yet.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export default function AIRepairWorkspace({
  active = true,
}: {
  active?: boolean;
}) {
  const session = authClient.useSession();
  const user = session.data?.user;
  const membership = useAiAccess(active, user?.id);
  const control = useAiRepair(
    active,
    membership.approved ? user?.id : undefined,
  );
  const [accountMode, setAccountMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState("");
  const [invitation, setInvitation] = useState("");
  useEffect(() => {
    if (control.run && !running(control.run)) void membership.refresh();
  }, [control.run?.id, control.run?.status, membership.refresh]);
  const [contractId, setContractId] = useState<ContractId>(
    STARTER_TARGETS[0].id,
  );
  const [source, setSource] = useState(STARTER_TARGETS[0].source);
  const [description, setDescription] = useState("");
  const [relations, setRelations] = useState<string[]>(["order-independent"]);
  const [examplesText, setExamplesText] = useState(
    json(STARTER_TARGETS[0].examples),
  );
  const [validationText, setValidationText] = useState(
    defaultValidationExamples,
  );
  const [inputError, setInputError] = useState(""),
    [authError, setAuthError] = useState(""),
    [signingIn, setSigningIn] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const previousIdentity = useRef(user?.id);
  useEffect(() => {
    if (previousIdentity.current && previousIdentity.current !== user?.id) {
      setContractId(STARTER_TARGETS[0].id);
      setSource(STARTER_TARGETS[0].source);
      setExamplesText(json(STARTER_TARGETS[0].examples));
      setValidationText(defaultValidationExamples());
      setDescription("");
      setInvitation("");
      setPassword("");
      setInputError("");
    }
    previousIdentity.current = user?.id;
  }, [user?.id]);
  const target = STARTER_TARGETS.find((item) => item.id === contractId)!;
  const authConfigured = control.readiness?.authConfigured === true;
  const disabled =
    !user ||
    !membership.approved ||
    !control.readiness?.ready ||
    control.busy ||
    control.loadingRun;
  function targetChanged(value: ContractId) {
    const next = STARTER_TARGETS.find((item) => item.id === value)!;
    setContractId(value);
    setSource(next.source);
    setExamplesText(json(next.examples));
    setValidationText(defaultValidationExamples());
    setInputError("");
  }
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.files?.[0];
    if (!value) return;
    try {
      if (value.size > 24576)
        throw new Error("Choose a single JavaScript handler at most 24 KiB.");
      setSource(await value.text());
      setInputError("");
    } catch (cause) {
      setInputError(
        cause instanceof Error
          ? cause.message
          : "This source file could not be read.",
      );
    }
    event.target.value = "";
  }
  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSigningIn(true);
    setAuthError("");
    try {
      if (password.length < 12 || password.length > 128)
        throw new Error("Use a password between 12 and 128 characters.");
      if (accountMode === "signup" && !name.trim())
        throw new Error("Enter your name to create an account.");
      const result =
        accountMode === "signup"
          ? await authClient.signUp.email({
              name: name.trim(),
              email: email.trim(),
              password,
            })
          : await authClient.signIn.email({ email: email.trim(), password });
      if (result.error)
        throw new Error(
          result.error.message || "Account sign-in could not complete.",
        );
      setPassword("");
    } catch (cause) {
      setAuthError(
        cause instanceof Error
          ? cause.message
          : "Account sign-in could not complete.",
      );
    } finally {
      setSigningIn(false);
    }
  }
  async function signOut() {
    setAuthError("");
    try {
      const result = await authClient.signOut();
      if (result.error)
        throw new Error(result.error.message || "Sign-out could not complete.");
    } catch (cause) {
      setAuthError(
        cause instanceof Error ? cause.message : "Sign-out could not complete.",
      );
    }
  }
  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await membership.redeem(invitation)) setInvitation("");
  }
  async function submit() {
    setInputError("");
    try {
      if (!source.trim())
        throw new Error("Add the JavaScript implementation to investigate.");
      const examples: unknown = JSON.parse(examplesText);
      if (
        !Array.isArray(examples) ||
        !examples.length ||
        examples.length > 16 ||
        examples.some(
          (example) =>
            !example || typeof example !== "object" || !("input" in example),
        )
      )
        throw new Error("Provide 1–16 JSON examples with an input field.");
      if (contractId === "custom-json" && !relations.length)
        throw new Error(
          "Declare at least one input relationship for independent custom verification.",
        );
      if (
        contractId === "custom-json" &&
        examples.some((example) => !("expected" in example))
      )
        throw new Error(
          "Every custom example needs an expected output. Custom verification covers your declared examples.",
        );
      let validationExamples: RepairSubmission["validationExamples"];
      if (contractId === "custom-json") {
        const parsed: unknown = JSON.parse(validationText);
        if (
          !Array.isArray(parsed) ||
          parsed.some(
            (e) =>
              !e ||
              typeof e !== "object" ||
              !("input" in e) ||
              !("expected" in e),
          )
        )
          throw new Error(
            "Provide held-out validation examples with input and expected fields.",
          );
        validationExamples = parsed;
        assertValidationExamples({
          contractId,
          source,
          examples: examples as RepairSubmission["examples"],
          validationExamples,
          relations: relations as AiRepairRun["relations"],
        });
      }
      await control.start({
        contractId,
        source,
        examples: examples as RepairSubmission["examples"],
        ...(contractId === "custom-json"
          ? { relations, validationExamples }
          : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
    } catch (cause) {
      setInputError(
        cause instanceof Error
          ? cause.message
          : "Check the submitted source and JSON examples.",
      );
    }
  }
  return (
    <section
      className={styles.workspace}
      data-testid="ai-repair-workspace"
      aria-labelledby="ai-repair-title"
    >
      <Briefing
        index="01"
        eyebrow="MODEL-WRITTEN CODE · INDEPENDENT VERIFICATION"
        titleId="ai-repair-title"
        title="Bring the bug."
        accent="Make AI earn the fix."
        lead="Submit a JavaScript handler and observed behavior. An AI investigator inspects the evidence, writes new source, and has to survive execution and independent business checks."
        stepsLabel="How a repair earns its verdict"
        steps={[
          {
            title: "Inspect",
            text: "Source, examples and observed failures",
            Icon: ScanLine,
          },
          {
            title: "Write",
            text: "New code from actual model requests",
            Icon: Code2,
          },
          {
            title: "Challenge",
            text: "Execute it against independent checks",
            Icon: ShieldCheck,
          },
          {
            title: "Keep",
            text: "Private history and a runnable passport",
            Icon: FileCode2,
          },
        ]}
      />
      {control.readiness?.publishedProofUrl && (
        <p className={styles.proofEntry}>
          <a
            className={styles.textButton}
            href={control.readiness.publishedProofUrl}
          >
            Inspect a verified repair <ArrowRight size={17} />
          </a>
        </p>
      )}
      <div className={styles.account} data-testid="ai-account">
        <div>
          <LockKeyhole size={21} />
          <span>
            <strong>
              {user
                ? `Signed in as ${user.name || "NIGHTSHIFT user"}`
                : "Your repairs belong to your account."}
            </strong>
            <small>
              {user
                ? membership.approved
                  ? "Approved access · private history and individual execution allowances."
                  : "Your account is signed in. Redeem your invitation to enable provider-backed work."
                : "Sign in with email and password. An invitation grants access to model calls and isolated execution; source editing is available below."}
            </small>
          </span>
        </div>
        {session.isPending ? (
          <span className={styles.pending}>
            <LoaderCircle size={16} className={styles.spin} />
            Checking session…
          </span>
        ) : user ? (
          <button className={styles.secondary} onClick={() => void signOut()}>
            <LogOut size={16} />
            Sign out
          </button>
        ) : (
          <span className={styles.accountMethod}>
            <Mail size={16} />
            Email + password
          </span>
        )}
      </div>
      {!user && !session.isPending && (
        <section className={styles.authPanel} aria-label="Account sign-in">
          <div className={styles.authIntro}>
            <span className={styles.eyebrow}>ACCOUNT ACCESS</span>
            <h2>
              {accountMode === "signup"
                ? "Create your NIGHTSHIFT account."
                : "Sign in to your workspace."}
            </h2>
            <p>
              Your code and investigation history stay private to your account.
              Signing up does not spend model or Sandbox credits.
            </p>
            <div className={styles.authSwitch}>
              <button
                type="button"
                aria-pressed={accountMode === "signin"}
                onClick={() => {
                  setAccountMode("signin");
                  setAuthError("");
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                aria-pressed={accountMode === "signup"}
                onClick={() => {
                  setAccountMode("signup");
                  setAuthError("");
                }}
              >
                Create account
              </button>
            </div>
          </div>
          <form
            className={styles.authForm}
            onSubmit={(event) => void authenticate(event)}
          >
            {accountMode === "signup" && (
              <label>
                Name
                <input
                  autoComplete="name"
                  name="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  maxLength={100}
                  disabled={signingIn}
                />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                name="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                maxLength={254}
                disabled={signingIn}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={
                  accountMode === "signup" ? "new-password" : "current-password"
                }
                name="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={12}
                maxLength={128}
                disabled={signingIn}
              />
              <small>12–128 characters</small>
            </label>
            <button
              className={styles.primary}
              type="submit"
              disabled={!authConfigured || signingIn || control.checking}
            >
              {signingIn ? (
                <LoaderCircle size={17} className={styles.spin} />
              ) : (
                <Mail size={17} />
              )}
              {accountMode === "signup"
                ? "Create your account"
                : "Sign in with email"}
            </button>
            {!authConfigured && (
              <small className={styles.formNote}>
                Email sign-in is waiting for database and session configuration.
              </small>
            )}
          </form>
        </section>
      )}
      {authError && (
        <p className={styles.error} role="alert">
          {authError}
        </p>
      )}
      {user && membership.loading && (
        <p className={styles.pending}>
          <LoaderCircle size={16} className={styles.spin} />
          Checking your access…
        </p>
      )}
      {user && !membership.approved && !membership.loading && (
        <section className={styles.invitation} data-testid="ai-invitation">
          <div>
            <KeyRound size={24} />
            <h2>Unlock your investigation allowance.</h2>
            <p>
              Use the single-use invitation issued for your signed-in email.
              This grants access to model-backed repairs and isolated
              verification with individual limits.
            </p>
          </div>
          <form onSubmit={(event) => void redeem(event)}>
            <label>
              Invitation code
              <input
                name="invitation"
                type="text"
                autoComplete="off"
                value={invitation}
                onChange={(event) => setInvitation(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                disabled={membership.redeeming}
                spellCheck={false}
              />
            </label>
            <button
              className={styles.primary}
              type="submit"
              disabled={membership.redeeming}
            >
              {membership.redeeming ? (
                <LoaderCircle size={16} className={styles.spin} />
              ) : (
                <KeyRound size={16} />
              )}
              Redeem invitation
            </button>
          </form>
        </section>
      )}
      {membership.error && (
        <p className={styles.error} role="alert">
          {membership.error}
        </p>
      )}
      {user && membership.approved && membership.access?.usage && (
        <div
          className={styles.allowances}
          aria-label="Your remaining starts today"
        >
          <strong>Your remaining starts today</strong>
          {[
            ["ai", "AI repair"],
            ["connected", "Connected investigations"],
            ["sandbox", "Sandbox verification"],
          ].map(([id, label]) => (
            <span key={id}>
              {label}
              <b>{membership.access?.usage?.remaining[id] ?? 0}</b>
            </span>
          ))}
        </div>
      )}
      {control.readiness && !control.readiness.ready && (
        <section className={styles.setup} data-testid="ai-repair-unavailable">
          <div>
            <TriangleAlert size={20} />
            <span>
              <strong>AI repair is waiting for its server setup.</strong>
              <p>
                You can inspect and edit the source. A model-generated repair
                will appear only after its required services are available.
              </p>
            </span>
          </div>
          <ul>
            {control.readiness.checks
              .filter((check) => !check.ready)
              .map((check) => (
                <li key={check.name}>
                  <span />
                  {check.name}
                  {check.detail && <small>{check.detail}</small>}
                </li>
              ))}
          </ul>
          <button
            className={styles.textButton}
            onClick={() => void control.refresh()}
            disabled={control.checking}
          >
            <RefreshCw
              size={15}
              className={control.checking ? styles.spin : ""}
            />
            Check availability again
          </button>
        </section>
      )}
      {control.error && (
        <p className={styles.error} role="alert">
          <TriangleAlert size={17} />
          {control.error}
        </p>
      )}
      <div className={styles.compose}>
        <div className={styles.editor}>
          <div className={styles.sectionHead}>
            <div>
              <StepTag step="01">THE IMPLEMENTATION</StepTag>
              <h2>Your source. Your failure.</h2>
            </div>
            <button
              className={styles.secondary}
              onClick={() => file.current?.click()}
              disabled={control.busy}
            >
              <Upload size={16} />
              Upload .js / .mjs
            </button>
            <input
              ref={file}
              className={styles.fileInput}
              type="file"
              accept=".js,.mjs,.txt,text/javascript"
              onChange={(event) => void upload(event)}
              aria-label="Upload JavaScript source"
            />
          </div>
          <label className={styles.field}>
            Business contract
            <select
              value={contractId}
              onChange={(event) =>
                targetChanged(event.target.value as ContractId)
              }
              disabled={control.busy}
              data-testid="ai-contract"
            >
              {STARTER_TARGETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <p className={styles.targetDescription}>{target.description}</p>
          {contractId === "custom-json" && (
            <fieldset className={styles.relations}>
              <legend>Declared input relationships</legend>
              <p>
                Select only relationships your handler should preserve. The
                final verifier uses them to create related inputs after the
                candidate is frozen.
              </p>
              {[
                [
                  "order-independent",
                  "Reordering input items preserves the result",
                ],
                [
                  "retry-idempotency",
                  "Repeating an operation preserves its effect",
                ],
                ["equal", "Reordering JSON object keys preserves the result"],
              ].map(([id, label]) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={relations.includes(id)}
                    disabled={control.busy}
                    onChange={(event) =>
                      setRelations((current) =>
                        event.target.checked
                          ? [...current, id]
                          : current.filter((value) => value !== id),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          <label className={styles.field} htmlFor="ai-source">
            Editable JavaScript handler
            <span className={styles.codeHint}>
              export async function handle(event, state, api)
            </span>
          </label>
          <textarea
            id="ai-source"
            spellCheck={false}
            className={styles.source}
            value={source}
            onChange={(event) => setSource(event.target.value)}
            disabled={control.busy}
            data-testid="ai-source"
          />
          <details className={styles.detail}>
            <summary>
              <Code2 size={16} />
              Business API and invariants
              <ChevronDown size={15} />
            </summary>
            <div className={styles.contractHelp}>
              <p>{target.scope}</p>
              <h3>Available business API</h3>
              {target.api.map((item) => (
                <code key={item}>{item}</code>
              ))}
              <h3>Independent invariants</h3>
              <ul>
                {target.invariants.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </details>
          <label className={styles.field} htmlFor="ai-description">
            What went wrong?{" "}
            <small>Optional context for the investigator</small>
          </label>
          <textarea
            id="ai-description"
            className={styles.description}
            maxLength={1600}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={control.busy}
            placeholder="Describe the observed behavior and the expected business outcome."
          />
          <details
            className={styles.detail}
            open={contractId === "custom-json"}
          >
            <summary>
              <FileCode2 size={16} />
              Diagnostic JSON examples
              <ChevronDown size={15} />
            </summary>
            <div className={styles.examplesHelp}>
              <p>
                {contractId === "custom-json"
                  ? "The repair agent sees these diagnostic examples. Final validation uses your separate held-out examples below. Checks cover only the supplied inputs and declared relationships."
                  : "Examples reproduce the incident. The server generates additional business checks independently of these examples."}
              </p>
              <textarea
                aria-label="Diagnostic JSON examples"
                spellCheck={false}
                className={styles.examples}
                value={examplesText}
                onChange={(event) => setExamplesText(event.target.value)}
                disabled={control.busy}
              />
            </div>
          </details>
          {contractId === "custom-json" && (
            <div className={styles.examplesHelp}>
              <label htmlFor="ai-validation">
                Held-out validation examples
              </label>
              <p>
                Provide 1–8 different inputs and expected outputs. These stay
                out of the repair agent’s context before certification. Changing
                only item order does not add independent coverage. Include
                boundary cases meaningful to your handler; passing is not a
                guarantee for other inputs.
              </p>
              <textarea
                id="ai-validation"
                aria-label="Held-out validation examples"
                spellCheck={false}
                className={styles.examples}
                value={validationText}
                onChange={(event) => setValidationText(event.target.value)}
                disabled={control.busy}
              />
            </div>
          )}
          {inputError && (
            <p className={styles.error} role="alert">
              {inputError}
            </p>
          )}
          <div className={styles.launch}>
            <button
              className={styles.primary}
              disabled={disabled}
              onClick={() => void submit()}
              data-testid="start-ai-repair"
            >
              {control.starting ? (
                <LoaderCircle size={18} className={styles.spin} />
              ) : (
                <Play size={17} />
              )}
              {control.starting
                ? "Starting investigation…"
                : "Investigate and write a repair"}
              <ArrowRight size={17} />
            </button>
            <small>
              {!user
                ? "Sign in to start an account-owned investigation."
                : !membership.approved
                  ? "Redeem your invitation to enable provider-backed work."
                  : !control.readiness?.ready
                    ? "Required services are not available yet."
                    : `Up to $${control.readiness.limits.perRunUsd.toFixed(2)} reserved per run; ${control.readiness.limits.modelAttempts} model attempts maximum.`}
            </small>
          </div>
        </div>
        <aside className={styles.side}>
          <div className={styles.principle}>
            <ShieldCheck size={28} />
            <h3>
              The AI proposes.
              <br />
              The records decide.
            </h3>
            <p>
              The agent writes source beyond a fixed policy menu. Its candidate
              must actually execute; independent invariants and final fixtures
              decide the outcome.
            </p>
            <span>Six business contracts + your custom JSON handler</span>
          </div>
          <section className={styles.history}>
            <div>
              <h3>
                <History size={18} />
                Your investigations
              </h3>
              <LockKeyhole size={15} />
            </div>
            {user ? (
              control.history.length ? (
                <ul>
                  {control.history.map((item) => (
                    <li key={item.id}>
                      <button
                        onClick={() => void control.select(item.id)}
                        disabled={control.loadingRun}
                        aria-pressed={control.run?.id === item.id}
                      >
                        <strong>
                          {STARTER_TARGETS.find(
                            (target) => target.id === item.contractId,
                          )?.label ?? item.contractId}
                        </strong>
                        <span>{verificationLabel(item)}</span>
                        <small>{date(item.createdAt)}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>
                  Completed and interrupted runs will be retained here for your
                  account.
                </p>
              )
            ) : (
              <p className={styles.empty}>
                Sign in to see your private investigation history.
              </p>
            )}
          </section>
        </aside>
      </div>
      {control.loadingRun && (
        <p className={styles.pending}>
          <LoaderCircle size={17} className={styles.spin} />
          Loading recorded investigation…
        </p>
      )}
      {control.run && (
        <RunEvidence
          key={`${user?.id}-${control.run.id}`}
          accountId={user?.id ?? ""}
          run={control.run}
          cancelling={control.cancelling}
          onCancel={() => void control.cancel()}
        />
      )}
      <p className={styles.scope}>
        Source runs in an isolated capability-restricted environment with
        controlled business APIs. Built-in contracts use generated business
        fixtures; custom verification covers user-supplied diagnostic and
        held-out examples and declared relationships. Passing establishes only
        the recorded conditions, not correctness for every input or production
        environment.
      </p>
    </section>
  );
}
