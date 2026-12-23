"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { evidenceKey, probationEvidenceHref, type ProbationEvidence } from "../../lib/probation/evidenceReference";
import { Button } from "../components/ui/Button";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { Drawer, DrawerSubView, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { ActionBar } from "../components/ui/ActionBar";
import type { QualificationReviewCase } from "./reviewWorkflowTypes";
import "./qualification-probation-source.css";

export type LaunchEvidenceTarget = {
  qualificationEmployeeId: string;
  employeeRecordId: string;
  standardId: string;
  standardVersion: string;
};

export function reviewChoiceLabels(choices: {label:string; detail:string}[]) {
  const counts=new Map<string,number>();
  for(const {label} of choices)counts.set(label,(counts.get(label) ?? 0)+1);
  return choices.map(({label,detail})=>counts.get(label)===1 ? label : `${label} · ${detail}`);
}

function sourceChoiceOptions(choices: ProbationEvidence[]): ChoiceOption[] {
  const labels = reviewChoiceLabels(choices.map(source => ({
    label: `${source.title} · V${source.goalVersion} · ${source.acceptedAt.slice(0, 10)}`,
    detail: `${source.caseId} / ${source.checkinId}`,
  })));
  return choices.map((source, index) => ({ value: evidenceKey(source), label: labels[index] }));
}

export function LaunchProbationSource({target,choice,onChange,disabled}: {
  target:LaunchEvidenceTarget; choice:ProbationEvidence|null; onChange:(source:ProbationEvidence|null)=>void; disabled:boolean;
}) {
  const [options,setOptions]=useState<ProbationEvidence[]>();
  const [error,setError]=useState(""),[retry,setRetry]=useState(0);
  const query=new URLSearchParams({launchEvidence:"1",...target}).toString();
  useEffect(()=>{
    const controller=new AbortController();
    async function read() {
      try {
        const response=await tenantFetch("/api/qualification/review-workflow?"+query,{signal:controller.signal,cache:"no-store"});
        const body=await response.json() as {evidence?:ProbationEvidence[];error?:string};
        if (!response.ok || !Array.isArray(body.evidence)) throw new Error(body.error || "试用成果暂时无法读取。");
        if (!controller.signal.aborted) {setOptions(body.evidence);setError("");}
      } catch(cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "试用成果暂时无法读取。");
      }
    }
    void read();
    return ()=>controller.abort();
  },[query,retry]);
  if(error) return <div><span role="status">{error} 可不引用，继续办理本次评审。</span>{" "}<Button size="small" variant="quiet" onClick={()=>setRetry(n=>n+1)}>重读试用成果</Button></div>;
  if(!options) return <small role="status">正在核对该员工可引用的试用成果…</small>;
  if(!options.length) return <small>当前没有可引用的已验收试用成果。</small>;
  return <label><span>引用已验收试用成果（选填）</span><ChoiceSelect aria-label="引用已验收试用成果（选填）" value={choice ? evidenceKey(choice) : ""} disabled={disabled} placeholder="不引用试用成果"
    options={[{ value: "", label: "不引用试用成果" }, ...sourceChoiceOptions(options)]}
    onValueChange={next => onChange(options.find(source => evidenceKey(source) === next) ?? null)} /></label>;
}

type EvidenceMode = "view" | "edit";

export function QualificationReviewDetail({
  item, locked, save, title, description, onClose, initialFocusRef, renderDetails, open = true, onExitComplete,
}: {
  item: QualificationReviewCase;
  locked: boolean;
  save: (source: ProbationEvidence) => Promise<boolean>;
  title: string;
  description: string;
  onClose?: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  renderDetails: (sourceActions: ReactNode) => ReactNode;
  open?: boolean;
  onExitComplete?: () => void;
}) {
  const [mode, setMode] = useState<EvidenceMode | null>(null);
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const returnFocus = useRef<EvidenceMode | null>(null);
  const viewButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const current = item.probationEvidence;
  const available = locked ? [] : item.availableProbationEvidence ?? [];
  const choice = available.find(source => evidenceKey(source) === selected);
  const sourceTitle = mode === "edit" ? "选择已验收试用成果" : "已引用的试用成果";

  useLayoutEffect(() => {
    if (mode !== null || !returnFocus.current) return;
    const trigger = returnFocus.current === "view" ? viewButton.current : editButton.current;
    (trigger ?? viewButton.current)?.focus({ preventScroll: true });
    returnFocus.current = null;
  }, [mode]);

  function showSource(next: EvidenceMode) {
    returnFocus.current = next;
    setError("");
    setSelected(current ? evidenceKey(current) : "");
    setMode(next);
  }

  function back() {
    if (!pending.current) setMode(null);
  }

  async function saveSource() {
    if (!choice || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      if (await save(choice)) setMode(null);
      else setError("未能保存引用，请核对当前案例和来源。");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const actions = (current || available.length > 0) && <div className="qr-probation-source">
    {current && <Button ref={viewButton} size="small" variant="quiet" onClick={() => showSource("view")}>
      查看已验收试用成果 · {current.title} · V{current.goalVersion}
    </Button>}
    {available.length > 0 && <Button ref={editButton} size="small" variant="secondary" onClick={() => showSource("edit")}>
      {current ? "更换引用成果" : "引用试用成果"}
    </Button>}
  </div>;

  const source = mode && <DrawerSubView title={sourceTitle} className="qr-evidence-view"
    description={`${item.employeeName} · ${item.position} · ${item.standardVersion}`} onBack={back} backDisabled={saving}
    onClose={saving ? undefined : back}
    footer={mode === "edit" && <ActionBar surface="footer"
      secondary={<Button variant="secondary" disabled={saving} onClick={back}>取消</Button>}
      primary={<Button variant="primary" disabled={!choice} loading={saving} onClick={saveSource}>保存引用</Button>} />}>
    {mode === "view" && (current ? <>
      <p>{current.title} · 目标 V{current.goalVersion} · {current.acceptedAt.slice(0,10)} 验收</p>
      <a href={probationEvidenceHref(current)}>打开试用原单</a>
    </> : <p role="status">该来源已不可用，或已不在当前查阅范围。</p>)}
    {mode === "edit" && (locked ? <p role="status">本案例已开始预评，来源已锁定。</p> :
      <label>已验收成果<ChoiceSelect aria-label="已验收成果" value={selected} disabled={saving} placeholder="请选择成果"
        options={[{ value: "", label: "请选择成果" }, ...sourceChoiceOptions(available)]}
        onValueChange={setSelected} /></label>)}
    {error && <p role="alert">{error}</p>}
  </DrawerSubView>;

  if (!onClose) return source ?? <>
    <h2 className="qr-standalone-title">{title}</h2>
    <p>{description}</p>
    {renderDetails(actions)}
  </>;
  return <Drawer className="qualification-shell qr-review-drawer" initialFocusRef={initialFocusRef}
    ariaLabel={mode ? sourceTitle : undefined} labelledBy={mode ? undefined : "qr-review-drawer-title"}
    closeOnEscape={!saving} closeOnBackdrop={!saving} onClose={mode ? back : onClose} open={open}
    onExitComplete={onExitComplete} size="wide">
    {source ?? <>
      <OverlayHeader headingId="qr-review-drawer-title" title={title} description={description}
        deepLinkHref={`/qualification/reviews/${encodeURIComponent(item.id)}`} onClose={onClose} />
      <OverlayBody><div className="qr-workflow" id="qr-review-drawer">{renderDetails(actions)}</div></OverlayBody>
    </>}
  </Drawer>;
}
