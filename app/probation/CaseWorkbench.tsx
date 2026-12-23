import { useState } from "react";
import { ArrowRight, Building2, CalendarDays, Check, Clock3, FileText, TriangleAlert, UserRound } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { Button } from "../components/ui/Button";
import { CardButton } from "../components/ui/CardButton";
import { useSiteMotion } from "../components/ui/Motion";
import { HoverTrackList, OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";
import { Pagination } from "../components/ui/Pagination";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import type { CaseList, CaseOptions, CaseOverview } from "../../lib/probation/types";
import { currentStage, stages, type useResource } from "./shared";
import { assignee, CaseLink, casePriority, goalEntry, goalsLabel, type OpenCase, sortedTasks, stageOrder, StageTrack, taskAction, TaskDeadline } from "./CaseProgress";
import { DialogPresence } from "../components/ui/Dialog";
import { ProbationDialog } from "./CaseDialog";
import type {IntakeRow,IntakeTarget} from "./intakeCandidates";

export function Overview({ summary, intakeCount, canCreate, attention, onSelect }: {
  summary: CaseOverview; intakeCount?: number; canCreate: boolean;
  attention?: string;
  onSelect?: (key: string) => void;
}) {
  const metrics = [
    { key: "intake", label: "待建档试用员工", count: canCreate ? intakeCount : undefined, unit: "人",
      hint: canCreate ? "" : "由 HR 管理", Icon: UserRound },
    { key: "overdue", label: "逾期事项", count: summary.overdueTasks, unit: "项", hint: "", Icon: TriangleAlert, tone: "overdue" },
    { key: "incomplete", label: "数据待补", count: summary.missingItems, unit: "项", hint: <>待核对<wbr/><span>收件人</span>或日期</>, Icon: FileText },
    { key: "week", label: "本周到期", count: summary.endingThisWeek, unit: "人", hint: "", Icon: CalendarDays, tone: "soon" },
  ];
  const wideCounts = metrics.some(({ count }) => count !== undefined && count >= 10_000);
  return <dl className="pb-metrics ui-kpi-strip" aria-label="试用期关键指标" data-wide-counts={wideCounts || undefined}>
    {metrics.map(({ key, label, count, unit, hint, Icon, tone }, index) => <SpotlightCard key={label} className="pb-metric-shell" staggerIndex={index}>
      <div data-tone={count ? tone : undefined}>
        <dt><span><Icon size={14} aria-hidden="true"/>{label}</span>
          {onSelect && count !== undefined && (key !== "intake" || canCreate) &&
            <CardButton type="button" className="pb-metric-hit" aria-label={label + " " + count + " " + unit}
              aria-pressed={key === "intake" ? undefined : key === attention}
              onClick={() => onSelect(key === attention ? "" : key)} />}
        </dt>
        <dd>{count !== undefined ? <OdometerNumber value={count} /> : "—"}{count !== undefined && <small>{unit}</small>}</dd>
        {hint && <dd className="pb-metric-note">{hint}</dd>}
      </div>
    </SpotlightCard>)}
  </dl>;
}

export function StageFilter({ counts, overdueStages, selected, onSelect }: { counts: CaseOverview["stages"]; overdueStages?: CaseOverview["stages"]; selected: string; onSelect: (stage: string) => void }) {
  return <div className="pb-stage-filter" role="group" aria-label="试用期阶段分布">
    {stageOrder.map(stage => <CardButton key={stage} type="button" aria-pressed={selected === stage}
      data-emphasis={!!overdueStages?.[stage] || undefined} onClick={() => onSelect(selected === stage ? "" : stage)}>
      <span>{stages[stage]}</span><strong>{counts[stage] || 0}</strong>
      {!!overdueStages?.[stage] && <small>逾期 {overdueStages[stage]} 项</small>}
    </CardButton>)}
  </div>;
}

export function CaseQueue({ rows, query, today, onOpen, attention, highlightCaseId }: { rows: CaseList["cases"]; query: string; today: string; onOpen: OpenCase; attention: string; highlightCaseId?: string }) {
  const { reducedMotion } = useSiteMotion();
  return <HoverTrackList className="pb-queue" itemSelector="article.pb-queue-row">{rows.map(row => {
    const tasks = sortedTasks(row, today);
    const task = (attention === "incomplete" && tasks.find(item => !item.dueOn)) || tasks[0];
    const risk = casePriority(row, today);
    const action = task && (taskAction(task.key, row.rights) || "查看进度");
    const goal = goalEntry(row, row.rights);
    const isFresh = Boolean(highlightCaseId && row.id === highlightCaseId);
    return <m.article
      key={row.id}
      className="pb-queue-row"
      data-tone={risk.tone}
      data-just-created={isFresh || undefined}
      initial={isFresh && !reducedMotion ? { opacity: 0, y: -14, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={FORGE_SPRINGS.vivid}
    >
      <div className="pb-queue-main">
        <div className="pb-task-heading"><PersonAvatar name={row.employeeName} size="sm" /><h3><CaseLink id={row.id} query={query} onOpen={onOpen} label={"查看" + row.employeeName + "的档案"}>
          {row.employeeName}{row.position && " · " + row.position}
        </CaseLink></h3><span className="pb-risk" data-tone={risk.tone}>{risk.label}</span><span className="pb-stage-label">{stages[currentStage(row.stage)]}</span></div>
        <p>{risk.note}</p>
        <div className="pb-task-meta"><span><Clock3/>当前事项　{task?.title || (row.stage === "archived" ? "已办结" : "暂无待办")}</span>
          {task && <span><UserRound/>经办人　{assignee(row, task.assigneeId)}</span>}
          <span><FileText/>目标　{goalsLabel(row)}</span>
          {(row.department || row.employeeNo) && <span><Building2/>{[row.department, row.employeeNo && "工号 " + row.employeeNo].filter(Boolean).join(" · ")}</span>}</div>
        <StageTrack stage={row.stage} overdue={risk.tone === "high"}/>
      </div>
      <div className="pb-task-actions">{task && <TaskDeadline task={task} today={today} compact/>}
        {task && action && task.key !== "goals" && !(task.key.startsWith("confirm-") && row.rights.employee)
          && !(row.stage === "goals" && goal.intent === "edit" && !row.activeVersion)
          ? <CaseLink id={row.id} query={query} task={task} onOpen={onOpen} className="pb-task-link"
            label={action + " · " + row.employeeName + " · " + task.title}>{action}<ArrowRight size={15} aria-hidden="true"/></CaseLink>
          : <CaseLink id={row.id} query={query} task={goal.task} goals={goal.intent} onOpen={onOpen} className="pb-task-link"
            label={goal.label + " · " + row.employeeName}>{goal.label}<ArrowRight size={15} aria-hidden="true"/></CaseLink>}
      </div>
    </m.article>;
  })}</HoverTrackList>;
}

export function EmptyQueue({ filtered }: { filtered: boolean }) {
  return <div className="pb-empty-state"><Check size={22} aria-hidden="true"/>
    <h3>{filtered ? "该筛选下没有待处理事项" : "当前范围内暂无在办档案"}</h3>
    {filtered && <p>没有符合筛选条件的档案。</p>}
  </div>;
}

function IntakeRows({ employees, onCreate, full = false }: { employees: IntakeRow[]; onCreate: (person:IntakeTarget) => void; full?: boolean }) {
  const { reducedMotion } = useSiteMotion();
  return <HoverTrackList itemSelector="li"><ul><AnimatePresence initial={false}>{employees.map(employee => <m.li
    key={employee.key}
    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    exit={reducedMotion ? undefined : { opacity: 0, x: -22, scale: 0.97 }}
    transition={FORGE_SPRINGS.vivid}
  >
    <div className="pb-person-cell"><PersonAvatar name={employee.name} size="sm" /><div><strong>{employee.name}</strong>
      <small>{[employee.department, full && employee.position, !full && employee.employeeNo, employee.employeeUserId ? "已关联账号" : "待关联账号"].filter(Boolean).join(" · ")}</small>
      {employee.recruitmentIntake && <small>预计转正 {employee.recruitmentIntake.suggestedEndsOn} · {employee.recruitmentIntake.evidenceCount} 条招聘摘要</small>}
      {full && <small>{employee.employeeNo}　{employee.hireDate ? "入职 " + employee.hireDate : "入职日期待核对"}</small>}</div></div>
    <Button type="button" className="pb-intake-link" aria-label={"为" + employee.name + "建档"} onClick={() => onCreate(employee)}>{employee.recruitmentIntake ? "一键建档" : "建档"} <ArrowRight size={13}/></Button>
  </m.li>)}</AnimatePresence></ul></HoverTrackList>;
}

export function IntakeList({ resource, employees, recruitmentError, retryRecruitment, onCreate, onBatch }: {
  resource: ReturnType<typeof useResource<CaseOptions>>;
  employees:IntakeRow[] | undefined; onCreate: (person:IntakeTarget) => void;
  recruitmentError?: string; retryRecruitment: () => void;
  onBatch: () => void;
}) {
  const [listView, setListView] = useState<"closed" | "open" | "create">("closed");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const sorted = employees || [];
  const term = search.trim().toLocaleLowerCase();
  const matches = sorted.filter(p => [p.name, p.employeeNo, p.department, p.position].some(v => v?.toLocaleLowerCase().includes(term)));
  const pageCount = Math.max(1, Math.ceil(matches.length / 10));
  const current = Math.min(page, pageCount);
  return <aside id="pb-intake-list" tabIndex={-1} className="pb-card pb-intake" aria-label="待建档试用员工">
    <header><h2>待建档试用员工{employees && " · " + employees.length + " 人"}</h2>
      <Button className="pb-intake-link" onClick={onBatch} disabled={!employees?.length}>批量建档 <ArrowRight size={13}/></Button></header>
    {recruitmentError && <p role="status">招聘预建档信息读取失败。 <Button size="small" onClick={retryRecruitment}>重试</Button></p>}
    {resource.error ? <p role="alert">{resource.error} <Button onClick={resource.refresh}>重新读取建档名单</Button></p>
      : !employees ? <p role="status">正在读取待建档名单…</p>
      : !employees.length ? <p>当前员工档案中暂无待建档人员。</p>
      : <>
        <IntakeRows employees={sorted.slice(0, 5)} onCreate={onCreate}/>
        {employees.length > 5 && <footer><span>显示前 5 人</span>
          <Button className="pb-intake-link" onClick={() => { setListView("open"); setSearch(""); setPage(1); }}>查看全部 {employees.length} 人 <ArrowRight size={13}/></Button>
        </footer>}
      </>}
    {listView !== "create" && <DialogPresence>{listView === "open" && <ProbationDialog title="待建档试用员工" onClose={() => setListView("closed")}
      secondary={<Button onClick={() => setListView("closed")}>关闭</Button>}>
      <div className="pb-intake pb-intake-full"><label>查找待建档员工<input type="search" value={search} placeholder="姓名、工号、部门或岗位"
        onChange={event => { setSearch(event.target.value); setPage(1); }}/></label>
        <IntakeRows employees={matches.slice((current - 1) * 10, current * 10)} onCreate={id => { setListView("create"); onCreate(id); }} full/>
        {!matches.length && <p>没有找到匹配的员工。</p>}
        <Pagination label="待建档员工分页" page={current} pageCount={pageCount} total={matches.length} onPageChange={setPage}/>
      </div>
    </ProbationDialog>}</DialogPresence>}
  </aside>;
}
