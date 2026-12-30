import type { ReactNode } from "react";
import { CheckIcon, LockIcon } from "./Icons";

export type StepStatus = "done" | "active" | "locked" | "attention";

interface StepCardProps {
  id?: string;
  number: number;
  title: string;
  subtitle: string;
  status: StepStatus;
  badge: string;
  children: ReactNode;
}

export function StepCard({ id, number, title, subtitle, status, badge, children }: StepCardProps) {
  return (
    <section id={id} className={`step-card ${status}`} aria-labelledby={`step-title-${number}`}>
      <header className="step-head">
        <span className="step-number" aria-hidden="true">
          {status === "done" ? <CheckIcon size={17} /> : status === "locked" ? <LockIcon size={15} /> : number}
        </span>
        <div className="step-title-wrap">
          <h3 id={`step-title-${number}`}>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <span className={`pill step-badge ${status}`}>{badge}</span>
      </header>
      <div className="step-body">{children}</div>
    </section>
  );
}
