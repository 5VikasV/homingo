"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Fingerprint, ScanLine, X } from "lucide-react";
import type { CampaignResult } from "@/lib/verification/types";
import styles from "./nightshift-home.module.css";
export default function StressPreview() {
  const [ordinary, setOrdinary] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [campaign, setCampaign] = useState<CampaignResult | null>(null),
    [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      import("@/lib/verification")
        .then(async (engine) => {
          if (controller.signal.aborted) return;
          const policy = engine.policyFor("payments", "candidate");
          const initial = await engine.evaluateWorkload(
            engine.makeOrdinarySuite("payments", 1842),
            policy,
          );
          if (controller.signal.aborted) return;
          setOrdinary(initial.passed);
          const result = await engine.runCampaign("payments", 1842, policy, {
            signal: controller.signal,
          });
          if (!controller.signal.aborted) {
            setCampaign(result);
            setSelected(result.cells.findIndex((c) => !c.result.passed));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    }, 40);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  const cell =
    selected !== null && selected >= 0 ? campaign?.cells[selected] : null;
  const families = campaign
    ? Array.from(new Set(campaign.cells.map((c) => c.family)))
    : [
        "Acknowledgement loss",
        "Repeated requests",
        "Parallel requests",
        "Customer identity",
      ];
  return (
    <div className={styles.stressPreview} data-testid="landing-stress-map">
      <div className={styles.stressPreviewTop}>
        <span>
          <ScanLine size={16} />
          REPAIR UNDER PRESSURE
        </span>
        <span
          className={styles.ordinaryPass}
          data-testid="landing-preview-checks"
        >
          {ordinary === true && <Check size={12} />}
          {ordinary === null
            ? "Checking ordinary requests"
            : ordinary
              ? "Ordinary checks pass"
              : "Ordinary checks failed"}
        </span>
      </div>
      <div className={styles.previewMatrix}>
        {families.map((family, row) => (
          <div className={styles.previewMatrixRow} key={family}>
            <span>{family}</span>
            <div>
              {Array.from({ length: 8 }, (_, column) => {
                const index = row * 8 + column,
                  item = campaign?.cells[index];
                return (
                  <button
                    key={column}
                    data-testid="landing-preview-cell"
                    data-status={
                      item
                        ? item.result.passed
                          ? "passed"
                          : "failed"
                        : "pending"
                    }
                    aria-label={
                      item
                        ? `${family}, condition ${column + 1}: ${item.result.passed ? "passed" : "failed"}`
                        : `${family}, condition ${column + 1}: awaiting check`
                    }
                    className={`${styles.previewCell} ${item ? (item.result.passed ? styles.previewPass : styles.previewFail) : ""} ${selected === index ? styles.previewSelected : ""}`}
                    disabled={!item}
                    onClick={() => setSelected(index)}
                  >
                    {item ? (
                      item.result.passed ? (
                        <Check size={14} />
                      ) : (
                        <X size={14} />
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
      <div className={styles.previewResult}>
        <span className={styles.previewResultIcon}>
          <Fingerprint size={22} />
        </span>
        <div>
          <strong>
            {cell && !cell.result.passed
              ? "This is the one ordinary tests missed."
              : cell
                ? "This condition passed its checks."
                : "Some bugs only show up under pressure."}
          </strong>
          <p>
            {cell
              ? cell.label
              : failed
                ? "Open the workspace to repeat the challenge."
                : "Exploring a new set of request conditions."}
          </p>
        </div>
      </div>
      <Link
        className={styles.previewLink}
        href="/workspace?scenario=payments&start=incident"
      >
        Follow the failure inside the workspace<span>+</span>
      </Link>
    </div>
  );
}
