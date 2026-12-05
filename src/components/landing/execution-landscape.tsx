"use client";
import { useEffect, useState } from "react";
import type { ReplayResult } from "@/lib/verification/types";
import styles from "./nightshift-home.module.css";

// Geometry is illustrative; verdicts and annotations come from executed checks.
const lanes = [36, 108, 178, 250, 340, 410, 485, 558];
export default function ExecutionLandscape() {
  const [results, setResults] = useState<ReplayResult[]>([]);
  useEffect(() => {
    let active = true;
    import("@/lib/verification")
      .then(async (engine) => {
        const runs = await Promise.all(
          lanes.map((_, i) => {
            const scenario = i < 4 ? "payments" : "cache";
            const suites = engine.generateStressSuites(scenario, 1842);
            const index = (
              scenario === "payments" ? [0, 8, 24, 25] : [8, 16, 0, 1]
            )[i % 4];
            return engine.evaluateWorkload(
              suites[index],
              engine.policyFor(scenario, "candidate"),
            );
          }),
        );
        if (active) setResults(runs);
      })
      .catch(() => {
        /* A missing execution produces no verdict markers. */
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div
      className={styles.landscape}
      data-testid="hero-execution-paths"
      data-ready={results.length === lanes.length}
    >
      <svg viewBox="0 0 1000 600" fill="none" aria-hidden="true">
        <path d="M-50 290H100" className={styles.originPath} />
        {lanes.map((y, i) => {
          const result = results[i],
            failed = result && !result.passed;
          const end = failed ? (i % 2 ? 810 : 710) : 1030;
          const d = `M100 290C${210 + i * 8} 290 ${230 + i * 12} ${y} ${420 + i * 12} ${y}H${end}`;
          return (
            <g
              key={i}
              className={failed ? styles.failedPath : styles.successPath}
            >
              <path d={d} className={styles.pathBase} />
              <path
                d={d}
                pathLength="1000"
                className={styles.pathPulse}
                style={{ animationDelay: `${i * -0.93}s` }}
              />
              {failed && (
                <>
                  <circle
                    cx={end}
                    cy={y}
                    r="11"
                    className={styles.failureHalo}
                  />
                  <circle cx={end} cy={y} r="4" className={styles.failureDot} />
                  <path
                    d={`M${end - 2} ${y - 2}l4 4m0-4l-4 4`}
                    stroke="#0b0e11"
                    strokeWidth="1.3"
                  />
                </>
              )}
            </g>
          );
        })}
        <circle cx="100" cy="290" r="3" fill="#a7c69d" />
      </svg>
      {results.map(
        (result, i) =>
          !result.passed && (
            <div
              key={i}
              className={styles.pathAnnotation}
              style={{
                left: `${(i % 2 ? 810 : 710) / 10}%`,
                top: `${lanes[i] / 6}%`,
              }}
            >
              <span>INVARIANT VIOLATED</span>
              <strong>
                {result.duplicateCharges > 0
                  ? "Duplicate payment detected"
                  : result.incorrectPrices > 0
                    ? "Price mismatch"
                    : result.checks.find((check) => !check.passed)?.label}
              </strong>
            </div>
          ),
      )}
      <div className={styles.landscapeKey}>
        <span /> CHECKOUT EXECUTIONS <b>SEED 1842</b>
      </div>
    </div>
  );
}
