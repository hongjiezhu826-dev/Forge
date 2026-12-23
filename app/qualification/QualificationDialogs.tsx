"use client";

import type { ReactNode } from "react";
import { Button } from "../components/ui/Button";
import { ModalShell, type DialogProps } from "../components/ui/Dialog";

export type QualificationPresenceProps = Partial<Pick<DialogProps, "open" | "onExitComplete">>;

export function QualificationDialog({ title, description, children, secondary, primary, onClose, className, busy = false, wide = false, open = true, onExitComplete }: {
  title: string; description?: string; children: ReactNode; secondary?: ReactNode; primary?: ReactNode;
  onClose: () => void; className?: string; busy?: boolean; wide?: boolean;
} & QualificationPresenceProps) {
  return <ModalShell open={open} onExitComplete={onExitComplete} onClose={onClose} busy={busy} closeLabel="关闭弹窗"
    title={title} description={description} className={className ? "q-center-dialog " + className : "q-center-dialog"} size={wide ? "lg" : "md"}
    secondary={secondary} primary={primary}>{children}</ModalShell>;
}

export type QualificationReceipt = {
  title: string; description?: string; rows: Array<[string, string]>; next?: { label: string; action: () => void };
};

export function QualificationResult({ result, onClose, ...presence }: { result: QualificationReceipt; onClose: () => void } & QualificationPresenceProps) {
  return <QualificationDialog {...presence} title={result.title} description={result.description} onClose={onClose}
    secondary={result.next && <Button variant="secondary" onClick={onClose}>关闭</Button>}
    primary={<Button variant="primary" onClick={() => { onClose(); result.next?.action(); }}>{result.next?.label ?? "知道了"}</Button>}>
    <dl className="q-result-rows">{result.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </QualificationDialog>;
}

const stages = ["岗位与等级", "AI 回填", "资格条目", "校验发布"];

export function QualificationEditorSteps({ active, onChange, scoped = false }: {
  active: number; onChange: (index: number) => void; scoped?: boolean;
}) {
  return <nav className="q-editor-steps full" aria-label="标准填写步骤">
    {stages.map((stage, index) => <Button type="button" key={stage} aria-current={index === active ? "step" : undefined}
      onClick={() => onChange(index)}><small aria-hidden="true">{index + 1}</small>{scoped && index === 3 ? "校验草稿" : stage}</Button>)}
  </nav>;
}

export function QualificationReadiness({ issues, description }: { issues: string[]; description?: string }) {
  return <section className="q-readiness full" aria-label="标准校验结果">
    <h3>{issues.length ? `还有 ${issues.length} 项需要核对` : "标准已通过校验"}</h3>
    {description && <p>{description}</p>}
    {issues.length > 0 && <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
  </section>;
}
