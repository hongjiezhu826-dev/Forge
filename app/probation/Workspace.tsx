"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Plus, Search } from "lucide-react";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { useSectionNavigation } from "../navigation/sectionNavigation";
import { DialogPresence } from "../components/ui/Dialog";
import { Button, IconButton } from "../components/ui/Button";
import { Pagination } from "../components/ui/Pagination";
import { Tabs, TabLink } from "../components/ui/Tabs";
import { useOverlayQueryParam } from "../../lib/client/useOverlayQueryParam";
import type { CaseList, CaseOptions, CaseSummary, CaseView, ProbationIntake } from "../../lib/probation/types";
import { ProbationRecycleBin } from "./CaseTrash";
import { CaseQueue, EmptyQueue, IntakeList, Overview, StageFilter } from "./CaseWorkbench";
import { CaseLedger, clearFilters, LedgerFilters, filterKeys } from "./CaseLedger";
import { assignee, CaseLink, detailLink, goalEntry, shanghaiToday, sortedTasks, type GoalIntent, type CaseTask } from "./CaseProgress";
import {intakeCandidates,type IntakeTarget} from "./intakeCandidates";
import { Detail } from "./Detail";
import { CreateCase } from "./CreateCase";
import { IntakeBatch } from "./IntakeBatch";
import { CaseResultDialog, ProbationDialog, type CaseResult } from "./CaseDialog";
import { stages, useResource } from "./shared";

const pageSize = 25;
const attentionLabels = { "": "全部", overdue: "逾期", incomplete: "待补数据", pending: "待启动", week: "本周到期" };
const tabLabels = { workbench: "工作台", hr: "HR 台账", department: "部门台账", mine: "与我相关" };

function updatedQuery(query: string, values: Record<string, string>) {
  const next = new URLSearchParams(query);
  next.delete("page");
  next.delete("employeeId");
  for (const [key, value] of Object.entries(values)) {
    if (value) next.set(key, value); else next.delete(key);
  }
  return next;
}

function viewChange(view: string): Record<string, string> {
  return view === "hr" ? { view,departmentId:"" } : { view, manager: "", department: "", departmentId:"", assignee: "" };
}

type WorkspaceDialog =
  | ({kind:"create";batch?:IntakeTarget[]} & IntakeTarget)
  | { kind: "result"; result: CaseResult; caseId?: string; goals?:ReturnType<typeof goalEntry>; remaining?:IntakeTarget[] }
  | { kind: "batch" | "search" };

export function Workspace({ initialQuery, initialCanCreate = false }: { initialQuery: string; initialCanCreate?: boolean }) {
  const requestedEmployee = new URLSearchParams(initialQuery).get("employeeId");
  const [query, setQuery] = useState(initialQuery);
  const [dialog, setDialog] = useState<WorkspaceDialog | null>(requestedEmployee ? {kind: "create", employeeId: requestedEmployee} : null);
  const { value: caseId, open: openProfile, close: closeProfile } = useOverlayQueryParam("caseId");
  const [caseEntry, setCaseEntry] = useState<{ id: string; task?: CaseTask; goals?: GoalIntent } | null>(null);
  const [recentCaseId, setRecentCaseId] = useState("");
  const recentTimerRef = useRef<number | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const params = new URLSearchParams(query);
  const requestedView = params.get("view");
  const view = requestedView === "team" || requestedView === "mine" || requestedView === "hr" || requestedView === "department" ? requestedView : "workbench";
  const tab = view === "team" ? "mine" : view;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const listParams = new URLSearchParams(params);
  listParams.set("view", view);
  listParams.set("overview", "1");
  listParams.set("pageSize", String(pageSize));
  const list = useResource<CaseList>("/api/probation/cases?" + listParams);
  const data = list.data;
  const canCreate = !list.error && ((data || list.lastData)?.canCreate ?? initialCanCreate);
  const canViewDepartment = (data ?? list.lastData)?.availableViews?.includes("department");
  const previousQuery = new URLSearchParams(list.lastUrl?.split("?")[1]);
  const sameView = previousQuery.get("view") === view;
  const displayed = data ?? (sameView && list.lastData?.cases.length ? list.lastData : undefined);
  const updating = !!displayed && !data;
  const showIntake = view === "hr" || view === "workbench";
  const readIntake = canCreate && (showIntake || dialog?.kind === "create" || dialog?.kind === "batch");
  const options = useResource<CaseOptions>(readIntake ? "/api/probation/options" : null);
  const prefile = useResource<{ items: ProbationIntake[] }>(canCreate && (view === "workbench" || dialog?.kind === "create")
    ? "/api/probation/intake-queue" : null);
  const prefileByEmployee = new Map(prefile.data?.items?.map(entry => [entry.employeeId, entry]));
  const intake = options.data ? intakeCandidates(options.data.employees).map(row => {
    const recruitmentIntake = prefileByEmployee.get(row.key);
    return recruitmentIntake ? { ...row, employeeId: recruitmentIntake.employeeId, recruitmentIntake } : row;
  }) : undefined;
  useEffect(() => {
    function restore() {
      if (window.location.pathname !== "/probation") return;
      const next = new URLSearchParams(window.location.search);
      const employeeId = next.get("employeeId");
      next.delete("caseId");
      setQuery(next.toString());
      setDialog(employeeId ? {kind: "create", employeeId} : null);
      setCaseEntry(null);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function change(values: Record<string, string>) {
    const next = updatedQuery(query, values);
    setQuery(next.toString());
    const href = "/probation" + (next.size ? "?" + next : "");
    if (values.view && values.view !== view) window.history.pushState(window.history.state, "", href);
    else window.history.replaceState(window.history.state, "", href);
    window.dispatchEvent(new Event("forge-workspace-view"));
  }
  function switchView(target: string) {
    if (target !== "workbench" && target !== "mine" && !(target === "department" && canViewDepartment) && !(target === "hr" && canCreate)) return;
    setDialog(null);
    change(viewChange(target));
  }
  useSectionNavigation("/probation", switchView);
  function refresh() { list.refresh(); options.refresh(); prefile.refresh(); }
  function open(next: WorkspaceDialog) {
    if (!dialog) trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(next);
  }
  function close() {
    setDialog(null);
    if (params.has("employeeId")) change({});
    requestAnimationFrame(() => {
      const node = trigger.current;
      const returnTo = node && node !== document.body && node.isConnected && !node.closest("[inert]") ? node : document.getElementById("pb-tab-" + tab);
      returnTo?.focus({ preventScroll: true });
    });
  }
  function onDeleted(record: CaseSummary) {
    closeProfile();
    if (data?.cases.some(row => row.id === record.id)) {
      const remaining = data.cases.filter(row => row.id !== record.id);
      list.setData({ ...data, cases: remaining, total: Math.max(0, data.total - 1) });
      if (!remaining.length && page > 1) change({ page: String(page - 1) });
    }
    refresh();
    setDialog({ kind: "result", result: { title: "档案已移入回收站", description: record.employeeName + "的试用期档案已移入回收站。",
      details: [["员工", record.employeeName], ["当前状态", "流程暂停"], ["恢复入口", "试用期管理 · 回收站"]] } });
  }
  function onCreated(receipt: CaseView) {
    const record = receipt.record;
    const next = sortedTasks(record, shanghaiToday())[0];
    setRecentCaseId(record.id);
    if (recentTimerRef.current !== null) window.clearTimeout(recentTimerRef.current);
    recentTimerRef.current = window.setTimeout(() => { setRecentCaseId(""); recentTimerRef.current = null; }, 4000);
    refresh();
    if (params.has("employeeId")) change({});
    setDialog({ kind: "result", caseId: record.id, goals:goalEntry(record,receipt.rights), remaining: dialog?.kind === "create" ? dialog.batch?.slice(1) : undefined,
      result: { title: "试用期档案已建立", description: "已为" + record.employeeName + "建立试用期档案。",
        details: [["负责主管", record.manager.name], ["试用到期", record.endsOn],
          ...(next ? [["下一步", next.title + " · " + assignee(record, next.assigneeId)] as [string, string]] : [])] } });
  }
  function startBatch(people: IntakeTarget[]) {
    if (people.length) setDialog({ kind:"create",...people[0],batch:people }); else close();
  }
  const today = shanghaiToday();
  const denied = view === "hr" && data && !canCreate;
  const overview = !list.error && displayed?.overview;
  const attention = ["1", "true"].includes(params.get("overdue") || "") ? "overdue" : params.get("attention") || "";
  const stageLabel = Object.entries(stages).find(([key]) => key === params.get("stage"))?.[1];
  const attentionLabel = Object.entries(attentionLabels).find(([key]) => key === attention)?.[1];
  const queueTitle = [stageLabel, attention && attentionLabel].filter(Boolean).join(" · ") || "优先处理";
  function filterAttention(key: string) {
    change({ overdue: key === "overdue" ? "1" : "", attention: key === "overdue" ? "" : key });
  }
  function openMetric(key: string) {
    if (key !== "intake") filterAttention(key);
    const target = document.getElementById(key === "intake" ? "pb-intake-list" : "pb-queue-heading");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }
  const hasFilters = filterKeys.some(key => params.has(key));
  function openCase(id: string, task?: CaseTask, goals?: GoalIntent) {
    setDialog(null);
    setCaseEntry({ id, task, goals });
    openProfile(id);
  }
  const results = list.error ? <p role="alert">{list.error} <Button onClick={list.refresh}>重新加载</Button></p>
    : !displayed ? <p role="status">正在读取试用期档案…</p>
    : <div className="pb-results" aria-busy={updating} inert={updating}>
      {displayed.cases.length ? view === "workbench"
        ? <CaseQueue rows={displayed.cases} query={query} today={today} attention={attention} highlightCaseId={recentCaseId} onOpen={openCase}/>
        : <CaseLedger rows={displayed.cases} query={query} today={today} onOpen={openCase}/>
        : view === "workbench" ? <EmptyQueue filtered={hasFilters}/>
        : <p className="pb-empty">{hasFilters ? "没有符合筛选条件的档案。" : tab === "mine" ? "暂无与本人相关的档案。如已进入试用期，请联系跟进 HR 核对建档情况。" : "当前范围内暂无试用期档案。"}</p>}
      {displayed.total > pageSize && <Pagination label="试用期档案分页" total={displayed.total}
        page={updating ? Number(previousQuery.get("page")) || 1 : page} pageCount={Math.ceil(displayed.total / pageSize)}
        disabled={updating} onPageChange={p => change({ page: String(p) })}/>}
    </div>;
  const entry = caseEntry?.id === caseId ? caseEntry : null;
  const target = entry && new URLSearchParams(detailLink(entry.id, "", entry.task, entry.goals).split("?")[1]);
  return <TalentPageShell className="pb-shell pb-workspace" module="probation"
    actions={canCreate && <div className="pb-actions">
      <ProbationRecycleBin onRestored={refresh}/>
      <Button variant="primary" aria-haspopup="dialog" onClick={() => open({kind: "create", employeeId: ""})}><Plus size={16}/>建立档案</Button>
    </div>}
    tabs={<Tabs className="ui-tabs--underline pb-tabs" label="试用期视图" value={tab} onValueChange={switchView}>
      {Object.entries(tabLabels).filter(([key]) => (key !== "hr" || canCreate) && (key !== "department" || canViewDepartment)).map(([key, label]) =>
        <TabLink key={key} value={key} id={"pb-tab-" + key} controls="pb-cases" localActivation prefetch={false}
          href={"/probation?" + updatedQuery(query, viewChange(key))}>{label}</TabLink>)}
    </Tabs>}>
    <div className="pb-stack" id="pb-cases" role="tabpanel" aria-labelledby={denied ? undefined : "pb-tab-" + tab}>
      {denied ? <p role="status">当前账号无权查看 HR 台账。</p> : <>
        {overview && <Overview summary={overview} intakeCount={showIntake ? intake?.length : overview.unfiled}
          canCreate={canCreate} attention={attention} onSelect={view === "workbench" ? openMetric : undefined}/>}
        {view === "hr" && options.error && <p role="alert">{options.error} <Button onClick={options.refresh}>重新读取建档名单</Button></p>}
        {updating && <span className="sr-only" role="status">正在更新列表…</span>}
        {view === "workbench" ? <>
          {overview && <StageFilter counts={overview.stages} overdueStages={overview.overdueStages} selected={params.get("stage") || ""} onSelect={stage => change({ stage })}/>}
          <div className={"pb-workbench-layout" + (canCreate ? " pb-with-intake" : "")}>
            <section className="pb-queue-panel" aria-labelledby="pb-queue-heading">
              <header className="pb-section-head"><div><h2 id="pb-queue-heading" tabIndex={-1}>{queueTitle}</h2></div>
                <div className="pb-quick-filters" role="group" aria-label="优先事项筛选">
                  {Object.entries(attentionLabels).map(([key, label]) => <Button key={key} type="button" aria-pressed={attention === key}
                    disabled={!displayed || !!list.error}
                    onClick={() => filterAttention(key)}>{label}</Button>)}
                  <IconButton size="small" className="pb-queue-search" label="查找在办档案" tooltip={false} disabled={!displayed || !!list.error} onClick={() => open({kind: "search"})}><Search size={14}/></IconButton>
                </div>
              </header>
              {hasFilters && <Button size="small" variant="quiet" className="pb-clear-filters" onClick={() => change(clearFilters)}>清除筛选</Button>}
              {results}
            </section>
            {canCreate && <IntakeList resource={options} employees={intake}
              recruitmentError={prefile.error} retryRecruitment={prefile.refresh}
              onCreate={p=>open({kind:"create",...p})} onBatch={() => open({kind: "batch"})}/>}
          </div>
        </> : <section className="pb-ledger" aria-label={view === "hr" ? "HR 台账" : view === "department" ? "部门台账" : "与我相关的档案"}>
          <LedgerFilters key={tab} view={view} query={query} managers={options.data?.managers} assignees={displayed?.assignees} managedDepartments={displayed?.managedDepartments}
            canViewTeam={!!data?.availableViews?.includes("team")} change={change}/>
          {results}
        </section>}
      </>}
    </div>
    <DialogPresence>{caseId ? <Detail key={caseId} id={caseId} backQuery={query} initialTab={target?.get("tab") || ""}
      goalIntent={entry?.goals || (target?.get("edit") === "goals" ? "edit" : undefined)}
      requestedVersion={target?.get("version") || undefined} modal={{ onClose: closeProfile, onChanged: refresh, onDeleted, task: entry?.task }}/>
    : denied || list.error ? null
      : dialog?.kind === "create" && canCreate ? <CreateCase key={dialog.employeeId} initialEmployeeId={dialog.employeeId} options={options}
        recruitmentIntake={dialog.recruitmentIntake ?? prefileByEmployee.get(dialog.employeeId)}
        onCreated={onCreated} onClose={close} batch={dialog.batch && { remaining: dialog.batch.length, onSkip: () => startBatch(dialog.batch!.slice(1)) }}/>
      : dialog?.kind === "batch" && canCreate ? <IntakeBatch rows={intake || []} loading={!intake} error={options.error} retry={refresh} onBatch={startBatch} onClose={close}/>
      : dialog?.kind === "result" ? <CaseResultDialog result={dialog.result} onClose={close} actions={<>
        {dialog.caseId && dialog.goals && <CaseLink id={dialog.caseId} query={query} task={dialog.goals.task} goals={dialog.goals.intent}
          className="pb-result-link" onOpen={openCase}>{dialog.goals.label} <ArrowRight size={14}/></CaseLink>}
        {!!dialog.remaining?.length && canCreate && <Button variant="primary" onClick={() => startBatch(dialog.remaining!)}>继续下一人</Button>}
      </>}/>
      : dialog?.kind === "search" ? <ProbationDialog title="查找在办档案" onClose={close}
        secondary={<Button onClick={close}>取消</Button>} primary={<Button variant="primary" type="submit" form="pb-search-form">查询</Button>}>
        <form className="pb-card pb-form" id="pb-search-form" onSubmit={event => {
          event.preventDefault(); change({search: String(new FormData(event.currentTarget).get("search") || "").trim()}); setDialog(null);
        }}><label>员工姓名、工号、岗位或部门<input type="search" name="search" defaultValue={params.get("search") || ""}/></label></form>
      </ProbationDialog> : null}</DialogPresence>
  </TalentPageShell>;
}
