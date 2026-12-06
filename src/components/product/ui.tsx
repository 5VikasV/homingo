import type { CSSProperties, ReactNode } from "react";
import { Lightbulb, type LucideIcon } from "lucide-react";
import ui from "./ui.module.css";

export interface BriefingStep {
  title: string;
  text: string;
  Icon?: LucideIcon;
}

/** The orientation header every workspace mode opens with. */
export function Briefing({
  index,
  eyebrow,
  titleId,
  title,
  accent,
  lead,
  steps,
  stepsLabel = "How this mode works",
  children,
}: {
  index: string;
  eyebrow: string;
  titleId?: string;
  title: ReactNode;
  accent?: ReactNode;
  lead: ReactNode;
  steps: BriefingStep[];
  stepsLabel?: string;
  children?: ReactNode;
}) {
  return (
    <header className={ui.briefing}>
      <div className={ui.briefingCopy}>
        <span className={ui.modeIndex}>
          <b>{index}</b>
          {eyebrow}
        </span>
        <h1 id={titleId}>
          {title}
          {accent && <em>{accent}</em>}
        </h1>
        <p>{lead}</p>
        {children}
      </div>
      <div className={ui.briefingPlan}>
        <span className={ui.planLabel}>{stepsLabel}</span>
        <ol
          className={ui.briefingSteps}
          style={
            {
              "--cols": steps.length <= 4 ? steps.length : 3,
            } as CSSProperties
          }
        >
          {steps.map(({ title: name, text, Icon }, position) => (
            <li key={name}>
              <span className={ui.stepNumber}>
                {String(position + 1).padStart(2, "0")}
                {Icon && <Icon size={16} aria-hidden="true" />}
              </span>
              <strong>{name}</strong>
              <small>{text}</small>
            </li>
          ))}
        </ol>
      </div>
    </header>
  );
}

/** A numbered label that ties a section back to its step in the flow. */
export function StepTag({
  step,
  children,
  tone = "accent",
}: {
  step?: number | string;
  children: ReactNode;
  tone?: "accent" | "danger" | "quiet";
}) {
  return (
    <span className={`${ui.stepTag} ${ui[`tag-${tone}`] ?? ""}`}>
      {step !== undefined && (
        <b>{typeof step === "number" ? String(step).padStart(2, "0") : step}</b>
      )}
      {children}
    </span>
  );
}

/** A short reading guide for dense visualizations. */
export function HowTo({
  children,
  label = "How to read this",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <p className={ui.howTo}>
      <span className={ui.howToIcon} aria-hidden="true">
        <Lightbulb size={16} />
      </span>
      <span>
        <strong>{label}</strong>
        {children}
      </span>
    </p>
  );
}
