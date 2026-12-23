"use client";

import { ArrowRight, ChevronRight, Columns3, List, Plus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { tenantStorageKey } from "../../lib/client/tenantStorage";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Disclosure } from "../components/ui/Disclosure";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SectionHeader } from "../components/ui/SectionHeader";
import { StatusTag, type StatusTagProps } from "../components/ui/StatusTag";
import { Tabs, Tab } from "../components/ui/Tabs";
import { type ApplicationNextAction } from "./applicationNextAction";
import { activeRecruitmentApplications } from "./positionActivity";
import { timestampMs } from "./recruitmentTime";
import type { ApplicationStage, RecruitmentWorkspace } from "./recruitmentTypes";
import "./candidate-workflow.css";

type Stage = { id: ApplicationStage; label: string };
const stageDetails: Partial<Record<ApplicationStage, { short: string; mobile: string; hint: string; tone: StatusTagProps["status"] }>> = {
  screening: { short: "简历筛选", mobile: "初筛", hint: "初筛与沟通", tone: "neutral" },
  interview: { short: "面试中", mobile: "面试", hint: "排期与反馈", tone: "info" },
  interview_passed: { short: "面试通过", mobile: "通过", hint: "录用安排", tone: "success" },
  offer: { short: "录用通知", mobile: "录用", hint: "发送与答复", tone: "warning" },
  accepted: { short: "待入职", mobile: "待入职", hint: "核对到岗", tone: "success" },
};

type Filters = { query: string; position: string; stage: string; view?: "board" | "list" };
const emptyFilters: Filters = { query: "", position: "", stage: "" };

function savedFilters(scope: string): Filters {
  if (typeof window === "undefined") return emptyFilters;
  const saved = window.history.state?.recruitmentCandidateFilters;
  const stage = (id: unknown) => typeof id === "string" && Object.hasOwn(stageDetails, id) ? id : "";
  if (saved?.scope !== scope) return {...emptyFilters, stage: stage(new URLSearchParams(window.location.search).get("stage"))};
  return {
    query: typeof saved.query === "string" ? saved.query : "",
    position: typeof saved.position === "string" ? saved.position : "",
    stage: stage(saved.stage),
    view: saved.view === "list" || saved.view === "board" ? saved.view : undefined,
  };
}

function rememberFilters(scope: string, filters: Filters) {
  const url = new URL(window.location.href);
  if (url.searchParams.has("stage")) {
    if (filters.stage) url.searchParams.set("stage", filters.stage);
    else url.searchParams.delete("stage");
  }
  window.history.replaceState({ ...window.history.state, recruitmentCandidateFilters: { scope, ...filters } }, "", url);
}

const mobileQuery = "(max-width: 767px)";
function subscribeToViewport(notify: () => void) {
  const media = window.matchMedia?.(mobileQuery);
  media?.addEventListener?.("change", notify);
  return () => media?.removeEventListener?.("change", notify);
}
const mobileViewport = () => window.matchMedia?.(mobileQuery).matches ?? false;
const desktopViewport = () => false;

function stageAge(enteredAt: string, asOf: number) {
  const entered = timestampMs(enteredAt);
  if (!Number.isFinite(entered) || !Number.isFinite(asOf) || entered > asOf) return "时间待确认";
  const hours = Math.floor((asOf - entered) / 3_600_000);
  if (hours < 1) return "不足 1 小时";
  return hours < 24 ? `停留 ${hours} 小时` : `停留 ${Math.floor(hours / 24)} 天`;
}

function pipelineRecords(workspace: RecruitmentWorkspace, actions: Map<string, ApplicationNextAction>) {
  const people = new Map(workspace.people.map(person => [person.username.toLowerCase(), person.displayName || person.username]));
  const candidates = new Map(workspace.candidates.map(person => [person.id, person]));
  const requisitions = new Map(workspace.requisitions.map(item => [item.id, item]));
  const jobs = new Map(workspace.jobs.map(item => [item.id, item]));
  const jobsByRequisition = new Map(workspace.jobs.map(item => [item.requisitionId, item]));
  const positions = new Map(workspace.positions.map(item => [item.id, item]));
  const asOf = timestampMs(workspace.generatedAt);
  return activeRecruitmentApplications(workspace).map(app => {
    const person = candidates.get(app.candidateId)!;
    const job = jobs.get(app.jobId || "") || jobsByRequisition.get(app.requisitionId);
    const requisition = requisitions.get(app.requisitionId || job?.requisitionId || "");
    const positionId = app.positionId || requisition?.positionId;
    const position = positions.get(positionId || "");
    const positionKey = positionId || (requisition ? "requisition:" + requisition.id : job ? "job:" + job.id : "unlinked");
    const title = position?.title || requisition?.title || job?.title || "岗位待确认";
    const organization = [position?.businessUnit || requisition?.businessUnit || job?.businessUnit, position?.department || requisition?.department || job?.department].filter(Boolean).join(" · ");
    const owner = people.get(app.ownerUsername.toLowerCase()) || app.ownerUsername || "待分配";
    const next = actions.get(app.id);
    const aging = asOf - timestampMs(app.stageEnteredAt) >= 7 * 86_400_000;
    const pendingReview = person.status === "pending_review";
    return {
      id: app.id, stage: app.stage === "new" ? "screening" as const : app.stage, name: person.name, owner, title, organization, positionKey, next, aging, pendingReview,
      fact: next?.fact || "查看简历与阶段记录", age: stageAge(app.stageEnteredAt, asOf),
      search: [person.name, person.phone, person.currentTitle, title, organization, owner, app.ownerUsername].filter(Boolean).join(" ").toLowerCase(),
    };
  });
}

type PipelineRecord = ReturnType<typeof pipelineRecords>[number];
type RecordControls = {
  selectedId: string; busy: boolean;
  onSelect: (id: string, source?: HTMLElement) => void;
  onOpenAction: (action: ApplicationNextAction) => void;
};

function RecordAction({ row, busy, onOpenAction, onSelect }: { row: PipelineRecord } & Omit<RecordControls, "selectedId">) {
  const next = row.next;
  return <Button className="rcp-next-action" size="small" variant="quiet" disabled={busy}
    onClick={event => next?.label ? onOpenAction(next) : onSelect(row.id, event.currentTarget)}>
    {next?.label || "查看流程"}<ArrowRight aria-hidden="true" size={14} />
  </Button>;
}

function CandidateCard({ row, ...controls }: { row: PipelineRecord } & RecordControls) {
  const label = row.title + " · " + row.name;
  return <article className="rcp-card" aria-label={label}>
    <Button className="rcp-person" variant="quiet" aria-label={label} aria-pressed={row.id === controls.selectedId}
      onClick={event => controls.onSelect(row.id, event.currentTarget)}>
      <PersonAvatar name={row.name} size="md" />
      <span className="rcp-person-copy"><b title={row.name}>{row.name}</b>
        <small title={[row.title, row.organization].filter(Boolean).join(" · ")}>{row.title}</small>
      </span>
      <ChevronRight aria-hidden="true" size={15} />
    </Button>
    <div className="rcp-tags">
      <StatusTag status={row.aging ? "warning" : "neutral"}>{row.age}</StatusTag>
      {row.pendingReview && <StatusTag>待确认入库</StatusTag>}
    </div>
    <div className="rcp-next"><b title={row.fact}>{row.fact}</b></div>
    <footer className="rcp-card-foot">
      <span className="rcp-owner" title={"经办人 " + row.owner}><PersonAvatar name={row.owner} size="xs" /><span>{row.owner}</span></span>
      <RecordAction row={row} {...controls} />
    </footer>
  </article>;
}

export function CandidateWorkflow({ workspace, stages, nextActions, onCreate, ...controls }: {
  workspace: RecruitmentWorkspace; stages: Stage[]; nextActions: Map<string, ApplicationNextAction>; onCreate: () => void;
} & RecordControls) {
  const scope = tenantStorageKey("recruitment-candidates:" + workspace.username);
  const [entry, setEntry] = useState(() => ({scope, filters: savedFilters(scope)}));
  const filters = entry.scope === scope ? entry.filters : savedFilters(scope);
  const compact = useSyncExternalStore(subscribeToViewport, mobileViewport, desktopViewport);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 1058));
    observer.observe(workspaceRef.current!);
    return () => observer.disconnect();
  }, []);
  const view = filters.view ?? (narrow && !compact ? "list" : "board");
  const mobileBoard = compact && view === "board";
  const resultsId = useId();
  useEffect(() => {
    const restore = () => {
      const filters = savedFilters(scope);
      setEntry({scope, filters});
      if (filters.stage && window.history.state?.recruitmentCandidateFilters?.scope !== scope) rememberFilters(scope, filters);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [scope]);
  function updateFilters(patch: Partial<Filters>) {
    const updated = { ...filters, ...patch };
    setEntry({scope, filters: updated});
    rememberFilters(scope, updated);
  }
  const records = useMemo(() => pipelineRecords(workspace, nextActions), [workspace, nextActions]);
  const positions = useMemo(() => {
    const options = new Map<string, {value: string; label: string; detail: string}>();
    for (const row of records) options.set(row.positionKey, {value: row.positionKey, label: row.title, detail: row.organization});
    return [{ value: "", label: "全部岗位" }, ...[...options.values()].sort((a, b) => a.label.localeCompare(b.label, "zh-CN"))];
  }, [records]);
  const query = filters.query.trim().toLowerCase();
  const matching = records.filter(row => (!filters.position || row.positionKey === filters.position) && row.search.includes(query));
  const counts = new Map(stages.map(stage => [stage.id, matching.filter(row => row.stage === stage.id).length]));
  const mobileStage = filters.stage || stages.find(stage => counts.get(stage.id))?.id || stages[0].id;
  const stageFilter = mobileBoard ? mobileStage : filters.stage;
  const rows = matching.filter(row => !stageFilter || row.stage === stageFilter);
  const shownStages = stages.filter(stage => !stageFilter || stage.id === stageFilter);
  const stageLabels = new Map(stages.map(stage => [stage.id, stage.label]));
  const hasFilters = Boolean(query || filters.position || filters.stage);
  return <div ref={workspaceRef} className="rcp-workspace">
    <SectionHeader className="ros-page-title" title="候选人流程" actions={<div className="ros-title-actions">
      <Button icon={<Plus size={16} />} variant="primary" disabled={workspace.readOnly || controls.busy} onClick={onCreate}>新建应聘申请</Button>
    </div>} />
    <div className="rcp-toolbar">
      <div className="rcp-search ros-pipeline-search ui-search-field" role="search" aria-label="候选人申请搜索">
        <Search aria-hidden="true" size={17} /><input type="search" aria-label="搜索候选人" placeholder="搜索姓名、电话、岗位或经办人" value={filters.query} onChange={event => updateFilters({ query: event.target.value })} />
        <small aria-live="polite">{rows.length} 条</small>
        {hasFilters && <Button className="rcp-clear" variant="quiet" size="small" onClick={() => updateFilters({ query: "", position: "", stage: "" })}>清除筛选</Button>}
      </div>
      <div className="rcp-filters">
        <ChoiceSelect compact aria-label="筛选岗位" value={filters.position} options={positions} placeholder="选择岗位" onValueChange={position => updateFilters({ position })} />
        {!mobileBoard && <ChoiceSelect compact aria-label="筛选阶段" value={filters.stage} options={[{value: "", label: "全部阶段"}, ...stages.map(stage => ({value: stage.id, label: stageDetails[stage.id]?.short || stage.label}))]} placeholder="选择阶段" onValueChange={stage => updateFilters({stage})} />}
      </div>
      <Tabs className="rcp-view-switch" label="候选人视图" value={view} onValueChange={value => updateFilters({ view: value === "list" ? "list" : "board" })} contentTransition={false}>
        <Tab controls={resultsId} value="board" icon={<Columns3 size={14} />}>看板</Tab><Tab controls={resultsId} value="list" icon={<List size={15} />}>列表</Tab>
      </Tabs>
    </div>
    {mobileBoard && <Tabs className="rcp-stage-tabs" label="选择候选人阶段" value={mobileStage}
      onValueChange={stage => updateFilters({stage})} contentTransition={false}>
      {stages.map(stage => <Tab key={stage.id} value={stage.id} controls={resultsId} aria-label={stage.label + " " + counts.get(stage.id)}>
        <span>{stageDetails[stage.id]?.mobile || stage.label}</span><b>{counts.get(stage.id)}</b>
      </Tab>)}
    </Tabs>}
    <div id={resultsId}>
      {view === "board" ? <div className="rcp-board" data-single={shownStages.length === 1 || undefined}>
        {shownStages.map(stage => {
          const items = rows.filter(row => row.stage === stage.id);
          return <Disclosure className={"rcp-lane rcp-lane-" + stage.id} key={stage.id} defaultExpanded
            label={<span className="rcp-lane-title"><b>{stage.label}</b><em>{items.length}</em><small>{stageDetails[stage.id]?.hint}</small></span>}>
            <div className="rcp-lane-records">{items.length ? items.map(row => <CandidateCard key={row.id} row={row} {...controls} />)
              : <p className="rcp-empty">{hasFilters ? "当前筛选下没有匹配申请" : "此阶段暂无申请"}</p>}</div>
          </Disclosure>;
        })}
      </div> : <div className="rcp-table-wrap"><table className="rcp-table" aria-label="候选人申请列表">
        <thead><tr>{["候选人", "应聘岗位", "当前阶段", "经办人", "阶段停留", "下一步", "操作"].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td data-label="候选人"><Button variant="quiet" className="rcp-table-person" aria-label={row.title + " · " + row.name} onClick={event => controls.onSelect(row.id, event.currentTarget)}><PersonAvatar name={row.name} size="sm" />{row.name}<ChevronRight size={14} aria-hidden="true" /></Button></td>
          <td data-label="应聘岗位"><strong title={row.title}>{row.title}</strong>{row.organization && <small title={row.organization}>{row.organization}</small>}</td>
          <td data-label="当前阶段"><StatusTag status={stageDetails[row.stage]?.tone}>{stageDetails[row.stage]?.short || stageLabels.get(row.stage)}</StatusTag></td>
          <td data-label="经办人">{row.owner}</td>
          <td data-label="阶段停留" data-aging={row.aging || undefined}>{row.age}</td>
          <td data-label="下一步">{row.fact}</td>
          <td data-label="操作"><RecordAction row={row} {...controls} /></td>
        </tr>)}</tbody>
      </table>{!rows.length && <p className="rcp-empty">{hasFilters ? "当前筛选下没有匹配申请" : "暂无进行中的应聘申请"}</p>}</div>}
    </div>
  </div>;
}
