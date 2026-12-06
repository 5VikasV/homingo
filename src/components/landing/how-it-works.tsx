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
    label: "Establish the baseline",
    icon: Zap,
    title: "Start with a repair that passes.",
    text: "Execute the initial repair against a controlled baseline. Retain its business inputs, starting state and seed so every comparison has the same foundation.",
    tag: "A PASS IS THE STARTING POINT",
    main: "First, make the repair earn its green light.",
    detail:
      "The checkout and downstream service models produce inspectable records for independent business checks.",
  },
  {
    label: "Find the breaking point",
    icon: GitBranch,
    title: "Find a small change with a big consequence.",
    text: "Vary latency, retries, concurrent arrivals and webhook delivery. Search the tested conditions for a small change that turns the passing repair into a business failure.",
    tag: "SAME REPAIR. DIFFERENT CIRCUMSTANCES.",
    main: "What is the smallest tested change that breaks it?",
    detail:
      "Every branch comes from an executed scenario. Its seed and exact configuration let you replay the outcome.",
  },
  {
    label: "Explain and isolate",
    icon: ScanLine,
    title: "Separate a trigger from a coincidence.",
    text: "Remove changed conditions in controlled counterfactuals. Reduce unnecessary requests, inspect the first incorrect state and follow its consequences across service records.",
    tag: "KEEP THE FAULT. REMOVE THE NOISE.",
    main: "A smaller failure. A clearer cause.",
    detail:
      "The retained witness preserves the target invariant and initial state. Its size is bounded by the search performed.",
  },
  {
    label: "Challenge the stronger repair",
    icon: ShieldCheck,
    title: "Test beyond the cases that shaped the fix.",
    text: "Search explicit repair policies, freeze the selected candidate, then execute independent withheld scenarios and declared metamorphic transformations against business invariants.",
    tag: "UNSEEN CONDITIONS. INDEPENDENT CHECKS.",
    main: "Passing the original test is not enough.",
    detail:
      "Payment uniqueness, price integrity and consistent service histories determine whether the selected repair survives.",
  },
  {
    label: "Take the proof",
    icon: FileCode2,
    title: "Leave with evidence you can execute.",
    text: "Export a Repair Passport containing the reproducible inputs, counterexamples, traces, policy differences and standalone regression tests. Optionally verify its trusted corpus in Vercel Sandbox.",
    tag: "THE RESULT TRAVELS WITH THE REPAIR",
    main: "A repair claim becomes a runnable artifact.",
    detail:
      "Matching configuration and source checksums connect an isolated execution receipt to the exact tested corpus.",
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
        aria-label="How PARADOX works"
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
          <span>THE PARADOX METHOD</span>
          <span>{step.label.toUpperCase()}</span>
        </div>
        <div className={styles.loopGraphic} aria-hidden="true">
          <svg viewBox="0 0 350 280" fill="none">
            <path
              d="M80 140C80 55 275 55 275 140C275 225 80 225 80 140Z"
              stroke="#293c52"
              strokeWidth="1.5"
            />
            <path
              d="M80 140C80 55 275 55 275 140C275 225 80 225 80 140Z"
              stroke="#42a5ff"
              strokeWidth="2"
              strokeDasharray="75 530"
              pathLength="600"
              className={styles.loopSignal}
            />
            <path
              d="M108 140C108 85 248 85 248 140C248 195 108 195 108 140Z"
              stroke="#1d2e43"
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
