"use client";

import { CardButton } from "../components/ui/CardButton";
import { useRef, useState, type ReactNode } from "react";
import { Check, Search } from "lucide-react";
import { Button } from "../components/ui/Button";
import { MapRecordDialog } from "./MapRecordDialog";

export type SetupOption = { id: string; title: string; group: string; detail?: string; search?: string; disabled?: boolean };
export const cleanLabel = (text: string) => text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();

export function RoleSetupPicker({ title, options, selected = [], multiple = false, requireSelection = false, applyLabel = "确定", note, toolbar, emptyState, onRegisterPosition, onPick, onClose }: {
  title: string; options: SetupOption[]; selected?: string[]; multiple?: boolean; applyLabel?: string;
  requireSelection?:boolean; onRegisterPosition?:(selected:string[])=>void;
  note?: string; toolbar?:(selected:string[],busy:boolean)=>ReactNode; emptyState?:ReactNode;
  onPick: (values: string[]) => void | Promise<void>; onClose: () => void;
}) {
  const [term, setTerm] = useState("");
  const [draft, setDraft] = useState(() => new Set(selected));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const words = cleanLabel(term).split(" ").filter(Boolean);
  const groups = new Map<string, SetupOption[]>();
  for (const option of options) {
    const text = cleanLabel([option.group, option.title, option.detail, option.search].filter(Boolean).join(" "));
    if (!words.every(word => text.includes(word))) continue;
    const items = groups.get(option.group) ?? [];
    items.push(option);
    groups.set(option.group, items);
  }
  async function apply(values: string[]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onPick(values);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请重试。");
      setBusy(false);
    }
  }
  return <MapRecordDialog title={title} initialFocusRef={search} onClose={onClose} context={note}
    className={onRegisterPosition ? "tm-role-picker-dialog tm-sourcing-position-picker" : "tm-role-picker-dialog"}
    backdropClassName={onRegisterPosition ? "tm-sourcing-position-backdrop" : undefined}
    closeDisabled={busy} actions={onRegisterPosition && <Button size="small" variant="quiet" disabled={busy} onClick={()=>onRegisterPosition([...draft])}>登记组织岗位</Button>}
    secondary={<Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button>}
    primary={multiple && <Button variant="primary" loading={busy} disabled={requireSelection && !draft.size} onClick={() => void apply([...draft])}>{applyLabel}</Button>}>
    {toolbar?.([...draft],busy)}
    <label className="tm-role-search ui-search-field"><Search size={16} aria-hidden="true" />
      <input ref={search} type="search" aria-label={"搜索" + title.replace(/^(选择|管理)/u, "")}
        placeholder="输入名称或组织查找" value={term} onChange={event => setTerm(event.target.value)} /></label>
    <div className="tm-role-options" aria-busy={busy}>
      {[...groups].map(([group, items]) => <section key={group} aria-label={group}>
        <h3>{group}</h3>
        {items.map(item => multiple ? <label key={item.id} className="tm-role-option">
          <input type="checkbox" checked={draft.has(item.id)} disabled={busy || item.disabled} onChange={event => {
            const updated = new Set(draft);
            if (event.target.checked) updated.add(item.id); else updated.delete(item.id);
            setDraft(updated);
          }} /><span><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>
        </label> : <CardButton key={item.id} type="button" className="tm-role-option" disabled={busy}
          aria-pressed={draft.has(item.id)} onClick={() => void apply([item.id])}>
          <span><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>{draft.has(item.id) && <Check size={15} />}
        </CardButton>)}
      </section>)}
      {!groups.size && (emptyState && !options.length ? emptyState : <p role="status" className="tm-role-no-options">{words.length ? "没有符合条件的选项。" : "当前没有可选项。"}</p>)}
    </div>
    {error && <p role="alert" className="tm-error">{error}</p>}
    {multiple && <p>已选 {draft.size} 项</p>}
  </MapRecordDialog>;
}
