"use client";

import { useMemo } from "react";
import {
  Check,
  CheckCheck,
  ChevronDown,
  Circle,
  Fingerprint,
  LoaderCircle,
  ScanLine,
  ShieldCheck,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { generateStressSuites } from "@/lib/verification";
import type { CampaignResult, StressCell } from "@/lib/verification/types";
import type { ScenarioId } from "@/lib/types";
import styles from "./workspace.module.css";

export default function StressMap({
  scenario,
  seed,
  campaign,
  selected,
  onSelect,
  busy,
}: {
  scenario: ScenarioId;
  seed: number;
  campaign?: CampaignResult;
  selected?: StressCell | null;
  onSelect: (cell: StressCell) => void;
  busy: boolean;
}) {
  const suites = useMemo(
    () => generateStressSuites(scenario, seed),
    [scenario, seed],
  );
  const reducedMotion = useReducedMotion();
  const passed =
    campaign?.cells.filter((cell) => cell.result.passed).length ?? 0;
  const failed =
    campaign?.cells.filter((cell) => !cell.result.passed).length ?? 0;
  const completed = campaign?.completed ?? 0;
  return (
    <div className={styles.stressContent} data-testid="stress-map">
      <div className={styles.mapArea}>
        <div className={styles.gridScroll}>
          <div className={styles.mapGrid}>
            <div className={styles.gridCorner}>CONDITIONS</div>
            {Array.from({ length: 8 }, (_, index) => (
              <div className={styles.columnLabel} key={index}>
                {String(index + 1).padStart(2, "0")}
              </div>
            ))}
            {Array.from({ length: 4 }, (_, row) => {
              const family = suites[row * 8]?.family ?? "Condition family";
              return [
                <div className={styles.rowLabel} key={`label-${row}`}>
                  <span className={styles.rowGlyph}>
                    {row === 0 ? (
                      <ScanLine size={17} />
                    ) : row === 1 ? (
                      <Fingerprint size={17} />
                    ) : row === 2 ? (
                      <CheckCheck size={17} />
                    ) : (
                      <ShieldCheck size={17} />
                    )}
                  </span>
                  <span>{family}</span>
                </div>,
                ...Array.from({ length: 8 }, (_, column) => {
                  const cell = campaign?.cells.find(
                    (item) => item.row === row && item.column === column,
                  );
                  const state = cell
                    ? cell.result.passed
                      ? "passed"
                      : "failed"
                    : "unchecked";
                  return (
                    <motion.button
                      key={`${row}-${column}`}
                      data-testid={`stress-cell-${row}-${column}`}
                      data-status={state}
                      initial={false}
                      animate={
                        cell && !reducedMotion
                          ? { opacity: 1, scale: [0.86, 1] }
                          : { opacity: 1, scale: 1 }
                      }
                      transition={{ duration: 0.25 }}
                      disabled={!cell || busy}
                      onClick={() => cell && onSelect(cell)}
                      className={`${styles.stressCell} ${styles[state]} ${selected?.id === cell?.id && cell ? styles.selectedCell : ""}`}
                      aria-label={`${family}, condition ${column + 1}: ${state}`}
                      title={
                        cell
                          ? `${cell.label}: ${cell.result.passed ? "all business checks passed" : "business check failed"}`
                          : `${suites[row * 8 + column]?.label ?? "Condition"}: not checked`
                      }
                    >
                      {cell ? (
                        cell.result.passed ? (
                          <Check size={19} />
                        ) : (
                          <X size={19} />
                        )
                      ) : busy && completed === row * 8 + column ? (
                        <LoaderCircle size={17} className={styles.spin} />
                      ) : (
                        <span className={styles.uncheckedDot} />
                      )}
                    </motion.button>
                  );
                }),
              ];
            })}
          </div>
        </div>
        <div className={styles.mapLegend}>
          <span>
            <i className={styles.legendPass} />
            Passed
          </span>
          <span>
            <i className={styles.legendFail} />
            Failed
          </span>
          <span>
            <i className={styles.legendUnchecked} />
            Not checked
          </span>
          <span className={styles.mapLegendNote}>
            Each square is an executed workload.
          </span>
        </div>
      </div>
      <aside className={styles.campaignSummary}>
        <span className={styles.eyebrow}>CHALLENGE COVERAGE</span>
        <div className={styles.coverageRing}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" className={styles.ringTrack} />
            <circle
              cx="60"
              cy="60"
              r="52"
              pathLength={32}
              strokeDasharray={`${passed} 32`}
              className={styles.ringPass}
            />
            <circle
              cx="60"
              cy="60"
              r="52"
              pathLength={32}
              strokeDasharray={`${failed} 32`}
              strokeDashoffset={-passed}
              className={styles.ringFail}
            />
          </svg>
          <div className={styles.coverageNumber}>
            {completed}
            <span>/ 32</span>
          </div>
        </div>
        <p className={styles.coverageCaption}>conditions checked</p>
        <div className={styles.coverageCounts}>
          <span>
            <i className={styles.legendPass} />
            {passed} passed
          </span>
          <span>
            <i className={styles.legendFail} />
            {failed} failed
          </span>
        </div>
        <p className={styles.campaignHint}>
          {busy
            ? "Requests are being executed against the same repair."
            : failed
              ? "Select a failed condition to understand the surviving bug."
              : completed === 32
                ? "All generated conditions passed for this source version."
                : "Run the challenge to test what ordinary requests missed."}
        </p>
      </aside>
    </div>
  );
}
