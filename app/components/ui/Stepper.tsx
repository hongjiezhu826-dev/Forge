"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";

export type StepperStep = {
  description?: ReactNode;
  disabled?: boolean;
  id: string;
  label: ReactNode;
};

export type StepperProps = {
  currentStep: string;
  label: string;
  onStepChange?: (step: string) => void;
  steps: readonly StepperStep[];
};

export function Stepper({ currentStep, label, onStepChange, steps }: StepperProps) {
  const currentIndex = Math.max(0, steps.findIndex((step) => step.id === currentStep));
  return (
    <ol aria-label={label} className="ui-stepper">
      {steps.map((step, index) => {
        const state = index < currentIndex ? "completed" : index === currentIndex ? "current" : "upcoming";
        const content = (
          <>
            <span aria-hidden="true" className="ui-stepper__index">
              {state === "completed" ? <Check size={14} strokeWidth={2} /> : String(index + 1).padStart(2, "0")}
            </span>
            <span className="ui-stepper__copy"><b>{step.label}</b>{step.description && <small>{step.description}</small>}</span>
          </>
        );
        return (
          <li data-state={state} key={step.id}>
            {onStepChange ? (
              <button
                aria-current={state === "current" ? "step" : undefined}
                disabled={step.disabled}
                onClick={() => onStepChange(step.id)}
                type="button"
              >
                {content}
              </button>
            ) : <div aria-current={state === "current" ? "step" : undefined}>{content}</div>}
          </li>
        );
      })}
    </ol>
  );
}
