import type { ComponentProps, ReactNode } from "react";
import { Check } from "lucide-react";
import { Button } from "../components/ui/Button";
import { ModalShell } from "../components/ui/Dialog";

export type CasePresenceProps = Pick<ComponentProps<typeof ModalShell>, "motion" | "onExitComplete"> & { open?: boolean };

export function ProbationDialog({ title, children, secondary, primary, onClose, wide = false, busy = false, open = true, ...presence }: CasePresenceProps & {
  title: string;
  children: ReactNode;
  secondary?: ReactNode;
  primary?: ReactNode;
  onClose: () => void;
  wide?: boolean;
  busy?: boolean;
}) {
  return <ModalShell {...presence} open={open} title={title} closeLabel="关闭弹窗" busy={busy}
    className={"pb-shell pb-dialog" + (wide ? " pb-dialog--wide" : "")}
    secondary={secondary} primary={primary} onClose={onClose}>{children}</ModalShell>;
}

export type CaseResult = {
  title: string;
  description: string;
  details?: [string, string][];
};

export function CaseResultBody({ result }: { result: CaseResult }) {
  return <>
    <div className="pb-result-message"><span><Check aria-hidden="true" size={20}/></span><p>{result.description}</p></div>
    {!!result.details?.length && <dl className="pb-result-details">{result.details.map(([key, value]) =>
      <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
  </>;
}

export function CaseResultDialog({ result, onClose, actions, ...presence }: CasePresenceProps & { result: CaseResult; onClose: () => void; actions?: ReactNode }) {
  return <ProbationDialog {...presence} title={result.title} onClose={onClose}
    secondary={actions && <Button onClick={onClose}>关闭</Button>}
    primary={actions || <Button variant="primary" onClick={onClose}>完成</Button>}>
    <CaseResultBody result={result}/>
  </ProbationDialog>;
}
