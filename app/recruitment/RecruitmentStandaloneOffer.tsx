"use client";
import {useEffect, useId, useRef, useState} from "react";
import { FilePlus2, Search, X, RefreshCw } from "lucide-react";
import {tenantFetch} from "../../lib/client/tenantFetch";
import type {OfferSourceMatches} from "../../lib/recruitmentOffer/delivery";
import {Button} from "../components/ui/Button";
import {DialogPresence, ModalShell} from "../components/ui/Dialog";
import {Field} from "../components/ui/Field";
import {SectionHeader} from "../components/ui/SectionHeader";
import {RadioGroup} from "../components/ui/SelectionControls";
import "./recruitment-standalone-offer.css";

export type StandaloneOfferCreated = {applicationId: string; candidateId: string; source: OfferSourceMatches["items"][number]};
type Props = {disabled?: boolean; onCreated: (created: StandaloneOfferCreated) => void};
const endpoint = "/api/recruitment/offers/standalone";
async function read<T>(response: Response): Promise<T> {
  const body = await response.json() as {ok?: boolean; data?: T; error?: string; message?: string};
  if (!response.ok || !body.ok || !body.data) throw new Error(body.error || body.message || "操作未完成，请重试。");
  return body.data;
}

export function RecruitmentStandaloneOffer({disabled = false, onCreated}: Props) {
  const [open, setOpen] = useState(false);
  return <><Button disabled={disabled} icon={<FilePlus2 size={16} strokeWidth={1.8}/>} onClick={() => setOpen(true)}>独立发起录用通知书</Button>
    <DialogPresence>{open && <StandaloneOfferDrawer open disabled={disabled} onClose={() => setOpen(false)} onCreated={created => {setOpen(false); onCreated(created);}}/>}</DialogPresence></>;
}

function StandaloneOfferDrawer({disabled, onCreated, onClose: closeParent,open=true,onExitComplete}: Props & {open?:boolean;onExitComplete?:()=>void;onClose: () => void}) {
  const searchFormId = useId();
  const [query, setQuery] = useState(""), [selectedCode, setSelectedCode] = useState("");
  const [matches, setMatches] = useState<OfferSourceMatches | null>(null);
  const [busy, setBusy] = useState<"" | "search" | "create">(""), [error, setError] = useState("");
  const request = useRef<{controller: AbortController; kind: "search" | "create"} | null>(null);
  const selected = matches?.items.find(item => item.instanceCode === selectedCode);
  const creating = busy === "create";
  useEffect(() => () => request.current?.controller.abort(), [open]);
  function onClose() { cancelSearch(); closeParent(); }

  function cancelSearch() {
    if (request.current?.kind !== "search") return;
    request.current.controller.abort(); request.current = null; setBusy("");
  }
  function changeQuery(value: string) {cancelSearch(); setQuery(value); setMatches(null); setSelectedCode(""); setError("");}
  async function search() {
    const keyword = query.trim();
    if (disabled || request.current || !keyword) return;
    const controller = new AbortController(); request.current = {controller, kind: "search"};
    setBusy("search"); setError(""); setMatches(null); setSelectedCode("");
    try {
      const data = await read<OfferSourceMatches>(await tenantFetch(`${endpoint}/sources?query=${encodeURIComponent(keyword)}`, {signal: controller.signal, cache: "no-store"}));
      if (!controller.signal.aborted) setMatches(data);
    } catch (cause) {if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "查询未完成，请重试。");}
    finally {if (request.current?.controller === controller) {request.current = null; setBusy("");}}
  }
  async function create() {
    if (disabled || request.current || !selected) return;
    const controller = new AbortController(); request.current = {controller, kind: "create"};
    setBusy("create"); setError("");
    try {
      const data = await read<StandaloneOfferCreated>(await tenantFetch(endpoint, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({instanceCode: selected.instanceCode}), signal: controller.signal}));
      if (!controller.signal.aborted) onCreated(data);
    } catch (cause) {if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "暂时无法准备通知书，请重试。");}
    finally {if (request.current?.controller === controller) {request.current = null; setBusy("");}}
  }
  return <ModalShell open={open} onExitComplete={onExitComplete} title="独立发起录用通知书" className="ros-standalone-offer" busy={creating} onClose={onClose}
    secondary={<><Button disabled={creating} onClick={onClose}>取消</Button>{busy === "search" && <Button icon={<X size={16} strokeWidth={1.8}/>} onClick={cancelSearch}>取消查询</Button>}</>}
    primary={<>
      <Button type="submit" form={searchFormId} variant={selected ? "secondary" : "primary"} disabled={disabled || !query.trim() || creating} loading={busy === "search"} icon={<Search size={16}/>}>查询审批</Button>
      {selected && <Button icon={<RefreshCw size={16}/>} variant="primary" disabled={disabled || busy === "search"} loading={creating} onClick={() => void create()}>准备通知书</Button>}
    </>}>

    <form id={searchFormId} className="ros-standalone-offer__search" onSubmit={event => {event.preventDefault(); void search();}}>
      <Field label="候选人姓名（近 90 天审批）"><input autoComplete="off" maxLength={100} value={query} disabled={disabled || creating} onChange={event => changeQuery(event.target.value)} placeholder="输入姓名或部分姓名"/></Field>
    </form>
    {error && <p className="ros-standalone-offer__error" role="alert">{error}</p>}
    {matches && <section className="ros-standalone-offer__results" aria-label="匹配的录用审批">
      <SectionHeader title="录用审批" headingLevel={3} actions={<span>{matches.items.length} 份</span>}/>
      {matches.truncated && <p role="status">仅展示近 90 天前 100 条审批。</p>}
      {matches.items.length ? <RadioGroup aria-label="选择一份录用审批" name="standaloneApproval" value={selectedCode} onValueChange={setSelectedCode} disabled={disabled || creating} variant="cards" options={matches.items.map(item => ({
        value: item.instanceCode,
        label: item.candidateName + " · " + (item.positionTitle || "岗位待确认"),
        description: item.approvalName + " · 通过于 " + new Date(item.approvedAt).toLocaleDateString("zh-CN") + (item.values.department ? " · " + item.values.department : ""),
      }))} /> : <p role="status">当前查询范围内没有匹配记录，请核对姓名或审批时间。</p>}
    </section>}
  </ModalShell>;
}
