import { useEffect, useRef, useState } from "react";
import { ArrowRight, Filter, Search } from "lucide-react";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DataTable } from "../components/ui/DataTable";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import type { CaseList, CaseOptions, Person } from "../../lib/probation/types";
import { DialogPresence } from "../components/ui/Dialog";
import { ProbationDialog } from "./CaseDialog";
import { assignee, CaseLink, daysFromToday, deadlineTone, GoalLink, goalsLabel, type OpenCase, sortedTasks, StageTrack } from "./CaseProgress";
import { currentStage, Field, localDate, personLabel, stages, value } from "./shared";

export const filterKeys = ["search", "stage", "assignee", "department", "departmentId", "manager", "from", "to", "overdue", "attention"];
export const clearFilters = Object.fromEntries(filterKeys.map(key => [key, ""]));
const advancedKeys = ["department", "manager", "from", "to", "overdue", "attention"];

export function LedgerFilters({ view, query, managers, assignees, managedDepartments, canViewTeam, change }: {
  view: string;
  query: string;
  managers?: CaseOptions["managers"];
  assignees?: Person[];
  managedDepartments?: CaseList["managedDepartments"];
  canViewTeam: boolean;
  change: (values: Record<string, string>) => void;
}) {
  const params = new URLSearchParams(query);
  const selected = (key: string) => params.get(key) || "";
  const [advanced, setAdvanced] = useState(false);
  const [invalidDates, setInvalidDates] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const selectedSearch = selected("search");
  const advancedCount = advancedKeys.filter(key => params.has(key)).length;
  useEffect(() => {
    if (search.current && search.current.value.trim() !== selectedSearch) search.current.value = selectedSearch;
  }, [selectedSearch]);
  const apply = (values: Record<string, string>) => change({ search: search.current?.value.trim() || "", ...values });
  return <div className="pb-ledger-filters">
    <form className="pb-filter-main" onSubmit={event => { event.preventDefault(); apply({}); }}>
      <div className="pb-search-control"><IconButton type="submit" label="筛选" tooltip={false}><Search size={16}/></IconButton>
        <input type="search" name="search" ref={search} defaultValue={selectedSearch} aria-label="员工姓名、工号或岗位" placeholder="姓名、工号或岗位"
          onChange={event => { if (!event.target.value && selectedSearch) apply({ search: "" }); }}/>
      </div>
      <ChoiceSelect compact name="stage" aria-label="按办理阶段筛选" placeholder="全部阶段" value={selected("stage")} onValueChange={next => apply({ stage: next })} options={[
        { value: "", label: "全部阶段" },
        ...Object.entries(stages).map(([key, label]) => ({ value: key, label })),
      ]} />
      {view==="department" && managedDepartments && <ChoiceSelect compact name="departmentId" aria-label="按所管部门筛选" placeholder="全部所管部门" value={selected("departmentId")}
        onValueChange={next => apply({ departmentId: next, department: "", assignee: "" })} options={[
          { value: "", label: "全部所管部门" },
          ...managedDepartments.map(d => ({ value: d.id, label: `${d.centerName} / ${d.name}` })),
        ]} />}
      <ChoiceSelect compact searchable searchPlaceholder="搜索经办人" name="assignee" aria-label="按经办人筛选" placeholder="全部经办人" value={selected("assignee")} onValueChange={next => apply({ assignee: next })} options={[
        { value: "", label: "全部经办人" },
        ...(selected("assignee") && !assignees?.some(p => p.id === selected("assignee")) ? [{ value: selected("assignee"), label: assignees ? "经办人已不可选，请重新选择" : "正在读取经办人" }] : []),
        ...(assignees?.map(person => ({ value: person.id, label: personLabel(person, false) })) ?? []),
      ]} />
      {(view === "team" || (view === "mine" && canViewTeam)) && <ChoiceSelect compact aria-label="关联范围" value={view}
        onValueChange={next => apply({ view: next, assignee: "" })} options={[
          { value: "mine", label: "全部关联档案" },
          { value: "team", label: "我负责的员工" },
        ]} />}
      <Button onClick={() => { setAdvanced(true); setInvalidDates(false); }}><Filter size={14}/>高级筛选{advancedCount > 0 && " (" + advancedCount + ")"}</Button>
      {filterKeys.some(key => params.has(key)) && <Button variant="quiet" onClick={() => { if (search.current) search.current.value = ""; change(clearFilters); }}>清除筛选</Button>}
    </form>
    <DialogPresence>{advanced && <ProbationDialog title="高级筛选条件" onClose={() => setAdvanced(false)}
      secondary={<Button onClick={() => setAdvanced(false)}>取消</Button>} primary={<Button variant="primary" type="submit" form="pb-advanced-filter">应用筛选</Button>}>
      <form id="pb-advanced-filter" className="pb-card pb-form pb-advanced-fields" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const values = Object.fromEntries(advancedKeys.map(key => [key, value(form, key)]));
        if (values.from && values.to && values.from > values.to) {
          setInvalidDates(true);
          event.currentTarget.querySelector<HTMLInputElement>('input[name="to"]')?.closest(".ui-date-input")?.querySelector("button")?.focus();
          return;
        }
        apply(values); setAdvanced(false);
      }}>
        <Field label="部门名称" name="department" defaultValue={selected("department")} required={false}/>
        {view === "hr" && <label>负责主管<ChoiceSelect searchable searchPlaceholder="搜索姓名或账号" aria-label="负责主管" name="manager" defaultValue={selected("manager")} placeholder="全部主管" options={[
          { value: "", label: "全部主管" },
          ...(managers?.map(person => ({ value: person.id, label: personLabel(person) })) ?? []),
        ]} /></label>}
        <Field label="到期日自" type="date" name="from" required={false} defaultValue={selected("from")}/>
        <Field label="到期日至" type="date" name="to" required={false} defaultValue={selected("to")}/>
        <label>办理提示<ChoiceSelect aria-label="办理提示" name="attention" defaultValue={selected("attention")} placeholder="全部" options={[
          { value: "", label: "全部" },
          { value: "incomplete", label: "待补数据" },
          { value: "pending", label: "待启动" },
          { value: "week", label: "本周到期" },
          { value: "ending", label: "7 天内试用到期" },
        ]} /></label>
        <label className="pb-check"><input type="checkbox" name="overdue" value="1" defaultChecked={["1", "true"].includes(selected("overdue"))}/>仅看逾期</label>
        {invalidDates && <p role="alert">到期日的结束日期须晚于或等于开始日期。</p>}
      </form>
    </ProbationDialog>}</DialogPresence>
  </div>;
}

export function CaseLedger({ rows, query, today, onOpen }: {
  rows: CaseList["cases"];
  query: string;
  today: string;
  onOpen: OpenCase;
}) {
  const owner = new URLSearchParams(query).get("assignee");
  const entries = rows.map(row => {
    const tasks = sortedTasks(row, today);
    const first = tasks.find(task => task.assigneeId === owner) || tasks[0];
    return { row, tasks, first, name: first && assignee(row, first.assigneeId), remaining: row.endsOn ? daysFromToday(row.endsOn, today) : null };
  });
  return <DataTable caption={<span className="sr-only">试用期档案</span>} className="pb-table" mobileLayout="card-stack"
    rows={entries} getRowKey={({ row }) => row.id} columns={[
      { key: "employee", header: "员工 / 岗位", render: ({ row }) => <div className="pb-person-cell"><PersonAvatar name={row.employeeName} size="sm" />
          <div><CaseLink id={row.id} query={query} onOpen={onOpen}>{row.employeeName}</CaseLink>
          <small>{[row.position, row.department].filter(Boolean).join(" · ")}</small></div></div> },
      { key: "stage", header: "阶段进度", render: ({ row }) => <div><small>{stages[currentStage(row.stage)]}</small><StageTrack stage={row.stage}/></div> },
      { key: "ends", header: "试用到期", render: ({ row, remaining }) => <div><time dateTime={row.endsOn || undefined} title={localDate(row.endsOn)}>{row.endsOn || "待补日期"}</time>
        {remaining !== null && row.stage !== "archived" && <small className="pb-due" data-tone={deadlineTone(remaining)}>
          {remaining < 0 ? "已到期 " + Math.abs(remaining) + " 天" : remaining === 0 ? "今天到期" : "剩余 " + remaining + " 天"}</small>}</div> },
      { key: "task", header: "当前事项", render: ({ row, first, tasks }) => first ? <div><CaseLink id={row.id} query={query} task={first} onOpen={onOpen}>{first.title}</CaseLink>
        <small>{first.dueOn ? "截止 " + first.dueOn : "截止日期待核对"}{tasks.length > 1 && " · 另有 " + (tasks.length - 1) + " 项"}</small></div>
        : row.stage === "archived" ? "已办结" : "暂无待办" },
      { key: "goals", header: "目标进展", render: ({ row }) => goalsLabel(row) },
      { key: "owner", header: "经办人", render: ({ name }) => name ? <span className="pb-owner"><PersonAvatar name={name} size="xs" />{name}</span> : "—" },
      { key: "actions", header: <span className="sr-only">操作</span>, render: ({ row }) => <div className="pb-ledger-actions"><GoalLink row={row} query={query} onOpen={onOpen}/>
          <CaseLink id={row.id} query={query} onOpen={onOpen} label={"查看" + row.employeeName + "的档案"} className="pb-profile-link">
          查看档案 <ArrowRight size={13}/></CaseLink></div> },
    ]} />;
}
