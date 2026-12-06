"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  GitBranch,
  LoaderCircle,
  Play,
  ShieldCheck,
  Shuffle,
  Square,
  TriangleAlert,
} from "lucide-react";
import {
  discoveryPolicyFor,
  generateDiscoverySuites,
  RUNTIME_VERSION,
  runDiscovery,
} from "@/lib/verification";
import type { ScenarioId } from "@/lib/types";
import type {
  ExecutionBranch,
  ExplorationResult,
} from "@/lib/verification/types";
import ExecutionInspector from "./execution-inspector";
import { Briefing, HowTo, StepTag } from "./ui";
import styles from "./execution-lab.module.css";

function BranchMap({
  branches,
  selectedId,
  total,
  busy,
  onSelect,
}: {
  branches: ExecutionBranch[];
  selectedId?: string;
  total: number;
  busy?: boolean;
  onSelect: (branch: ExecutionBranch) => void;
}) {
  const height = Math.max(360, Math.min(600, total * 9));
  const glowId = useId().replaceAll(":", "");
  const spacing = (height - 80) / Math.max(1, total - 1);
  const middle = height / 2;
  const points = [...new Set(branches.map((branch) => branch.branchPoint))];
  const groupY = (point: string) =>
    55 +
    ((points.indexOf(point) + 0.5) / Math.max(1, points.length)) *
      (height - 110);
  return (
    <div className={styles.branchMap} data-testid="execution-branches">
      {!branches.length ? (
        <div className={styles.emptyMap}>
          <GitBranch size={38} strokeWidth={1} />
          <h3>One checkout. Many ways to break it.</h3>
          <p>
            Run a seeded exploration to generate real execution paths. Select
            any completed branch to inspect what happened.
          </p>
          <span>Delays / retries / concurrent requests / webhook delivery</span>
        </div>
      ) : (
        <>
          <div className={styles.mapTop}>
            <span>REFERENCE CHECKOUT</span>
            <span>GENERATED CONDITIONS</span>
            <span>BUSINESS INVARIANTS</span>
          </div>
          <div className={styles.branchScroll}>
            <svg
              viewBox={`0 0 960 ${height}`}
              role="group"
              aria-label="Generated execution paths"
            >
              <defs>
                <filter id={glowId}>
                  <feGaussianBlur stdDeviation="3" />
                </filter>
              </defs>
              <path d={`M 35 ${middle} H 105`} className={styles.trunk} />
              <circle cx="35" cy={middle} r="5" className={styles.origin} />
              {points.map((point) => (
                <path
                  key={point}
                  d={`M 105 ${middle} C 180 ${middle}, 200 ${groupY(point)}, 295 ${groupY(point)}`}
                  className={styles.trunk}
                />
              ))}
              {branches.map((branch, index) => {
                const y = 40 + index * spacing;
                const failed = !branch.result.passed;
                const endX = failed ? 720 : 915;
                const path = `M 295 ${groupY(branch.branchPoint)} C 420 ${groupY(branch.branchPoint)}, 490 ${y}, ${endX} ${y}`;
                const selected = selectedId === branch.id;
                const label = branch.suite.label;
                return (
                  <g
                    key={branch.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`${label}: ${failed ? "failed" : "passed"}`}
                    onClick={() => onSelect(branch)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelect(branch);
                      }
                    }}
                    className={`${styles.branch} ${failed ? styles.branchFailed : styles.branchPassed} ${selected ? styles.branchSelected : ""}`}
                    data-testid="execution-branch"
                    data-status={failed ? "failed" : "passed"}
                  >
                    <title>
                      {label} · {branch.suite.conditions.join(" · ")}
                    </title>
                    {selected && (
                      <path
                        d={path}
                        className={styles.branchGlow}
                        filter={`url(#${glowId})`}
                      />
                    )}
                    <path d={path} className={busy ? styles.runningPath : ""} />
                    <path d={path} className={styles.branchHit} />
                    {failed ? (
                      <>
                        <circle cx={endX} cy={y} r={selected ? 5 : 3} />
                        <path
                          d={`M ${endX - 2} ${y - 2} l 4 4 m -4 0 l 4 -4`}
                          className={styles.failureCross}
                        />
                      </>
                    ) : (
                      <circle cx={endX} cy={y} r={selected ? 3 : 1.5} />
                    )}
                    {(selected || (failed && index % 9 === 0)) && (
                      <text x={endX + 11} y={y + 4}>
                        {selected
                          ? `#${index + 1} ${failed ? "violation" : "passed"}`
                          : "violation"}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className={styles.mapLegend}>
            <span>
              <i /> Invariants hold
            </span>
            <span>
              <i /> Invariant violated
            </span>
            <span>Each path is an executed workload. Select to inspect.</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Also used for server-retained explorations without creating another run. */
export function RecordedExploration({ result }: { result: ExplorationResult }) {
  const [selectedId, setSelectedId] = useState<string | undefined>(
    () =>
      result.branches.find((branch) => !branch.result.passed)?.id ??
      result.branches[0]?.id,
  );
  const selected = result.branches.find((branch) => branch.id === selectedId);
  return (
    <div className={styles.recordedExploration}>
      <BranchMap
        branches={result.branches}
        total={result.total}
        selectedId={selectedId}
        onSelect={(branch) => setSelectedId(branch.id)}
      />
      <label className={styles.branchPicker}>
        Inspect execution
        <select
          value={selectedId ?? ""}
          onChange={(event) => setSelectedId(event.target.value)}
        >
          {result.branches.map((branch, index) => (
            <option value={branch.id} key={branch.id}>
              #{index + 1} {branch.result.passed ? "PASS" : "FAIL"} ·{" "}
              {branch.suite.label}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </label>
      {selected && (
        <ExecutionInspector
          key={selected.id}
          suite={selected.suite}
          initialPolicy={
            result.policyId === "strengthened" ? "strengthened" : "candidate"
          }
          expectedPolicyId={result.policyId}
          expectedSourceHash={selected.result.sourceHash}
          runtimeVersion={result.runtimeVersion}
        />
      )}
    </div>
  );
}

export default function ExecutionLab({
  scenario,
  seed: suppliedSeed,
  active = true,
}: {
  scenario: ScenarioId;
  seed: number;
  active?: boolean;
}) {
  const [seed, setSeed] = useState(String(suppliedSeed));
  const [branchCount, setBranchCount] = useState(48);
  const [result, setResult] = useState<ExplorationResult | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const scope = `${scenario}:${suppliedSeed}`;
  const [readyScope, setReadyScope] = useState<string | null>(null);
  const restoring = readyScope !== scope;
  const [error, setError] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [view, setView] = useState<"candidate" | "strengthened">("candidate");
  const [candidate, setCandidate] = useState<ExplorationResult | null>(null);
  const [stronger, setStronger] = useState<ExplorationResult | null>(null);
  const epoch = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const current = useRef<ExplorationResult | null>(null);
  current.current = result;
  const selected = result?.branches.find((branch) => branch.id === selectedId);
  const failures =
    result?.branches.filter((branch) => !branch.result.passed).length ?? 0;
  const seedValue = Number(seed);
  const validSeed =
    /^\d+$/.test(seed) &&
    Number.isSafeInteger(seedValue) &&
    seedValue >= 0 &&
    seedValue <= 0xffffffff;

  useEffect(() => {
    abort.current?.abort();
    epoch.current += 1;
    setBusy(false);
    setError("");
    setStorageNotice("");
    setSeed(String(suppliedSeed));
    setResult(null);
    setCandidate(null);
    setStronger(null);
    setSelectedId(undefined);
    setView("candidate");
    const operation = epoch.current;
    const controller = new AbortController();
    abort.current = controller;
    async function restore() {
      try {
        const saved = JSON.parse(
          localStorage.getItem(`nightshift:exploration:v2:${scenario}`) ??
            "null",
        ) as ExplorationResult | null;
        if (!saved) return;
        if (saved.runtimeVersion !== RUNTIME_VERSION) {
          setStorageNotice(
            "An exploration from an earlier engine remains saved in this browser. Run a new exploration to use the current execution engine.",
          );
          return;
        }
        if (
          saved.scenario !== scenario ||
          !Number.isSafeInteger(saved.seed) ||
          saved.seed < 0 ||
          saved.seed > 0xffffffff ||
          ![16, 32, 48, 64].includes(saved.total) ||
          !["candidate", "strengthened"].includes(saved.policyId) ||
          !Array.isArray(saved.branches) ||
          saved.branches.length > saved.total
        )
          throw new Error(
            "The saved exploration’s configuration could not be confirmed. Start a new exploration.",
          );
        const generated = generateDiscoverySuites(scenario, saved.seed, {
          branchCount: saved.total,
        });
        if (
          saved.branches.some(
            (branch, index) =>
              branch.id !== generated[index]?.id ||
              JSON.stringify(branch.suite) !== JSON.stringify(generated[index]),
          )
        )
          throw new Error(
            "The saved execution configuration has changed. Start a new exploration to record current results.",
          );
        setBusy(true);
        const checked = await runDiscovery(
          scenario,
          saved.seed,
          discoveryPolicyFor(scenario, saved.policyId),
          { branchCount: saved.total, signal: controller.signal, maxMs: 5000 },
        );
        if (operation !== epoch.current) return;
        if (checked.sourceHash !== saved.sourceHash)
          throw new Error(
            "The saved source fingerprint differs from the current policy. Start a new exploration.",
          );
        // Persisted verdicts are never trusted: only this fresh execution is drawn.
        setResult(checked);
        current.current = checked;
        if (checked.policyId === "strengthened") {
          setStronger(checked);
          setView("strengthened");
        } else setCandidate(checked);
        setSeed(String(checked.seed));
        setBranchCount(checked.total);
        setSelectedId(
          checked.branches.find((branch) => !branch.result.passed)?.id ??
            checked.branches[0]?.id,
        );
        setStorageNotice(
          "Saved seed and configuration replayed against their matching source. The paths above show the new execution results.",
        );
      } catch (failure) {
        if (operation === epoch.current)
          setStorageNotice(
            failure instanceof Error
              ? failure.message
              : "Saved exploration could not be read. Start a new exploration.",
          );
      } finally {
        if (operation === epoch.current) {
          setBusy(false);
          setReadyScope(scope);
        }
      }
    }
    void restore();
    return () => {
      abort.current?.abort();
      epoch.current += 1;
    };
  }, [scenario, suppliedSeed]);

  async function run(policy: "candidate" | "strengthened" = "candidate") {
    if (!validSeed || busy || restoring) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const operation = ++epoch.current;
    const previous = current.current;
    setBusy(true);
    setError("");
    setStorageNotice("");
    setView(policy);
    setSelectedId(undefined);
    if (policy === "candidate") {
      setCandidate(null);
      setStronger(null);
    }
    const partial: ExplorationResult = {
      id: crypto.randomUUID(),
      scenario,
      seed: seedValue,
      policyId: policy,
      sourceHash: "",
      runtimeVersion: RUNTIME_VERSION,
      branches: [],
      completed: 0,
      total: branchCount,
      status: "cancelled",
      durationMs: 0,
    };
    current.current = partial;
    setResult(partial);
    try {
      const completed = await runDiscovery(
        scenario,
        seedValue,
        discoveryPolicyFor(scenario, policy),
        {
          branchCount,
          maxMs: 5000,
          signal: controller.signal,
          onProgress: (branch, count, total) => {
            if (operation !== epoch.current) return;
            partial.branches.push(branch);
            partial.completed = count;
            partial.total = total;
            partial.sourceHash = branch.result.sourceHash;
            const next = { ...partial, branches: [...partial.branches] };
            current.current = next;
            setResult(next);
          },
        },
      );
      if (operation !== epoch.current) return;
      current.current = completed;
      setResult(completed);
      if (policy === "candidate") setCandidate(completed);
      else setStronger(completed);
      setSelectedId(
        completed.branches.find((branch) => !branch.result.passed)?.id ??
          completed.branches[0]?.id,
      );
      try {
        localStorage.setItem(
          `nightshift:exploration:v2:${scenario}`,
          JSON.stringify(completed),
        );
      } catch {
        setStorageNotice(
          "Browser storage is full. Save the execution receipt to retain this exploration.",
        );
      }
    } catch (failure) {
      if (operation !== epoch.current) return;
      if (!controller.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "The exploration could not finish. Completed conditions remain available.",
        );
      if (!partial.branches.length && previous && policy === "strengthened") {
        current.current = previous;
        setResult(previous);
      }
    } finally {
      if (operation === epoch.current) setBusy(false);
    }
  }
  function pause() {
    abort.current?.abort();
    epoch.current += 1;
    setBusy(false);
    const saved = current.current;
    if (saved) {
      const next = { ...saved, status: "cancelled" as const };
      setResult(next);
      if (next.policyId === "candidate") setCandidate(next);
      else setStronger(next);
      setSelectedId(
        next.branches.find((branch) => !branch.result.passed)?.id ??
          next.branches[0]?.id,
      );
    }
  }
  function changeView(next: "candidate" | "strengthened") {
    setView(next);
    const saved = next === "candidate" ? candidate : stronger;
    setResult(saved);
    setSelectedId(
      saved?.branches.find((branch) => !branch.result.passed)?.id ??
        saved?.branches[0]?.id,
    );
  }
  function saveReceipt() {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              ...result,
              scope:
                "Seeded reference-system exploration; logical time; evaluated conditions only.",
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `nightshift-exploration-${result.seed}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const strongerDone = Boolean(stronger);
  const configurationChanged = Boolean(
    result && (Number(seed) !== result.seed || branchCount !== result.total),
  );
  const progress = result
    ? Math.round((result.completed / Math.max(1, result.total)) * 100)
    : 0;

  return (
    <section
      id="execution-lab"
      className={styles.lab}
      aria-labelledby="execution-lab-title"
      data-testid="execution-lab"
      hidden={!active}
    >
      <Briefing
        index="02"
        eyebrow={`Execution lab · ${scenario === "payments" ? "Payments" : "Customer pricing"}`}
        titleId="execution-lab-title"
        title="Explore the paths"
        accent="your fix didn’t expect."
        lead="Generate a fault schedule. Execute the checkout. Check what happened to the customer’s money."
        steps={[
          {
            title: "Generate",
            text: "Seeded arrivals and faults",
            Icon: Shuffle,
          },
          {
            title: "Execute",
            text: "Requests change real model state",
            Icon: Play,
          },
          {
            title: "Challenge",
            text: "Business invariants judge outcomes",
            Icon: ShieldCheck,
          },
          {
            title: "Retain",
            text: "Replay the exact failure",
            Icon: ArrowDownToLine,
          },
        ]}
      />
      <div className={styles.runCard}>
        <div className={styles.runIntro}>
          <StepTag step={1}>Configure the run</StepTag>
          <h2>Choose a seed. Generate the schedules.</h2>
          <p>
            The seed fixes every arrival, delay, lost reply and retry, so the
            same number always replays the same executions.
          </p>
          <span className={styles.engineLabel}>
            <span /> SEEDED EXECUTION ENGINE
          </span>
        </div>
        <form
          className={styles.controls}
          aria-busy={busy || restoring}
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <label>
            REPRODUCTION SEED
            <input
              aria-label="Exploration seed"
              inputMode="numeric"
              value={seed}
              onChange={(event) => setSeed(event.target.value)}
              disabled={busy || restoring}
              aria-invalid={!validSeed}
            />
            <small>Same seed, same paths</small>
          </label>
          <label>
            EXECUTION BRANCHES
            <select
              aria-label="Number of execution branches"
              value={branchCount}
              onChange={(event) => setBranchCount(Number(event.target.value))}
              disabled={busy || restoring}
            >
              <option value={16}>16 branches</option>
              <option value={32}>32 branches</option>
              <option value={48}>48 branches</option>
              <option value={64}>64 branches</option>
            </select>
            <small>Fault schedules to generate</small>
          </label>
          <div className={styles.controlActions}>
            <button
              className={styles.primaryButton}
              type="submit"
              disabled={!validSeed || busy || restoring}
              data-testid="run-exploration"
            >
              {busy ? (
                <LoaderCircle size={17} className={styles.spin} />
              ) : (
                <Play size={17} />
              )}{" "}
              {restoring
                ? "Preparing execution"
                : busy
                  ? "Executing branches"
                  : result
                    ? "Run exploration again"
                    : "Run exploration"}
            </button>
            {busy && !restoring && (
              <button
                className={styles.secondaryButton}
                type="button"
                onClick={pause}
              >
                <Square size={12} /> Pause exploration
              </button>
            )}
          </div>
          {!validSeed && (
            <span className={styles.seedError}>
              Use a whole number from 0 to 4294967295.
            </span>
          )}
        </form>
        {result && (
          <div className={styles.runSummary} aria-live="polite">
            <div className={styles.summaryStat}>
              <GitBranch size={16} />
              <strong>
                {result.completed} / {result.total}
              </strong>
              <span>executed</span>
            </div>
            <div className={`${styles.summaryStat} ${styles.passText}`}>
              <Check size={16} />
              <strong>{result.completed - failures}</strong>
              <span>correct outcomes</span>
            </div>
            <div
              className={`${styles.summaryStat} ${failures ? styles.failText : ""}`}
            >
              <TriangleAlert size={16} />
              <strong>{failures}</strong>
              <span>violated branches</span>
            </div>
            <span
              className={`${styles.runStatus} ${busy ? styles.runStatusBusy : ""}`}
            >
              <i />
              {busy
                ? "EXPLORING"
                : result.status === "complete"
                  ? "EXPLORATION COMPLETE"
                  : "PARTIAL EXPLORATION"}
            </span>
            <span className={styles.runProgress} aria-hidden="true">
              <span style={{ width: `${progress}%` }} />
            </span>
          </div>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          <TriangleAlert size={17} />
          {error}
        </p>
      )}
      <section className={styles.mapCard}>
        <div className={styles.cardHeading}>
          <div>
            <StepTag step={2}>Read the map</StepTag>
            <h2>Every line is an executed workload.</h2>
          </div>
          {result && result.branches.length > 0 && (
            <div
              className={styles.policyView}
              role="group"
              aria-label="Exploration campaign policy"
            >
              <button
                aria-pressed={view === "candidate"}
                disabled={busy || !candidate}
                onClick={() => changeView("candidate")}
              >
                Initial repair
              </button>
              <button
                aria-pressed={view === "strengthened"}
                disabled={busy || !stronger}
                onClick={() => changeView("strengthened")}
              >
                Stronger repair
              </button>
            </div>
          )}
        </div>
        <HowTo>
          Each line leaves the reference checkout, branches by its generated
          conditions and ends at the business invariants. Blue lines kept every
          invariant; coral lines end at a violation. Select a line to inspect
          it below.
        </HowTo>
        <BranchMap
          branches={result?.branches ?? []}
          total={result?.total ?? branchCount}
          selectedId={selectedId}
          busy={busy}
          onSelect={(branch) => setSelectedId(branch.id)}
        />
      </section>
      {result && result.branches.length > 0 && (
        <>
          <div className={styles.branchActions}>
            <div className={styles.nextStep}>
              <StepTag step={3}>Challenge the stronger repair</StepTag>
              <p>
                {busy
                  ? "Executing the selected policy against every generated schedule."
                  : view === "strengthened"
                    ? failures
                      ? `${failures} of ${result.completed} schedules still violate an invariant under the stronger repair.`
                      : `Every one of the ${result.completed} schedules holds under the stronger repair.`
                    : strongerDone
                      ? "The stronger repair already faced these schedules. Switch to it above to compare."
                      : failures
                        ? `${failures} of ${result.completed} schedules broke the initial repair. Run the same seeds against the stronger repair.`
                        : "No schedule broke the initial repair. Try another seed or more branches."}
                {view === "candidate" &&
                  configurationChanged &&
                  " The seed or branch count changed, so run the exploration again first."}
              </p>
            </div>
            {view === "candidate" && (
              <button
                className={styles.secondaryButton}
                disabled={
                  busy ||
                  !validSeed ||
                  Number(seed) !== result.seed ||
                  branchCount !== result.total
                }
                onClick={() => void run("strengthened")}
                data-testid="verify-exploration"
              >
                <ShieldCheck size={16} /> Challenge stronger repair
              </button>
            )}
            <button
              className={styles.textButton}
              disabled={busy}
              onClick={saveReceipt}
            >
              <ArrowDownToLine size={15} /> Save exploration
            </button>
          </div>
          <section className={styles.inspectCard}>
            <div className={styles.cardHeading}>
              <div>
                <StepTag step={4}>Inspect an execution</StepTag>
                <h2>Step through the moment it breaks.</h2>
              </div>
              <label className={styles.branchPicker}>
                Choose a branch
                <select
                  aria-label="Select execution branch"
                  value={selectedId ?? ""}
                  onChange={(event) => setSelectedId(event.target.value)}
                >
                  <option value="" disabled>
                    Select a completed branch
                  </option>
                  {result.branches.map((branch, index) => (
                    <option key={branch.id} value={branch.id}>
                      #{index + 1} {branch.result.passed ? "PASS" : "FAIL"} ·{" "}
                      {branch.suite.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </label>
            </div>
            {selected ? (
              <div className={styles.selectedBranch}>
                <div className={styles.selectedHeading}>
                  <span
                    className={`${styles.verdictIcon} ${selected.result.passed ? styles.verdictPass : styles.verdictFail}`}
                  >
                    {selected.result.passed ? (
                      <Check size={19} />
                    ) : (
                      <TriangleAlert size={19} />
                    )}
                  </span>
                  <div>
                    <span className={styles.eyebrow}>
                      {selected.branchPoint} / DEPTH {selected.depth}
                    </span>
                    <h3>{selected.suite.label}</h3>
                    <p>{selected.suite.conditions.join(" · ")}</p>
                  </div>
                  <code>#{selected.suite.seed}</code>
                </div>
                <ExecutionInspector
                  key={`${selected.id}-${view}`}
                  suite={selected.suite}
                  initialPolicy={view}
                  expectedSourceHash={selected.result.sourceHash}
                  expectedPolicyId={result.policyId}
                  runtimeVersion={result.runtimeVersion}
                />
              </div>
            ) : (
              <p className={styles.muted}>
                Select a completed branch on the map or in the list.
              </p>
            )}
          </section>
        </>
      )}
      {storageNotice && (
        <p className={styles.scopeNote} role="status">
          {storageNotice}
        </p>
      )}
    </section>
  );
}
