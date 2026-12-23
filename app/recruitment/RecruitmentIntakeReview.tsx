"use client";

import {type ReactNode, useState} from "react";
import {tenantFetch} from "../../lib/client/tenantFetch";
import {Button} from "../components/ui/Button";
import {ChoiceSelect} from "../components/ui/ChoiceSelect";
import {DialogPresence, ModalShell} from "../components/ui/Dialog";
import "./recruitment-intake-review.css";

type Match = {candidateId: string; name: string; reasons: string[]; canMerge?: boolean; source?: string; currentTitle?: string};
type Item = {
  candidateId: string;
  name: string;
  version: number;
  positionTitle: string;
  matches: Match[];
  positions: {id: string; title: string; department: string}[];
  canSelectPosition?: boolean;
  issue?: string;
};
type Result = {items?: Item[]; merged?: number; linked?: number; candidateId?: string; nextCursor?: string | null};
type Decision = "merge" | "distinct" | "link_position" | "reserve";
type Props = {
  disabled: boolean;
  renderTrigger?: (start: () => void, disabled: boolean) => ReactNode;
  onRefresh: () => Promise<void>;
  onSelect: (id: string) => void;
  candidates: {id: string; name: string; currentTitle?: string; source?: string}[];
  positions: {id: string; title: string; department?: string; businessUnit?: string}[];
};

async function request(body?: object, cursor = ""): Promise<Result> {
  const url = "/api/recruitment/intake/review" + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : "");
  const response = await tenantFetch(url, body
    ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)}
    : {cache: "no-store"});
  const result = await response.json() as {ok?: boolean; data?: Result; error?: string};
  if (response.status === 409) throw new Error("记录已变更，请按最新资料重新选择。");
  if (!response.ok || !result.ok || !result.data) throw new Error(result.error || "整理未完成，请重试。");
  return result.data;
}

async function eachPage(read: (cursor: string) => Promise<Result>, accept: (page: Result) => void) {
  let cursor = "";
  const seen = new Set<string>();
  do {
    if (seen.has(cursor)) throw new Error("分页读取中断，请重试。");
    seen.add(cursor);
    const page = await read(cursor);
    accept(page);
    cursor = page.nextCursor || "";
  } while (cursor);
}

export function RecruitmentIntakeReview({disabled, onRefresh, onSelect, candidates, positions, renderTrigger}: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<{merged: number; linked: number} | null>(null);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<Record<string, string>>({});

  async function refresh() {
    const pending = new Map<string, Item>();
    await eachPage(cursor => request(undefined, cursor), page => {
      for (const item of page.items || []) pending.set(item.candidateId, item);
    });
    setItems([...pending.values()]);
    setTargets({});
    setJobs({});
    await onRefresh();
  }

  async function run(action: () => Promise<void>) {
    if (disabled || busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "整理未完成，请重试。");
    } finally {
      try { await refresh(); } catch (e) { setError(previous => previous || (e instanceof Error ? e.message : "待核查记录读取失败。")); }
      setBusy(false);
    }
  }

  function start() {
    void run(async () => {
      setOpen(true);
      setItems([]);
      setCounts(null);
      const total = {merged: 0, linked: 0};
      await eachPage(cursor => request({action: "reconcile", ...(cursor ? {cursor} : {})}), page => {
        total.merged += page.merged || 0;
        total.linked += page.linked || 0;
      });
      setCounts(total);
    });
  }

  function decide(item: Item, action: Decision, targetCandidateId?: string) {
    void run(async () => {
      const data = await request({
        action, candidateId: item.candidateId, version: item.version,
        ...(action === "merge" ? {targetCandidateId: targetCandidateId || targets[item.candidateId]} : {}),
        ...(action === "link_position" ? {positionId: jobs[item.candidateId]} : {}),
      });
      if (data.candidateId) onSelect(data.candidateId);
    });
  }

  return <>
    {renderTrigger ? renderTrigger(start, disabled || busy) : <Button disabled={disabled || busy} onClick={start}>整理外部登记</Button>}
    <DialogPresence>{open && <ModalShell open className="ros-intake-review" title="整理外部登记" busy={busy} onClose={() => setOpen(false)}>
      {busy && <p role="status">正在整理登记记录…</p>}
      {error && <p role="alert">{error}</p>}
      {!busy && counts && <p role="status">已合并 {counts.merged} 条，已关联岗位 {counts.linked} 条，待核查 {items.length} 条。</p>}
      <div className="ros-intake-review__items">
        {items.map(item => {
          const matchOptions = item.matches.filter(match => match.canMerge !== false).map(match => {
            const candidate = candidates.find(c => c.id === match.candidateId);
            const detail = [match.currentTitle || candidate?.currentTitle, match.source || candidate?.source, match.reasons.join("、")].filter(Boolean).join(" · ");
            return {value: match.candidateId, label: match.name, detail};
          });
          const suggested = new Set(item.positions.map(p => p.id));
          const singleMatch = item.matches.length === 1 && matchOptions.length === 1 ? matchOptions[0] : null;
          const jobOptions = [...positions].sort((a, b) => Number(suggested.has(b.id)) - Number(suggested.has(a.id))).map(p =>
            ({value: p.id, label: p.title, detail: [p.businessUnit, p.department].filter(Boolean).join(" · ")}));
          return <article key={item.candidateId}>
            <h3>{item.name}</h3>
            <p>登记应聘 · {item.positionTitle || "未填写"}</p>
            {item.issue && <p>{item.issue}</p>}
            {item.matches.map(match => <p key={match.candidateId}>{[match.name, match.currentTitle, match.source, match.reasons.join("、")].filter(Boolean).join(' · ')}</p>)}
            {item.matches.length > 0 && <div className="ros-intake-review__decision">
              {singleMatch ? <Button disabled={busy || disabled} onClick={() => decide(item, "merge", singleMatch.value)}>合并到{singleMatch.label}</Button> : matchOptions.length > 0 && <>
                <ChoiceSelect aria-label={`${item.name}合并目标`} disabled={busy} placeholder="选择合并目标" value={targets[item.candidateId] || ""}
                  onValueChange={value => setTargets(current => ({...current, [item.candidateId]: value}))} options={matchOptions}/>
                <Button disabled={busy || disabled || !targets[item.candidateId]} onClick={() => decide(item, "merge")}>合并到所选档案</Button>
              </>}
              <Button disabled={busy || disabled} onClick={() => decide(item, "distinct")}>保留为不同人</Button>
            </div>}
            {item.canSelectPosition !== false && <div className="ros-intake-review__decision">
              <ChoiceSelect aria-label={`${item.name}应聘岗位`} disabled={busy} placeholder="选择应聘岗位" value={jobs[item.candidateId] || ""}
                onValueChange={value => setJobs(current => ({...current, [item.candidateId]: value}))} options={jobOptions}/>
              <Button disabled={busy || disabled || !jobs[item.candidateId]} onClick={() => decide(item, "link_position")}>关联岗位</Button>
              <Button disabled={busy || disabled} onClick={() => decide(item, "reserve")}>仅保留人才</Button>
            </div>}
          </article>;
        })}
      </div>
    </ModalShell>}</DialogPresence>
  </>;
}
