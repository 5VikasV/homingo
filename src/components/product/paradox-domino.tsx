"use client";

import { useState } from "react";
import { Check, ChevronDown, Network, TriangleAlert } from "lucide-react";
import type { CommerceRun, ServiceId } from "@/lib/paradox/commerce-types";
import { money } from "./paradox-execution";
import { HowTo } from "./ui";
import styles from "./paradox-workspace.module.css";

const positions: Record<ServiceId, [number, number]> = {
  payments: [28, 115],
  orders: [250, 115],
  inventory: [475, 22],
  accounting: [725, 115],
  refunds: [475, 245],
};

function ImpactCalculator({ run }: { run: CommerceRun }) {
  const [currency, setCurrency] = useState(run.impact[0]?.currency ?? "USD");
  const [incidents, setIncidents] = useState("1");
  const [days, setDays] = useState("30");
  const impact =
    run.impact.find((item) => item.currency === currency) ?? run.impact[0];
  const frequency = Number(incidents),
    horizon = Number(days);
  const exposure = (impact?.atRiskMinor ?? 0) * frequency * horizon;
  const valid =
    /^\d+$/.test(incidents) &&
    /^\d+$/.test(days) &&
    frequency >= 0 &&
    frequency <= 100000 &&
    horizon >= 1 &&
    horizon <= 365 &&
    Number.isSafeInteger(exposure);
  const components = impact
    ? ([
        ["Extra charges", impact.duplicateChargeMinor],
        ["Unbacked fulfillment", impact.unbackedFulfillmentMinor],
        ["Accounting discrepancy", impact.accountingMismatchMinor],
        ["Excess refunds", impact.overRefundMinor],
        ["Price discrepancy", impact.priceMismatchMinor],
      ] as const)
    : [];
  return (
    <section className={styles.borderSection} data-testid="paradox-impact">
      <div className={styles.sectionHeading}>
        <div>
          <h3>Business impact calculator</h3>
          <p>
            Measured record exceptions from this execution, followed by an
            explicitly hypothetical operating scenario.
          </p>
        </div>
        <span>OBSERVED RECORD EXCEPTIONS</span>
      </div>
      {impact ? (
        <>
          <div className={styles.metricStrip}>
            {components.map(([label, amount]) => (
              <div key={label}>
                <strong>{money(amount, impact.currency)}</strong>
                {label}
                <small>Observed model records</small>
              </div>
            ))}
          </div>
          <div className={styles.impactControls}>
            <label>
              Currency
              <select
                aria-label="Impact currency"
                value={impact.currency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                {run.impact.map((item) => (
                  <option key={item.currency}>{item.currency}</option>
                ))}
              </select>
            </label>
            <label>
              Assumed incidents / day
              <input
                aria-label="Assumed incidents per day"
                inputMode="numeric"
                value={incidents}
                onChange={(event) => setIncidents(event.target.value)}
              />
            </label>
            <label>
              Assumed horizon / days
              <input
                aria-label="Assumed exposure horizon"
                inputMode="numeric"
                value={days}
                onChange={(event) => setDays(event.target.value)}
              />
            </label>
          </div>
          <div className={styles.exposure}>
            <div>
              <span className={styles.eyebrow}>
                HYPOTHETICAL EXCEPTION EXPOSURE
              </span>
              <strong data-testid="paradox-exposure">
                {valid ? money(exposure, impact.currency) : "Check assumptions"}
              </strong>
            </div>
            <p>
              {valid
                ? `${money(impact.atRiskMinor, impact.currency)} per executed scenario × ${frequency} assumed incidents per day × ${horizon} days.`
                : "Use 0–100000 incidents per day and 1–365 days, within exact arithmetic limits."}{" "}
              Exception components may overlap; the model uses their largest
              amount for the exposure base. This is not realized financial loss
              or a production failure probability. Currencies remain separate.
            </p>
          </div>
        </>
      ) : (
        <p className={styles.scope}>
          This execution produced no currency-denominated financial records to
          extrapolate.
        </p>
      )}
    </section>
  );
}

export default function ParadoxDomino({ run }: { run: CommerceRun }) {
  const [service, setService] = useState<ServiceId>(
    run.services.find((item) => item.status === "violated")?.id ?? "payments",
  );
  const [eventId, setEventId] = useState<string>();
  const node =
    run.services.find((item) => item.id === service) ?? run.services[0];
  const violations = run.violations.filter((item) => item.service === node?.id);
  const events = run.events.filter((item) => item.service === node?.id);
  const event = events.find((item) => item.id === eventId) ?? events[0];
  const history = run.history.filter((item) => item.service === node?.id);
  const groupedEdges = [
    ...run.edges
      .reduce((map, edge) => {
        const key = `${edge.from}:${edge.to}`;
        map.set(key, [...(map.get(key) ?? []), edge]);
        return map;
      }, new Map<string, CommerceRun["edges"]>())
      .values(),
  ];

  return (
    <div className={styles.viewBody} data-testid="paradox-domino">
      <div className={styles.sectionHeading}>
        <div>
          <h2>Follow the dominoes.</h2>
          <p>
            Edges join recorded cause and effect events. Selecting a service
            reveals the records and transactions that actually ran in the
            commerce model.
          </p>
        </div>
        <span>FIVE SIMULATED SERVICES / LOGICAL CLOCK</span>
      </div>
      <HowTo>
        Boxes are simulated services and arrows are recorded cause-and-effect
        events. Coral boxes hold a business violation. Select a service to see
        its records, the operations it ran and any impossible history.
      </HowTo>
      <div className={styles.serviceGraph}>
        <div className={styles.svgScroll}>
          <svg
            viewBox="0 0 960 340"
            role="group"
            aria-label="Executed service dependency graph"
          >
            <defs>
              <marker
                id="paradox-edge-arrow"
                markerWidth="7"
                markerHeight="7"
                refX="5"
                refY="3.5"
                orient="auto"
              >
                <path d="M0 0L7 3.5L0 7" fill="#526b85" />
              </marker>
            </defs>
            {groupedEdges.map((edges) => {
              const edge = edges[0],
                start = positions[edge.from],
                end = positions[edge.to];
              const x1 = start[0] + (end[0] > start[0] ? 174 : 0),
                x2 = end[0] + (end[0] > start[0] ? 0 : 174),
                y1 = start[1] + 34,
                y2 = end[1] + 34;
              const middle = (x1 + x2) / 2;
              return (
                <g key={`${edge.from}-${edge.to}`}>
                  <title>
                    {edges.length} recorded transitions:{" "}
                    {edges
                      .map(
                        (item) =>
                          `${item.causeEventId} → ${item.effectEventId}`,
                      )
                      .join("; ")}
                  </title>
                  <path
                    d={`M${x1} ${y1}C${middle} ${y1},${middle} ${y2},${x2} ${y2}`}
                    className={styles.serviceEdge}
                    markerEnd="url(#paradox-edge-arrow)"
                  />
                </g>
              );
            })}
            {run.services.map((item) => {
              const [x, y] = positions[item.id];
              return (
                <g
                  key={item.id}
                  transform={`translate(${x},${y})`}
                  className={styles.serviceNode}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.label}: ${item.status}, ${item.recordIds.length} records`}
                  aria-pressed={node?.id === item.id}
                  data-violated={item.status === "violated"}
                  data-idle={item.status === "idle"}
                  data-testid={`paradox-service-${item.id}`}
                  onClick={() => {
                    setService(item.id);
                    setEventId(undefined);
                  }}
                  onKeyDown={(key) => {
                    if (key.key === "Enter" || key.key === " ") {
                      key.preventDefault();
                      setService(item.id);
                      setEventId(undefined);
                    }
                  }}
                >
                  <rect width="174" height="68" rx="3" />
                  <text x="17" y="27">
                    {item.label}
                  </text>
                  <text x="17" y="48">
                    {item.status === "idle"
                      ? "NOT EXERCISED"
                      : `${item.recordIds.length} RECORDS / ${item.violationIds.length} VIOLATIONS`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className={styles.legend}>
          <span>
            <Network size={13} /> {run.edges.length} recorded causal edges
          </span>
          <span>{run.events.length} service events</span>
          <span>Scope: executed reference services.</span>
        </div>
      </div>
      {node && (
        <>
          <div className={styles.selectionBar}>
            <h3 className={styles.subheading}>
              {node.label} / affected records
            </h3>
            <span
              className={`${styles.pill} ${node.status === "violated" ? styles.failText : node.status === "idle" ? styles.muted : styles.passText}`}
            >
              {node.status === "violated" ? (
                <TriangleAlert size={13} />
              ) : node.status === "idle" ? (
                <span aria-hidden="true">—</span>
              ) : (
                <Check size={13} />
              )}
              {node.status === "violated"
                ? `${violations.length} business violations`
                : node.status === "idle"
                  ? "Not exercised in this execution"
                  : "No recorded violations"}
            </span>
          </div>
          {violations.map((item) => (
            <div className={styles.violation} key={item.id}>
              <strong>
                <TriangleAlert size={14} />
                {item.label}
              </strong>
              <small>{item.detail}</small>
              <small>
                Records: {item.recordIds.join(", ") || "No record identifier"}
              </small>
              <small>
                Transaction witness:{" "}
                {item.transactionIds.join(" → ") || "State invariant"}
              </small>
              {item.cycle && (
                <small>Dependency cycle: {item.cycle.join(" → ")}</small>
              )}
            </div>
          ))}
          <details className={styles.details}>
            <summary>
              {node.recordIds.length} affected record identifiers{" "}
              <ChevronDown size={13} />
            </summary>
            <pre>{JSON.stringify(node.recordIds, null, 2)}</pre>
          </details>
          <div className={styles.selectionBar}>
            <label htmlFor="paradox-service-event">
              Inspect a recorded service operation
            </label>
            <select
              id="paradox-service-event"
              aria-label="Recorded service operation"
              value={event?.id ?? ""}
              onChange={(change) => setEventId(change.target.value)}
            >
              {events.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.atMs}ms · {item.operation}
                </option>
              ))}
            </select>
          </div>
          {event ? (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <tbody>
                  <tr>
                    <th>Event / causes</th>
                    <td>
                      <code>{event.id}</code>
                      <small>
                        {event.causedBy.join(" → ") || "Execution origin"}
                      </small>
                    </td>
                  </tr>
                  <tr>
                    <th>Response</th>
                    <td>
                      <code>HTTP {event.response.status}</code>
                      <small>{JSON.stringify(event.response.body)}</small>
                    </td>
                  </tr>
                  <tr>
                    <th>Record changes</th>
                    <td>
                      {event.changes.length
                        ? event.changes.map((change, i) => (
                            <details key={i} className={styles.details}>
                              <summary>
                                {change.table} / {change.key}{" "}
                                <ChevronDown size={13} />
                              </summary>
                              <pre>
                                {JSON.stringify(
                                  {
                                    before: change.before,
                                    after: change.after,
                                  },
                                  null,
                                  2,
                                )}
                              </pre>
                            </details>
                          ))
                        : "No record changes"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.scope}>
              This service executed no operations under this condition.
            </p>
          )}
          <section
            className={styles.borderSection}
            data-testid="paradox-history"
          >
            <div className={styles.sectionHeading}>
              <div>
                <h3>Impossible history detector</h3>
                <p>
                  Inspect observed read/write operations, versions and business
                  constraints. Successful HTTP responses do not override
                  contradictory records.
                </p>
              </div>
              <span>
                {history.filter((item) => item.httpStatus === 200).length} /{" "}
                {history.length} TRANSACTIONS RETURNED HTTP 200
              </span>
            </div>
            {history.length > 0 ? (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Transaction / interval</th>
                      <th>Operation / key</th>
                      <th>Read or written value</th>
                      <th>Version evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.flatMap((transaction) =>
                      transaction.operations.map((operation, index) => (
                        <tr key={`${transaction.id}-${index}`}>
                          <td>
                            <code>{transaction.id}</code>
                            <small>
                              {transaction.invokedAt}–{transaction.completedAt}
                              ms · HTTP {transaction.httpStatus}
                            </small>
                          </td>
                          <td>
                            {operation.kind}
                            <small>
                              <code>{operation.key}</code>
                            </small>
                          </td>
                          <td>
                            <code>{JSON.stringify(operation.value)}</code>
                          </td>
                          <td>
                            <code>
                              {JSON.stringify({
                                version: operation.version,
                                expected: operation.expectedVersion,
                                previous: operation.previousVersion,
                                observedWriter: operation.observedWriter,
                              })}
                            </code>
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.scope}>
                No transactions were recorded for this service.
              </p>
            )}
            <p className={styles.scope}>
              The checker verifies the declared commerce model’s invariants and
              recorded dependency witnesses. It does not claim general database
              serializability analysis.
            </p>
          </section>
        </>
      )}
      <ImpactCalculator run={run} />
    </div>
  );
}
