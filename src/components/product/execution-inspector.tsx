"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Fingerprint,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  createRegressionArtifact,
  discoveryPolicyFor,
  evaluateWorkload,
  minimizeFailure,
  policyFor,
  RUNTIME_VERSION,
  supportsRuntime,
} from "@/lib/verification";
import type {
  ExecutionEvent,
  PolicyId,
  ReplayResult,
  WorkloadSuite,
} from "@/lib/verification/types";
import { HowTo } from "./ui";
import styles from "./execution-lab.module.css";

const policies = [
  { id: "broken", label: "Original" },
  { id: "candidate", label: "Initial repair" },
  { id: "strengthened", label: "Stronger repair" },
] as const;
type ComparedPolicy = (typeof policies)[number]["id"];

function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function money(amount: number, currency = "USD") {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(
      amount / 100,
    );
  } catch {
    return `${amount} minor units (${currency})`;
  }
}

function StateView({ event }: { event: ExecutionEvent }) {
  const { state } = event;
  return (
    <div className={styles.stateView} data-testid="execution-state">
      <div className={styles.stateCounts}>
        <span>
          <b>{state.ledger.length}</b> charges
        </span>
        <span>
          <b>{state.orders.length}</b> orders
        </span>
        <span>
          <b>{state.cache.length}</b> cache entries
        </span>
      </div>
      {state.ledger.length > 0 && (
        <div className={styles.tableScroll}>
          <table>
            <caption>Payment ledger at this event</caption>
            <thead>
              <tr>
                <th>Charge</th>
                <th>Customer / order</th>
                <th>Amount</th>
                <th>Identity</th>
              </tr>
            </thead>
            <tbody>
              {state.ledger.map((row) => (
                <tr key={row.id}>
                  <td>
                    <code>{row.id}</code>
                  </td>
                  <td>
                    {row.tenant}
                    <small>{row.orderId}</small>
                  </td>
                  <td>{money(row.amount, row.currency)}</td>
                  <td>
                    <code>{row.key}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.orders.length > 0 && (
        <div className={styles.tableScroll}>
          <table>
            <caption>Order state at this event</caption>
            <thead>
              <tr>
                <th>Order / customer</th>
                <th>State</th>
                <th>Version</th>
                <th>Fulfillments</th>
              </tr>
            </thead>
            <tbody>
              {state.orders.map((row, index) => (
                <tr key={`${row.id}:${index}`}>
                  <td>
                    <code>{row.orderId ?? row.id}</code>
                    <small>{row.tenant}</small>
                  </td>
                  <td>{row.status}</td>
                  <td>{row.version}</td>
                  <td>{row.fulfillments}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.cache.length > 0 && (
        <div className={styles.tableScroll}>
          <table>
            <caption>Price cache at this event</caption>
            <thead>
              <tr>
                <th>Cache key</th>
                <th>Customer / product</th>
                <th>Price / version</th>
              </tr>
            </thead>
            <tbody>
              {state.cache.map((row) => (
                <tr key={row.key}>
                  <td>
                    <code>{row.key}</code>
                  </td>
                  <td>
                    {row.record.tenant}
                    <small>{row.record.productId}</small>
                  </td>
                  <td>
                    {money(row.record.amount, row.record.currency)}
                    <small>v{row.record.version}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!state.ledger.length && !state.cache.length && !state.orders.length && (
        <p className={styles.muted}>
          No payment, order, or cache mutations have occurred at this event.
        </p>
      )}
      {state.catalog.length > 0 && (
        <details className={styles.configDetails}>
          <summary>
            Authoritative catalog · {state.catalog.length} records{" "}
            <ChevronDown size={14} />
          </summary>
          <pre>{JSON.stringify(state.catalog, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

export default function ExecutionInspector({
  suite,
  mode = "discovery",
  initialPolicy = "candidate",
  expectedSourceHash,
  expectedPolicyId = "candidate",
  runtimeVersion,
}: {
  suite: WorkloadSuite;
  mode?: "discovery" | "baseline";
  initialPolicy?: ComparedPolicy;
  expectedSourceHash?: string;
  expectedPolicyId?: PolicyId;
  runtimeVersion?: string;
}) {
  const [policy, setPolicy] = useState<ComparedPolicy>(initialPolicy);
  const [results, setResults] = useState<
    Partial<Record<ComparedPolicy, ReplayResult>>
  >({});
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<"state" | "request" | "response" | "checks">(
    "state",
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const detailId = useId();
  const policyRef = useRef(policy);
  policyRef.current = policy;
  const epoch = useRef(0);
  const timelineRef = useRef<HTMLOListElement>(null);
  const result = results[policy];
  const trace = result?.trace;
  const events = trace?.events ?? [];
  const selected = events[Math.min(index, Math.max(0, events.length - 1))];
  const firstFailure = events.findIndex(
    (item) => item.id === trace?.firstViolationEventId,
  );
  const signature = JSON.stringify(suite);

  useEffect(() => {
    const list = timelineRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !row) return;
    const container = list.getBoundingClientRect();
    const selectedRow = row.getBoundingClientRect();
    if (selectedRow.top < container.top + 12)
      list.scrollTop += selectedRow.top - container.top - 12;
    else if (selectedRow.bottom > container.bottom - 12)
      list.scrollTop += selectedRow.bottom - container.bottom + 12;
  }, [index, trace]);

  useEffect(() => {
    const operation = ++epoch.current;
    setLoading(true);
    setResults({});
    setError("");
    setExportMessage("");
    setExporting(false);
    setIndex(0);
    async function evaluate() {
      if (runtimeVersion && !supportsRuntime(runtimeVersion))
        throw new Error(
          "This record belongs to an archived execution engine. Its saved evidence is preserved. Start a new investigation to inspect the current engine.",
        );
      const spec = (id: PolicyId) =>
        mode === "discovery"
          ? discoveryPolicyFor(suite.scenario, id)
          : policyFor(suite.scenario, id);
      if (expectedSourceHash) {
        const confirmed = await evaluateWorkload(
          suite,
          spec(expectedPolicyId),
          runtimeVersion,
        );
        if (confirmed.sourceHash !== expectedSourceHash)
          throw new Error(
            "The recorded source differs from the current policy. Its original result remains saved; a new investigation is required for an accurate replay.",
          );
      }
      const evaluated = await Promise.all(
        policies.map(
          async ({ id }) =>
            [
              id,
              await evaluateWorkload(suite, spec(id), runtimeVersion),
            ] as const,
        ),
      );
      if (operation !== epoch.current) return;
      setResults(Object.fromEntries(evaluated));
      const active = evaluated.find(([id]) => id === policyRef.current)?.[1];
      const point =
        active?.trace?.events.findIndex(
          (item) => item.id === active.trace?.firstViolationEventId,
        ) ?? -1;
      setIndex(point >= 0 ? point : 0);
    }
    evaluate()
      .catch((failure: unknown) => {
        if (operation === epoch.current)
          setError(
            failure instanceof Error
              ? failure.message
              : "The execution could not be inspected. Replay this condition to try again.",
          );
      })
      .finally(() => {
        if (operation === epoch.current) setLoading(false);
      });
    return () => {
      epoch.current += 1;
    };
    // Policy selection changes the viewed trace, not the workload being executed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    signature,
    mode,
    expectedSourceHash,
    expectedPolicyId,
    runtimeVersion,
    revision,
  ]);

  function choosePolicy(next: ComparedPolicy) {
    setPolicy(next);
    const nextTrace = results[next]?.trace;
    const point =
      nextTrace?.events.findIndex(
        (item) => item.id === nextTrace.firstViolationEventId,
      ) ?? -1;
    setIndex(point >= 0 ? point : 0);
    setExportMessage("");
  }
  async function saveRegression() {
    if (loading || !result || result.passed) return;
    const operation = epoch.current;
    setExporting(true);
    setExportMessage("");
    try {
      const spec = (id: PolicyId) =>
        mode === "discovery"
          ? discoveryPolicyFor(suite.scenario, id)
          : policyFor(suite.scenario, id);
      const witness = await minimizeFailure(
        suite,
        spec(policy),
        spec("strengthened"),
        { maxEvaluations: 64, runtimeVersion },
      );
      if (!witness.after.passed || witness.before.passed)
        throw new Error(
          "This condition has no verified passing repair. Its execution evidence can still be saved.",
        );
      const artifact = await createRegressionArtifact(witness);
      if (operation !== epoch.current) return;
      download(artifact.filename, artifact.content, artifact.mime);
      setExportMessage(
        `${witness.originalCount} requests reduced to ${witness.reducedCount}. Run the saved test with node --test.`,
      );
    } catch (failure) {
      if (operation === epoch.current)
        setExportMessage(
          failure instanceof Error
            ? failure.message
            : "The regression test could not be saved.",
        );
    } finally {
      if (operation === epoch.current) setExporting(false);
    }
  }

  return (
    <section
      className={styles.inspector}
      aria-label="Execution inspector"
      data-testid="execution-inspector"
    >
      <div className={styles.inspectorHeading}>
        <div>
          <span className={styles.eyebrow}>
            SAME REQUESTS. THREE IMPLEMENTATIONS.
          </span>
          <h3>Find the moment correctness breaks.</h3>
        </div>
        <button
          className={styles.secondaryButton}
          data-testid="replay-execution"
          disabled={loading || exporting || Boolean(error)}
          onClick={() => setRevision((value) => value + 1)}
        >
          {loading ? (
            <LoaderCircle size={15} className={styles.spin} />
          ) : (
            <RotateCcw size={15} />
          )}{" "}
          Replay exact condition
        </button>
      </div>
      <div
        className={styles.comparison}
        role="group"
        aria-label="Execution policy comparison"
      >
        {policies.map(({ id, label }) => {
          const outcome = results[id];
          return (
            <button
              key={id}
              aria-pressed={policy === id}
              onClick={() => choosePolicy(id)}
              data-testid={`compare-${id}`}
            >
              <span>{label}</span>
              <strong
                className={
                  outcome
                    ? outcome.passed
                      ? styles.passText
                      : styles.failText
                    : ""
                }
              >
                {outcome ? (
                  outcome.passed ? (
                    <>
                      <Check size={15} /> Invariants hold
                    </>
                  ) : (
                    <>
                      <TriangleAlert size={15} />{" "}
                      {outcome.checks.filter((check) => !check.passed).length}{" "}
                      violated
                    </>
                  )
                ) : loading ? (
                  "Executing…"
                ) : (
                  "Unavailable"
                )}
              </strong>
              <small>
                {outcome
                  ? `${outcome.requestCount} requests · ${outcome.trace?.events.length ?? 0} events`
                  : "Same seed and fault schedule"}
              </small>
            </button>
          );
        })}
      </div>
      {!loading && !error && events.length > 0 && (
        <div className={styles.inspectorGuide}>
          <HowTo label="How to use this">
            Choose an implementation above, then step through its events. A
            warning marks each event whose recorded state breaks a business
            invariant; First violation jumps to the earliest one.
          </HowTo>
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          <TriangleAlert size={17} />
          {error}
        </p>
      )}
      {loading && (
        <p className={styles.loading} role="status">
          <LoaderCircle size={17} className={styles.spin} /> Executing the
          recorded requests against all three policies…
        </p>
      )}
      {!loading && !error && !events.length && (
        <p className={styles.muted}>
          This execution has no structured event trace. Its business checks and
          saved request configuration remain available below.
        </p>
      )}
      {trace && !trace.complete && (
        <p className={styles.error} role="status">
          <TriangleAlert size={16} />
          The event budget was reached. This trace is incomplete; the unchecked
          execution is not verified.
        </p>
      )}
      {!loading && !error && events.length > 0 && (
        <>
          <div className={styles.timelineToolbar}>
            <span>
              <b>{events.length}</b> recorded model events{" "}
              <span className={styles.logicalTime}>/ logical time</span>
            </span>
            <div>
              <button
                aria-label="Previous execution event"
                disabled={index <= 0}
                onClick={() => setIndex((value) => Math.max(0, value - 1))}
              >
                <ArrowLeft size={16} />
              </button>
              <code>
                {String(index + 1).padStart(2, "0")} / {events.length}
              </code>
              <button
                aria-label="Next execution event"
                disabled={index >= events.length - 1}
                onClick={() =>
                  setIndex((value) => Math.min(events.length - 1, value + 1))
                }
              >
                <ArrowRight size={16} />
              </button>
              <button
                className={styles.jumpFailure}
                disabled={firstFailure < 0}
                onClick={() => setIndex(firstFailure)}
              >
                <TriangleAlert size={14} /> First violation
              </button>
            </div>
          </div>
          <div className={styles.traceLayout}>
            <ol
              ref={timelineRef}
              className={styles.eventList}
              aria-label="Execution timeline"
              data-testid="execution-timeline"
            >
              {events.map((event, position) => (
                <li key={event.id}>
                  <button
                    aria-current={index === position ? "step" : undefined}
                    data-violation={event.violatedInvariantIds.length > 0}
                    data-first-violation={
                      event.id === trace?.firstViolationEventId
                    }
                    onClick={() => setIndex(position)}
                  >
                    <span className={styles.eventPoint}>
                      {event.violatedInvariantIds.length ? (
                        <TriangleAlert size={12} />
                      ) : (
                        <span />
                      )}
                    </span>
                    <span>
                      <small>
                        {event.atMs}ms · {event.kind.replaceAll("_", " ")}
                      </small>
                      <strong>{event.label}</strong>
                      {event.id === trace?.firstViolationEventId && (
                        <em>First incorrect state</em>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            {selected && (
              <div
                className={styles.eventDetail}
                data-testid="execution-event-detail"
              >
                <div className={styles.eventTitle}>
                  <span className={styles.eyebrow}>
                    EVENT {index + 1} / {selected.atMs}MS
                  </span>
                  <h4>{selected.label}</h4>
                  <p>
                    {selected.requestId
                      ? `Request ${selected.requestId}`
                      : "System event"}
                    {selected.attempt !== undefined
                      ? ` · attempt ${selected.attempt + 1}`
                      : ""}
                  </p>
                </div>
                {selected.violatedInvariantIds.length > 0 && (
                  <div className={styles.violationNotice}>
                    <TriangleAlert size={17} />
                    <div>
                      {selected.violatedInvariantIds.map((id) => (
                        <p key={id}>
                          <strong>
                            {result?.checks.find((check) => check.id === id)
                              ?.label ?? id}
                          </strong>
                          <span>
                            The state recorded at this event violates this
                            invariant.
                          </span>
                        </p>
                      ))}
                    </div>
                  </div>
                )}
                <div
                  className={styles.detailTabs}
                  role="tablist"
                  aria-label="Execution event details"
                >
                  {(["state", "request", "response", "checks"] as const).map(
                    (name, position, names) => (
                      <button
                        key={name}
                        role="tab"
                        aria-selected={tab === name}
                        tabIndex={tab === name ? 0 : -1}
                        aria-controls={`${detailId}-detail-${name}`}
                        id={`${detailId}-tab-${name}`}
                        onClick={() => setTab(name)}
                        onKeyDown={(event) => {
                          if (
                            ![
                              "ArrowLeft",
                              "ArrowRight",
                              "Home",
                              "End",
                            ].includes(event.key)
                          )
                            return;
                          event.preventDefault();
                          const next =
                            event.key === "Home"
                              ? names[0]
                              : event.key === "End"
                                ? names[names.length - 1]
                                : names[
                                    (position +
                                      (event.key === "ArrowRight"
                                        ? 1
                                        : names.length - 1)) %
                                      names.length
                                  ];
                          setTab(next);
                          document
                            .getElementById(`${detailId}-tab-${next}`)
                            ?.focus();
                        }}
                      >
                        {name}
                      </button>
                    ),
                  )}
                </div>
                <div
                  role="tabpanel"
                  id={`${detailId}-detail-${tab}`}
                  aria-labelledby={`${detailId}-tab-${tab}`}
                  className={styles.detailContent}
                >
                  {tab === "state" && <StateView event={selected} />}
                  {tab === "request" &&
                    (selected.request ? (
                      <pre>{JSON.stringify(selected.request, null, 2)}</pre>
                    ) : (
                      <p className={styles.muted}>
                        This system event does not issue a request.
                      </p>
                    ))}
                  {tab === "response" &&
                    (selected.response ? (
                      <>
                        <span className={styles.responseStatus}>
                          HTTP {selected.response.status}
                        </span>
                        <pre>
                          {JSON.stringify(selected.response.body, null, 2)}
                        </pre>
                      </>
                    ) : (
                      <p className={styles.muted}>
                        No response was delivered at this event. Requests,
                        acknowledgements and retries are separate events.
                      </p>
                    ))}
                  {tab === "checks" && (
                    <ul className={styles.checkList}>
                      {result?.checks.map((check) => (
                        <li
                          key={check.id}
                          className={
                            selected.violatedInvariantIds.includes(check.id)
                              ? styles.failText
                              : ""
                          }
                        >
                          {selected.violatedInvariantIds.includes(check.id) ? (
                            <TriangleAlert size={16} />
                          ) : (
                            <ShieldCheck size={16} />
                          )}
                          <div>
                            <strong>{check.label}</strong>
                            <p>
                              {selected.violatedInvariantIds.includes(check.id)
                                ? "Violated at this event."
                                : "No violation recorded at this event."}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <div className={styles.inspectorFooter}>
        <span>
          <Fingerprint size={14} />
          <code>
            seed {suite.seed} ·{" "}
            {result?.sourceHash.slice(0, 12) ?? "source pending"}
          </code>
        </span>
        <div>
          <button
            className={styles.textButton}
            disabled={!result || loading}
            onClick={() =>
              download(
                `nightshift-${suite.id}-execution.json`,
                JSON.stringify(
                  {
                    suite,
                    results,
                    runtimeVersion: runtimeVersion ?? RUNTIME_VERSION,
                    scope: "Reference system model execution; logical timings.",
                  },
                  null,
                  2,
                ),
                "application/json",
              )
            }
          >
            <ArrowDownToLine size={14} /> Save execution
          </button>
          <button
            className={styles.secondaryButton}
            data-testid="execution-save-regression"
            disabled={
              !result || result.passed || loading || exporting || Boolean(error)
            }
            onClick={() => void saveRegression()}
          >
            {exporting ? (
              <LoaderCircle size={15} className={styles.spin} />
            ) : (
              <ArrowDownToLine size={15} />
            )}{" "}
            Save regression test
          </button>
        </div>
      </div>
      {exportMessage && (
        <p className={styles.exportMessage} role="status">
          {exportMessage}
        </p>
      )}
      <details className={styles.configDetails}>
        <summary>
          Reproducible workload · requests, initial state & fault schedule{" "}
          <ChevronDown size={14} />
        </summary>
        <pre data-testid="execution-configuration">
          {JSON.stringify(suite, null, 2)}
        </pre>
      </details>
      <p className={styles.scopeNote}>
        A trace of the reference checkout’s actual model operations. Timings are
        logical; these checks cover the recorded conditions.
      </p>
    </section>
  );
}
