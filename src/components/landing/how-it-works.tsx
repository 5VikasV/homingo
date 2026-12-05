"use client";
import { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  CheckCheck,
  FileCode2,
  Fingerprint,
  GitBranch,
  ScanLine,
  ShieldCheck,
  Zap,
} from "lucide-react";
import styles from "./nightshift-home.module.css";
const steps = [
  {
    label: "Reproduce",
    icon: Zap,
    title: "Catch the failure in the act.",
    text: "Run a checkout with a controlled fault. Follow the order, its payment, and the exact point where the two disagree.",
    tag: "A REQUEST ISN’T THE WHOLE STORY",
    main: "One order. Two charges.",
    detail:
      "The gateway lost its reply after the payment was already recorded.",
  },
  {
    label: "Compare",
    icon: GitBranch,
    title: "Give every repair the same test.",
    text: "Nightshift searches executable repair strategies against identical requests. A proposed repair has to earn its first green light.",
    tag: "SAME INPUTS. DIFFERENT OUTCOMES.",
    main: "A promising fix is still a hypothesis.",
    detail:
      "Normal checkout requests pass. That is a beginning, not a verdict.",
  },
  {
    label: "Challenge",
    icon: ScanLine,
    title: "Look where ordinary tests don’t.",
    text: "Run the baseline checks, then generate execution branches with seeded delays, retries, concurrent requests, and reordered events. Inspect every outcome.",
    tag: "ONE SEED. MANY EXECUTION PATHS.",
    main: "Find the failure hiding inside the fix.",
    detail: "An unusual pair of orders can expose an identity collision.",
  },
  {
    label: "Verify",
    icon: ShieldCheck,
    title: "Make customer outcomes the verdict.",
    text: "Strengthen the repair and test it again. Check payment records and prices independently, while the original fault remains enabled.",
    tag: "THE RECORDS MUST AGREE",
    main: "The fix survives the same fault.",
    detail:
      "No duplicate payments. No crossed customer data. Checks, not confidence.",
  },
  {
    label: "Remember",
    icon: FileCode2,
    title: "Keep the test. Close the loop.",
    text: "Reduce the failure to its essential requests and save a runnable regression test. The next repair has to pass it too.",
    tag: "A FAILURE THAT WON’T BE FORGOTTEN",
    main: "Two requests. One permanent check.",
    detail: "Download the reproducer and run it independently with Node.js.",
  },
];
export default function HowItWorks() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduced = useReducedMotion();
  const step = steps[active],
    Icon = step.icon;
  return (
    <div className={styles.howContent}>
      <div
        className={styles.howSteps}
        role="tablist"
        aria-label="How recovery works"
      >
        {steps.map((s, index) => (
          <button
            key={s.label}
            ref={(element) => {
              tabs.current[index] = element;
            }}
            id={`how-step-${index}`}
            role="tab"
            tabIndex={active === index ? 0 : -1}
            aria-selected={active === index}
            aria-controls="how-visual"
            className={active === index ? styles.howStepActive : ""}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              let next = index;
              if (event.key === "ArrowDown" || event.key === "ArrowRight")
                next = (index + 1) % steps.length;
              else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
                next = (index + steps.length - 1) % steps.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = steps.length - 1;
              else return;
              event.preventDefault();
              setActive(next);
              tabs.current[next]?.focus();
            }}
          >
            <span className={styles.stepSymbol}>
              <s.icon size={20} />
            </span>
            <div>
              <strong>{s.label}</strong>
              <p>{active === index ? s.text : s.title}</p>
            </div>
            <span className={styles.stepEnd}>
              {index < active ? <Check size={16} /> : "+"}
            </span>
          </button>
        ))}
      </div>
      <div
        className={styles.howVisual}
        id="how-visual"
        role="tabpanel"
        aria-labelledby={`how-step-${active}`}
      >
        <div className={styles.howVisualGrid} />
        <div className={styles.howVisualTop}>
          <span>THE RECOVERY LOOP</span>
          <span>{step.label.toUpperCase()}</span>
        </div>
        <div className={styles.loopGraphic} aria-hidden="true">
          <svg viewBox="0 0 350 280" fill="none">
            <path
              d="M80 140C80 55 275 55 275 140C275 225 80 225 80 140Z"
              stroke="#343d3d"
              strokeWidth="1.5"
            />
            <path
              d="M80 140C80 55 275 55 275 140C275 225 80 225 80 140Z"
              stroke="#a7c69d"
              strokeWidth="2"
              strokeDasharray="75 530"
              pathLength="600"
              className={styles.loopSignal}
            />
            <path
              d="M108 140C108 85 248 85 248 140C248 195 108 195 108 140Z"
              stroke="#262e2e"
            />
          </svg>
          <span className={styles.loopCenter}>
            <Icon size={34} strokeWidth={1.6} />
          </span>
          <span className={`${styles.loopPoint} ${styles.loopPointOne}`}>
            <GitBranch size={18} />
          </span>
          <span className={`${styles.loopPoint} ${styles.loopPointTwo}`}>
            <Fingerprint size={18} />
          </span>
          <span className={`${styles.loopPoint} ${styles.loopPointThree}`}>
            <CheckCheck size={18} />
          </span>
        </div>
        <AnimatePresence mode="wait">
          <motion.div
            key={active}
            className={styles.howVisualCaption}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
          >
            <span>{step.tag}</span>
            <h3>{step.main}</h3>
            <p>{step.detail}</p>
          </motion.div>
        </AnimatePresence>
        <div className={styles.howProgress}>
          {steps.map((_, i) => (
            <span
              key={i}
              className={i === active ? styles.progressActive : ""}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
