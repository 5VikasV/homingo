"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  LoaderCircle,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import type { ExecutionState } from "@/lib/verification/types";
import type {
  ParadoxExecution,
  ParadoxExecutionDetail,
  ParadoxPolicyId,
  ParadoxReport,
} from "@/lib/paradox/types";
import styles from "./paradox-workspace.module.css";

export const policyLabel = (id: ParadoxPolicyId) =>
  id === "original"
    ? "Original implementation"
    : id === "initial"
      ? "Initial repair"
      : "Stronger repair";
export function money(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(
      minor / 100,
    );
  } catch {
    return `${minor} minor units (${currency})`;
  }
}

export function useParadoxExecution(
  report: ParadoxReport | null,
  selected: ParadoxExecution | undefined,
  active: boolean,
  revision = 0,
) {
  const [details, setDetails] = useState<
    Partial<Record<ParadoxPolicyId, ParadoxExecutionDetail>>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  useEffect(() => {
    const operation = ++epoch.current;
    if (!active || !report || !selected) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setDetails({});
    async function execute() {
      const [{ executeParadox }, { ORACLE_VERSION }] = await Promise.all([
        import("@/lib/paradox"),
        import("@/lib/paradox/oracle"),
      ]);
      if (ORACLE_VERSION !== report!.oracleVersion)
        throw new Error(
          "The recorded observation oracle is unavailable in this revision. Start a new investigation to replay it accurately.",
        );
      const retainedSuite = JSON.stringify(selected!.suite);
      const evaluated = await Promise.all(
        report!.policies.map(async (policy) => {
          const result = await executeParadox(
            selected!.suite,
            policy,
            selected!.conditions,
          );
          const recorded = report!.executions.find(
            (item) =>
              item.policyId === policy.id &&
              JSON.stringify(item.suite) === retainedSuite,
          );
          if (
            result.runtimeVersion !== report!.runtimeVersion ||
            result.commerce.modelVersion !== report!.modelVersion ||
            (policy.id === selected!.policyId && result.id !== selected!.id) ||
            (recorded &&
              (recorded.id !== result.id ||
                recorded.sourceHash !== result.sourceHash ||
                recorded.checkoutHash !== result.checkoutHash))
          )
            throw new Error(
              "The recorded execution and current source revision do not match. The saved evidence remains intact; start a new investigation for this revision.",
            );
          return [policy.id, result] as const;
        }),
      );
      if (operation === epoch.current)
        setDetails(Object.fromEntries(evaluated));
    }
    execute()
      .catch((failure: unknown) => {
        if (operation === epoch.current)
          setError(
            failure instanceof Error
              ? failure.message
              : "This execution could not be replayed.",
          );
      })
      .finally(() => {
        if (operation === epoch.current) setLoading(false);
      });
    return () => {
      epoch.current += 1;
    };
  }, [report, selected, active, revision]);
  return { details, loading, error };
}

interface DisplayEvent {
  id: string;
  atMs: number;
  kind: string;
  label: string;
  request?: unknown;
  response?: unknown;
  state?: ExecutionState;
  changes?: { table: string; key: string; before: unknown; after: unknown }[];
  violations: { label: string; detail: string }[];
  recordIds?: string[];
}

function Snapshot({ state }: { state: ExecutionState }) {
  return (
    <>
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
          <table className={styles.table}>
            <caption>Payment ledger at this event</caption>
            <thead>
              <tr>
                <th>Charge</th>
                <th>Customer / order</th>
                <th>Amount</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.orders.length > 0 && (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <caption>Order state at this event</caption>
            <thead>
              <tr>
                <th>Customer / order</th>
                <th>State / version</th>
                <th>Fulfillments</th>
              </tr>
            </thead>
            <tbody>
              {state.orders.map((row, index) => (
                <tr key={`${row.id}-${index}`}>
                  <td>
                    {row.tenant}
                    <small>{row.orderId ?? row.id}</small>
                  </td>
                  <td>
                    {row.status}
                    <small>v{row.version}</small>
                  </td>
                  <td>{row.fulfillments}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {state.cache.length > 0 && (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <caption>Price cache at this event</caption>
            <thead>
              <tr>
                <th>Key</th>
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
      {!state.ledger.length && !state.orders.length && !state.cache.length && (
        <p className={styles.scope}>
          No payment, order or cache mutations have occurred at this point.
        </p>
      )}
      {state.catalog.length > 0 && (
        <details className={styles.details}>
          <summary>
            Authoritative catalog · {state.catalog.length} records{" "}
            <ChevronDown size={13} />
          </summary>
          <pre>{JSON.stringify(state.catalog, null, 2)}</pre>
        </details>
      )}
    </>
  );
}

export default function ParadoxExecutionViewer({
  report,
  selected,
  policyId,
  onPolicyChange,
  details,
  loading,
  error,
  onReplay,
}: {
  report: ParadoxReport;
  selected: ParadoxExecution;
  policyId: ParadoxPolicyId;
  onPolicyChange: (id: ParadoxPolicyId) => void;
  details: Partial<Record<ParadoxPolicyId, ParadoxExecutionDetail>>;
  loading: boolean;
  error: string;
  onReplay: () => void;
}) {
  const [source, setSource] = useState<"checkout" | "commerce">("checkout");
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<"state" | "request" | "response" | "checks">(
    "state",
  );
  const list = useRef<HTMLDivElement>(null);
  const result = details[policyId];
  const events: DisplayEvent[] =
    source === "checkout"
      ? (result?.checkout.trace?.events ?? []).map((event) => ({
          id: event.id,
          atMs: event.atMs,
          kind: event.kind,
          label: event.label,
          request: event.request,
          response: event.response,
          state: event.state,
          violations: event.violatedInvariantIds.map((id) => {
            const check = result!.checkout.checks.find(
              (item) => item.id === id,
            );
            return {
              label: check?.label ?? id,
              detail:
                check?.detail ?? "The recorded state violates this invariant.",
            };
          }),
        }))
      : (result?.commerce.events ?? []).map((event) => ({
          id: event.id,
          atMs: event.atMs,
          kind: event.service,
          label: event.operation,
          request: event.request,
          response: event.response,
          changes: event.changes,
          recordIds: event.recordIds,
          violations: result!.commerce.violations
            .filter((violation) => violation.eventIds.includes(event.id))
            .map(({ label, detail }) => ({ label, detail })),
        }));
  const firstViolation = events.findIndex(
    (event) => event.violations.length > 0,
  );
  const point = events[Math.min(index, Math.max(0, events.length - 1))];

  useEffect(() => {
    if (result)
      setSource(
        result.checkout.passed && !result.commerce.passed
          ? "commerce"
          : "checkout",
      );
  }, [selected.id, policyId, result]);
  useEffect(() => {
    setIndex(firstViolation >= 0 ? firstViolation : 0);
  }, [selected.id, policyId, source, result, firstViolation]);
  useEffect(() => {
    const container = list.current,
      row = container?.querySelector<HTMLElement>(
        `[data-event-index="${index}"]`,
      );
    if (!container || !row) return;
    const frame = container.getBoundingClientRect(),
      target = row.getBoundingClientRect();
    if (target.top < frame.top || target.bottom > frame.bottom)
      container.scrollTop +=
        target.top - frame.top - (frame.height - target.height) / 2;
    if (target.left < frame.left || target.right > frame.right)
      container.scrollLeft +=
        target.left - frame.left - (frame.width - target.width) / 2;
  }, [index, source, events.length]);

  const eventTabs = ["state", "request", "response", "checks"] as const;
  return (
    <section
      className={styles.paired}
      data-testid="paradox-execution"
      aria-label="PARADOX execution inspector"
    >
      <div className={styles.pairedTop}>
        <div>
          <span className={styles.eyebrow}>
            EXACT CONDITIONS / THREE REPAIR POLICIES
          </span>
          <h3>Inspect the moment the records disagree.</h3>
          <p>
            Identical inputs and service model. Each policy executes
            independently.
          </p>
        </div>
        <button
          className={styles.secondary}
          disabled={loading}
          onClick={onReplay}
          data-testid="paradox-replay"
        >
          <RotateCcw size={14} /> Replay exact condition
        </button>
      </div>
      <div
        className={styles.comparison}
        role="group"
        aria-label="PARADOX repair comparison"
      >
        {report.policies.map((policy) => {
          const detail = details[policy.id];
          return (
            <button
              key={policy.id}
              aria-pressed={policyId === policy.id}
              onClick={() => onPolicyChange(policy.id)}
              data-testid={`paradox-policy-${policy.id}`}
            >
              <strong>{policyLabel(policy.id)}</strong>
              <span data-passed={detail?.passed}>
                {loading ? (
                  <LoaderCircle size={13} className={styles.spin} />
                ) : detail?.passed ? (
                  <Check size={13} />
                ) : detail ? (
                  <TriangleAlert size={13} />
                ) : null}
                {loading
                  ? "Executing"
                  : detail
                    ? detail.passed
                      ? "Invariants hold"
                      : `${detail.violations.length} violated`
                    : "Unchecked"}
              </span>
              <small>
                {detail
                  ? `${detail.checkout.requestCount} attempts · ${detail.commerce.transactionCount} service transactions`
                  : ""}
              </small>
            </button>
          );
        })}
      </div>
      {error && (
        <p className={`${styles.notice} ${styles.error}`} role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <div className={styles.traceToolbar}>
            <div
              className={styles.policyTabs}
              role="group"
              aria-label="Timeline source"
            >
              <button
                aria-pressed={source === "checkout"}
                onClick={() => setSource("checkout")}
              >
                Checkout timeline
              </button>
              <button
                aria-pressed={source === "commerce"}
                onClick={() => setSource("commerce")}
              >
                Service timeline
              </button>
            </div>
            <span>{events.length} recorded events / logical time</span>
          </div>
          <div className={styles.traceToolbar}>
            <span>
              {source === "commerce"
                ? "Simulated payment, order, inventory, accounting and refund operations"
                : "Concurrent checkout requests, provider replies and state transitions"}
            </span>
            <div>
              <button
                aria-label="Previous PARADOX event"
                disabled={index <= 0}
                onClick={() => setIndex((value) => value - 1)}
              >
                <ArrowLeft size={15} />
              </button>
              <code>
                {events.length ? index + 1 : 0} / {events.length}
              </code>
              <button
                aria-label="Next PARADOX event"
                disabled={index >= events.length - 1}
                onClick={() => setIndex((value) => value + 1)}
              >
                <ArrowRight size={15} />
              </button>
              <button
                disabled={firstViolation < 0}
                onClick={() => setIndex(firstViolation)}
                data-testid="paradox-first-violation"
              >
                <TriangleAlert size={13} /> First violation
              </button>
            </div>
          </div>
          {events.length > 0 ? (
            <div className={styles.traceGrid}>
              <div
                className={styles.timeline}
                ref={list}
                role="group"
                aria-label="PARADOX event timeline"
                data-testid="paradox-timeline"
              >
                {events.map((event, position) => (
                  <button
                    key={event.id}
                    data-event-index={position}
                    aria-current={position === index ? "step" : undefined}
                    data-violation={event.violations.length > 0}
                    onClick={() => setIndex(position)}
                  >
                    <span>
                      {event.atMs}ms · {event.kind}
                    </span>
                    {event.label}
                    {position === firstViolation && (
                      <span>FIRST RECORDED VIOLATION</span>
                    )}
                  </button>
                ))}
              </div>
              {point && (
                <div
                  className={styles.event}
                  data-testid="paradox-event-detail"
                >
                  <span className={styles.eyebrow}>
                    EVENT {index + 1} / {point.atMs}MS
                  </span>
                  <h4>{point.label}</h4>
                  <p>
                    <code>{point.id}</code>
                  </p>
                  {point.violations.map((violation, i) => (
                    <div key={i} className={styles.violation}>
                      <strong>
                        <TriangleAlert size={14} />
                        {violation.label}
                      </strong>
                      <small>{violation.detail}</small>
                    </div>
                  ))}
                  <div
                    className={styles.eventTabs}
                    role="tablist"
                    aria-label="PARADOX event details"
                  >
                    {eventTabs.map((name, position) => (
                      <button
                        key={name}
                        id={`paradox-event-tab-${name}`}
                        role="tab"
                        aria-selected={tab === name}
                        aria-controls="paradox-event-panel"
                        tabIndex={tab === name ? 0 : -1}
                        onClick={() => setTab(name)}
                        onKeyDown={(event) => {
                          const direction =
                            event.key === "ArrowRight"
                              ? 1
                              : event.key === "ArrowLeft"
                                ? -1
                                : 0;
                          if (!direction) return;
                          event.preventDefault();
                          const next =
                            eventTabs[
                              (position + direction + eventTabs.length) %
                                eventTabs.length
                            ];
                          setTab(next);
                          document
                            .getElementById(`paradox-event-tab-${next}`)
                            ?.focus();
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <div
                    id="paradox-event-panel"
                    role="tabpanel"
                    aria-labelledby={`paradox-event-tab-${tab}`}
                  >
                    {tab === "state" && point.state && (
                      <Snapshot state={point.state} />
                    )}
                    {tab === "state" && point.changes && (
                      <>
                        <p className={styles.scope}>
                          Actual record changes made by this simulated service
                          operation.
                        </p>
                        {point.changes.length ? (
                          <div className={styles.tableScroll}>
                            <table className={styles.table}>
                              <thead>
                                <tr>
                                  <th>Record</th>
                                  <th>Before</th>
                                  <th>After</th>
                                </tr>
                              </thead>
                              <tbody>
                                {point.changes.map((change, i) => (
                                  <tr key={i}>
                                    <td>
                                      {change.table}
                                      <small>
                                        <code>{change.key}</code>
                                      </small>
                                    </td>
                                    <td>
                                      <pre className={styles.code}>
                                        {JSON.stringify(change.before, null, 2)}
                                      </pre>
                                    </td>
                                    <td>
                                      <pre className={styles.code}>
                                        {JSON.stringify(change.after, null, 2)}
                                      </pre>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p className={styles.scope}>
                            This operation made no record changes.
                          </p>
                        )}
                      </>
                    )}
                    {tab === "request" && (
                      <pre className={styles.code}>
                        {point.request
                          ? JSON.stringify(point.request, null, 2)
                          : "No request payload is attached to this event."}
                      </pre>
                    )}
                    {tab === "response" && (
                      <pre className={styles.code}>
                        {point.response
                          ? JSON.stringify(point.response, null, 2)
                          : "No response was delivered at this event."}
                      </pre>
                    )}
                    {tab === "checks" && (
                      <>
                        <p className={styles.scope}>
                          Only invariants recorded as violated at this event are
                          listed here. Completion checks also run at the end.
                        </p>
                        {point.violations.length ? (
                          point.violations.map((item, i) => (
                            <div key={i} className={styles.violation}>
                              <strong>{item.label}</strong>
                              <small>{item.detail}</small>
                            </div>
                          ))
                        ) : (
                          <p className={styles.scope}>
                            No invariant violation was recorded at this event.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className={styles.notice}>
              The recorded model revision does not provide event-level detail
              for this execution.
            </p>
          )}
          <div className={styles.recordFooter}>
            <span>
              seed {selected.suite.seed} · {result.sourceHash.slice(0, 16)}
            </span>
            <span>
              {result.runtimeVersion} / {result.commerce.modelVersion}
            </span>
          </div>
          <details className={styles.details}>
            <summary>
              Retained execution configuration <ChevronDown size={14} />
            </summary>
            <pre data-testid="paradox-configuration">
              {JSON.stringify(
                {
                  conditions: selected.conditions,
                  suite: selected.suite,
                  policy: report.policies.find(
                    (policy) => policy.id === policyId,
                  ),
                },
                null,
                2,
              )}
            </pre>
          </details>
        </>
      )}
    </section>
  );
}
