"use client";

import { ArrowLeft } from "lucide-react";
import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { Button } from "../components/ui/Button";
import { DialogPresence, ModalShell, type DialogProps } from "../components/ui/Dialog";

export type MapDialogPresenceProps = Pick<DialogProps, "motion" | "onExitComplete"> & { open?: boolean };

type RecordView = {
  title: string;
  ariaLabel?: string;
  icon?: ReactNode;
  context?: ReactNode;
  className?: string;
  backdropClassName?: string;
  children: ReactNode;
  closeDisabled?: boolean;
  closeLabel?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  secondary?: ReactNode;
  primary?: ReactNode;
  actions?: ReactNode;
  standaloneForm?: ReactElement<MapDialogPresenceProps>;
  onClose: () => void;
};

type Step = { id: string; view: RecordView; trigger: HTMLElement | null };
type SetStep = (id: string, view: RecordView | null) => void;
const StepContext = createContext<SetStep | null>(null);

export function useInMapRecord() {
  return useContext(StepContext) !== null;
}

function RecordStep({ setStep, view }: { setStep: SetStep; view: RecordView }) {
  const id = useId();
  useLayoutEffect(() => { setStep(id, view); }, [id, setStep, view]);
  useLayoutEffect(() => () => setStep(id, null), [id, setStep]);
  return null;
}

// 页面和记录中的每个步骤共用这一个弹窗，返回时保留上一步的表单和触发按钮。
export function MapDialogWorkspace({ children }: { children: ReactNode }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const setStep = useCallback<SetStep>((id, view) => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSteps(current => {
      if (!view) return current.filter(step => step.id !== id);
      if (current.some(step => step.id === id)) {
        return current.map(step => step.id === id ? { ...step, view } : step);
      }
      return [...current, { id, view, trigger }];
    });
  }, []);
  const active = steps.at(-1);
  return <StepContext.Provider value={setStep}>
    {children}
    <DialogPresence>{active && (steps.length === 1 && active.view.standaloneForm
      ? active.view.standaloneForm : <RecordShell steps={steps} active={active}/>)}</DialogPresence>
  </StepContext.Provider>;
}

function RecordShell({ steps, active, open = true, motion, onExitComplete }: MapDialogPresenceProps & {
  steps: Step[]; active: Step;
}) {
  const heading = useRef<HTMLElement | null>(null);
  const [initialFocus] = useState(() => active.view.initialFocusRef ?? heading);
  const previousStep = useRef(active);
  const current = active.view;
  const setHeading = useCallback((node: HTMLSpanElement | null) => {
    heading.current = node?.parentElement ?? null;
    if (heading.current) heading.current.tabIndex = -1;
  }, []);
  useLayoutEffect(() => {
    const previous = previousStep.current;
    if (previous.id === active.id) return;
    previousStep.current = active;
    const returning = !steps.some(step => step.id === previous.id);
    const trigger = returning ? previous.trigger : null;
    const inView = trigger && heading.current?.closest('[role="dialog"]')?.contains(trigger) && !trigger.closest("[hidden],[inert]");
    (inView ? trigger : current.initialFocusRef?.current ?? heading.current)?.focus({ preventScroll: true });
  }, [active, current.initialFocusRef, steps]);

  return <ModalShell open={open} motion={motion} onExitComplete={onExitComplete} onClose={current.onClose}
    ariaLabel={current.ariaLabel ?? current.title} closeLabel={current.closeLabel ?? "关闭窗口"} busy={current.closeDisabled}
    initialFocusRef={initialFocus} backdropClassName={current.backdropClassName ?? "atlas-dialog-backdrop"}
    className={["tm-record-dialog", current.className].filter(Boolean).join(" ")}
    title={<span ref={setHeading}>{current.icon && <span aria-hidden="true" className="tm-record-heading-icon">{current.icon}</span>}{current.title}</span>}
    description={current.context && <div className="tm-record-context">{current.context}</div>}
    actions={<>{steps.length > 1 && <Button variant="quiet" icon={<ArrowLeft />} disabled={current.closeDisabled} onClick={current.onClose}>返回</Button>}{current.actions}</>}
    secondary={current.secondary || undefined} primary={current.primary || undefined}>
    {steps.map(step =>
      <div className="tm-record-body tm-shell" hidden={step.id !== active.id} inert={step.id !== active.id} key={step.id}>{step.view.children}</div>
    )}
  </ModalShell>;
}

export function MapRecordDialog(props: RecordView & { open?: boolean }) {
  const parent = useContext(StepContext);
  if (parent) return props.open === false ? null : <RecordStep setStep={parent} view={props} />;
  return <MapDialogWorkspace><MapRecordDialog {...props}/></MapDialogWorkspace>;
}
