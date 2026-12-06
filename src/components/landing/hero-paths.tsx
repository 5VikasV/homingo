"use client";
import { useEffect, useState, type CSSProperties } from "react";
import type { ReplayResult, WorkloadSuite } from "@/lib/verification/types";
import styles from "./hero.module.css";

// Geometry is illustrative; every path's verdict and every label come from
// workloads executed in the visitor's browser by the reference engine.
const SEED = 1842;
const TOP = 30;
const TRUNK = 104;
const EDGE = 2600;
const ENTRY = `M-640 ${TOP}H196C246 ${TOP} 250 ${TRUNK} 302 ${TRUNK}`;
const BRANCHES = [
  { scenario: "cache", index: 24, x: 760, y: 846 },
  { scenario: "payments", index: 1, x: 796, y: 778 },
  { scenario: "cache", index: 0, x: 832, y: 708, end: 1148 },
  { scenario: "payments", index: 16, x: 868, y: 636 },
  { scenario: "payments", index: 24, x: 904, y: 560, end: 1232, lead: true },
  { scenario: "cache", index: 16, x: 940, y: 492 },
  { scenario: "payments", index: 8, x: 976, y: 420 },
  { scenario: "cache", index: 8, x: 1012, y: 348 },
  { scenario: "payments", index: 0, x: 1048, y: 276 },
  { scenario: "cache", index: 9, x: 1084, y: 206 },
] as const;
// Secondary splits from executed branches, drawn as neutral context.
const SPLITS = [
  { from: 1, at: 1128, drop: 30 },
  { from: 5, at: 1176, drop: 30 },
  { from: 8, at: 1236, drop: 26 },
];

interface Lane {
  suite: WorkloadSuite;
  result: ReplayResult;
}
function drop(x: number, y: number) {
  const width = (y - TRUNK) * 0.4,
    endX = x + width;
  return {
    endX,
    d: `${ENTRY}H${x}C${x + width * 0.55} ${TRUNK} ${endX - width * 0.55} ${y} ${endX} ${y}`,
  };
}
function violation(result: ReplayResult) {
  return result.duplicateCharges > 0
    ? "Duplicate payment detected"
    : result.incorrectPrices > 0
      ? "Price mismatch"
      : (result.checks.find((check) => !check.passed)?.label ??
        "Invariant violated");
}

export default function HeroPaths() {
  const [lanes, setLanes] = useState<Lane[] | null>(null);
  useEffect(() => {
    let active = true;
    import("@/lib/verification")
      .then(async (engine) => {
        const executed = await Promise.all(
          BRANCHES.map(async ({ scenario, index }) => {
            const suite = engine.generateStressSuites(scenario, SEED)[index];
            const result = await engine.evaluateWorkload(
              suite,
              engine.policyFor(scenario, "candidate"),
            );
            return { suite, result };
          }),
        );
        if (active) setLanes(executed);
      })
      .catch(() => {
        // Without an execution, paths stay neutral and carry no verdicts.
      });
    return () => {
      active = false;
    };
  }, []);

  const failures = BRANCHES.flatMap((branch, position) =>
    lanes && !lanes[position].result.passed ? [position] : [],
  );
  const lead =
    failures.find((position) => "lead" in BRANCHES[position]) ??
    failures.find((position) => "end" in BRANCHES[position]);
  const second = failures.find(
    (position) => position !== lead && "end" in BRANCHES[position],
  );

  return (
    <div
      className={styles.lines}
      aria-hidden="true"
      data-testid="hero-execution-paths"
      data-ready={Boolean(lanes)}
    >
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMinYMin meet">
        <defs>
          <linearGradient
            id="hero-fade"
            gradientUnits="userSpaceOnUse"
            x1="-640"
            x2="320"
          >
            <stop offset="0.55" stopColor="#42a5ff" stopOpacity="0" />
            <stop offset="1" stopColor="#42a5ff" stopOpacity="1" />
          </linearGradient>
          <linearGradient
            id="hero-route"
            gradientUnits="userSpaceOnUse"
            x1="-640"
            x2="1300"
          >
            <stop offset="0.3" stopColor="#42a5ff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#42a5ff" />
            <stop offset="0.79" stopColor="#42a5ff" />
            <stop offset="0.86" stopColor="#bd493d" />
            <stop offset="1" stopColor="#bd493d" />
          </linearGradient>
        </defs>
        <g className={styles.topLines}>
          <path
            d={`M-640 ${TOP}H${EDGE}`}
            pathLength="1"
            style={{ "--i": 0 } as CSSProperties}
          />
          <path
            d={`M-640 ${TOP}H398C428 ${TOP} 430 66 460 66H${EDGE}`}
            pathLength="1"
            style={{ "--i": 1 } as CSSProperties}
          />
          <path
            d={`${ENTRY}H${EDGE}`}
            pathLength="1"
            style={{ "--i": 2 } as CSSProperties}
          />
        </g>
        {BRANCHES.map((branch, position) => {
          const lane = lanes?.[position];
          const fails = lane ? !lane.result.passed : false;
          const { d } = drop(branch.x, branch.y);
          const finish = fails && "end" in branch ? branch.end : EDGE;
          const path = `${d}H${finish}`;
          return (
            <g
              key={position}
              className={
                lane
                  ? fails
                    ? styles.pathFail
                    : styles.pathPass
                  : styles.pathPending
              }
              style={{ "--i": position + 3 } as CSSProperties}
            >
              <path d={path} pathLength="1" className={styles.path} />
              {lane && !fails && (
                <path d={path} pathLength="1000" className={styles.signal} />
              )}
              {fails && finish !== EDGE && (
                <g
                  className={styles.cross}
                  transform={`translate(${finish} ${branch.y})`}
                >
                  <circle r="14" className={styles.crossHalo} />
                  <circle r="7" />
                  <path d="M-2.8-2.8l5.6 5.6m0-5.6l-5.6 5.6" />
                </g>
              )}
            </g>
          );
        })}
        {SPLITS.map(({ from, at, drop: depth }, position) => {
          const branch = BRANCHES[from];
          const { d } = drop(branch.x, branch.y);
          return (
            <path
              key={position}
              d={`${d}H${at}C${at + 18} ${branch.y} ${at + 18} ${branch.y + depth} ${at + 36} ${branch.y + depth}H${EDGE}`}
              pathLength="1"
              className={styles.split}
              style={{ "--i": from + 4 } as CSSProperties}
            />
          );
        })}
        {lead !== undefined && (
          <g className={styles.route}>
            <path
              d={`${drop(BRANCHES[lead].x, BRANCHES[lead].y).d}H${"end" in BRANCHES[lead] ? BRANCHES[lead].end : EDGE}`}
              pathLength="1"
              className={styles.routeGlow}
            />
            <path
              d={`${drop(BRANCHES[lead].x, BRANCHES[lead].y).d}H${"end" in BRANCHES[lead] ? BRANCHES[lead].end : EDGE}`}
              pathLength="1"
              className={styles.routeLine}
            />
            <path
              d={`${drop(BRANCHES[lead].x, BRANCHES[lead].y).d}H${"end" in BRANCHES[lead] ? BRANCHES[lead].end : EDGE}`}
              pathLength="1000"
              className={styles.routeSignal}
            />
          </g>
        )}
        {lanes && lead !== undefined && "end" in BRANCHES[lead] && (
          <foreignObject
            x={BRANCHES[lead].end - 560}
            y={BRANCHES[lead].y + 22}
            width="600"
            height="140"
            className={styles.labelBox}
          >
            <div className={styles.label}>
              <span className={styles.labelLead}>
                <b>✕</b>
                <span>
                  <small>INVARIANT VIOLATED</small>
                  <strong>{violation(lanes[lead].result)}</strong>
                  <em>
                    {lanes[lead].suite.family} · {lanes[lead].suite.label}
                  </em>
                </span>
              </span>
            </div>
          </foreignObject>
        )}
        {lanes && second !== undefined && "end" in BRANCHES[second] && (
          <foreignObject
            x={BRANCHES[second].end - 560}
            y={BRANCHES[second].y + 20}
            width="600"
            height="80"
            className={styles.labelBox}
          >
            <div className={`${styles.label} ${styles.labelQuiet}`}>
              <span>{violation(lanes[second].result)}</span>
            </div>
          </foreignObject>
        )}
        <foreignObject
          x="960"
          y="36"
          width="440"
          height="40"
          className={styles.keyBox}
        >
          <div className={styles.key}>
            <i />
            {lanes
              ? `${lanes.length} PATHS EXECUTED IN YOUR BROWSER · SEED ${SEED}`
              : `EXECUTING · SEED ${SEED}`}
          </div>
        </foreignObject>
      </svg>
    </div>
  );
}
