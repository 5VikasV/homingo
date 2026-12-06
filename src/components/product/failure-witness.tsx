"use client";

import {
  Check,
  CornerDownRight,
  Fingerprint,
  GitBranch,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import type { FailureWitness, ReplayRequest } from "@/lib/verification/types";
import { StepTag } from "./ui";
import styles from "./workspace.module.css";

function identity(request: ReplayRequest, fields: string[]) {
  const row = request as unknown as Record<string, unknown>;
  return fields.map((field) => String(row[field] ?? "")).join(":");
}
export default function FailureWitnessView({
  witness,
  verified,
  onInspect,
  onStrengthen,
  busy = false,
}: {
  witness: FailureWitness;
  verified: boolean;
  onInspect: () => void;
  onStrengthen?: () => void;
  busy?: boolean;
}) {
  const rows = witness.suite.requests;
  const beforeCheck = witness.before.checks.find(
    (check) => check.id === witness.invariantId,
  );
  return (
    <section className={styles.witnessPanel} data-testid="failure-witness">
      <div className={styles.witnessIntro}>
        <StepTag step={3} tone={verified ? "accent" : "danger"}>
          The failure inside the fix
        </StepTag>
        <h2>
          Reduced to <em>{witness.reducedCount} requests.</em>
          <br />
          Now the bug is clear.
        </h2>
        <p>
          {witness.scenario === "payments"
            ? "Different orders can look identical to a repair that joins their identities the wrong way."
            : "Different customer prices can still share the same cache address, even after the first repair."}
        </p>
        <div className={styles.reductionBadge}>
          <ScanLine size={17} />
          <span>{witness.originalCount} requests examined</span>
          <span className={styles.reductionSlash}>/</span>
          <strong>{witness.reducedCount} retained</strong>
        </div>
        <p className={styles.witnessFinding}>
          {beforeCheck?.detail ?? witness.invariantLabel}
        </p>
        <button className={styles.textButton} onClick={onInspect}>
          Inspect the source change
          <CornerDownRight size={16} />
        </button>
        {!verified && onStrengthen && (
          <button
            className={`ns-btn ns-btn-primary ${styles.witnessAction}`}
            onClick={onStrengthen}
            disabled={busy}
          >
            <ShieldCheck size={17} />
            Verify the stronger repair
          </button>
        )}
      </div>
      <div className={styles.witnessDiagram}>
        <div className={styles.requestPair}>
          {rows.slice(0, 2).map((request, index) => (
            <div className={styles.requestCard} key={request.id}>
              <span className={styles.requestLabel}>
                <span>{index === 0 ? "FIRST REQUEST" : "SECOND REQUEST"}</span>
                <span className={styles.requestMarker}>
                  {String.fromCharCode(65 + index)}
                </span>
              </span>
              <dl>
                <div>
                  <dt>Customer</dt>
                  <dd>{request.tenant}</dd>
                </div>
                <div>
                  <dt>
                    {witness.scenario === "payments" ? "Order" : "Product"}
                  </dt>
                  <dd>{request.orderId ?? request.productId}</dd>
                </div>
                <div>
                  <dt>Currency</dt>
                  <dd>{request.currency}</dd>
                </div>
                <div>
                  <dt>Expected amount</dt>
                  <dd>
                    {new Intl.NumberFormat("en-IN", {
                      style: "currency",
                      currency: request.currency,
                    }).format(
                      (witness.before.transactions.find(
                        (row) =>
                          row.tenant === request.tenant &&
                          row.id === (request.orderId ?? request.id),
                      )?.expectedAmount ??
                        request.amount ??
                        0) / 100,
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
        <div className={styles.identityJoin}>
          <span />
          <span>
            <Fingerprint size={16} />
            Same address, different operations
          </span>
          <span />
        </div>
        <code className={styles.collisionKey}>
          {rows[0]
            ? identity(rows[0], witness.policy.identityFields)
            : "No retained requests"}
        </code>
        <div
          className={`${styles.witnessVerdict} ${verified ? styles.witnessVerified : ""}`}
        >
          <span className={styles.witnessVerdictIcon}>
            {verified ? <ShieldCheck size={22} /> : <GitBranch size={22} />}
          </span>
          <div>
            <strong>
              {verified
                ? "The stronger repair keeps them separate."
                : "One identity was mistaken for another."}
            </strong>
            <p>
              {verified
                ? "The retained failure now passes, with the original fault still enabled."
                : "The candidate passed ordinary checks. This request sequence explains why it was not enough."}
            </p>
          </div>
          {verified && <Check size={20} />}
        </div>
      </div>
    </section>
  );
}
