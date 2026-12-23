"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Search } from "lucide-react";

import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DataTable } from "../components/ui/DataTable";
import { Pagination } from "../components/ui/Pagination";
import { useReportChoice } from "../../lib/client/useReportChoice";
import { QualificationPageTitle } from "./QualificationPageTitle";
import type { QualificationEmployee, QualificationIdp, QualificationWorkspaceData } from "./types";

const planStatus = { draft: "草稿", active: "进行中", completed: "已完成" } as const;
const DEPT_PAGE_SIZE = 8;
const TRACKING_PAGE_SIZE = 10;

function levelsOf(employees: QualificationEmployee[]) {
  const counts = new Map<string, number>();
  for (const employee of employees) {
    const level = employee.currentLevel || "未认证";
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return [...counts].sort(([left], [right]) => left.localeCompare(right, "zh-CN", { numeric: true }));
}

export function QualificationAnalytics({ workspace, department, onDepartmentChange, onOpenPlan, formatDate, recycleAction }: {
  workspace: QualificationWorkspaceData;
  department: string;
  onDepartmentChange: (department: string) => void;
  onOpenPlan: (plan: QualificationIdp) => void;
  formatDate: (date?: string) => string;
  recycleAction?: ReactNode;
}) {
  const [storedPosition, setPosition] = useReportChoice("qualificationPosition");
  const [deptQuery, setDeptQuery] = useState("");
  const [deptStatusFilter, setDeptStatusFilter] = useState("all");
  const [deptPage, setDeptPage] = useState(1);
  const [trackingQuery, setTrackingQuery] = useState("");
  const [trackingStatusFilter, setTrackingStatusFilter] = useState("all");
  const [trackingLevelFilter, setTrackingLevelFilter] = useState("all");
  const [trackingPage, setTrackingPage] = useState(1);

  const orgKey = (e: QualificationEmployee) => JSON.stringify([e.centerId || e.centerName || "", e.departmentId || e.department]);
  const roleKey = (e: QualificationEmployee) => JSON.stringify([orgKey(e), e.position]);
  const orgName = (e: QualificationEmployee) => [e.centerName, e.department].filter(Boolean).join(" / ") || "未登记部门";
  const departments = [...new Map(workspace.employees.map(e => [orgKey(e), e])).values()];
  const departmentValue = (e: QualificationEmployee) => departments.filter(d => d.department === e.department).length === 1 && e.department ? e.department : orgKey(e);
  const members = workspace.employees.filter(e => department === "全部部门" || departmentValue(e) === department);
  const positions = [...new Map(members.filter(e => e.position).map(e => [roleKey(e), e])).values()];
  const position = positions.some(e => roleKey(e) === storedPosition) ? storedPosition : "";
  const employees = position ? members.filter(e => roleKey(e) === position) : members;
  const employeeIds = new Set(employees.map(employee => employee.id));
  const employeesByRecord = new Map(employees.map(employee => [employee.employeeRecordId, employee.id]));
  const plansByEmployee = new Map<string, QualificationIdp[]>();
  for (const plan of workspace.idps) {
    const id = plan.source?.type === "talent_assessment" ? employeesByRecord.get(plan.source.employeeRecordId) : plan.employeeId;
    if (!id || !employeeIds.has(id)) continue;
    const plans = plansByEmployee.get(id) ?? [];
    plans.push(plan);
    plansByEmployee.set(id, plans);
  }
  const completed = workspace.reviews.filter(review => employeeIds.has(review.employeeId) && review.status === "completed");
  const decided = completed.filter(review => review.conclusion !== "pending");
  const levels = levelsOf(employees);
  const covered = plansByEmployee.size;
  const plans = [...plansByEmployee.values()].flat();
  const actions = plans.flatMap(plan => plan.actions);
  const departmentsInScope = [...new Map(employees.map(employee => [orgKey(employee), employee])).values()].map(org => {
    const deptMembers = employees.filter(employee => orgKey(employee) === orgKey(org));
    const ids = new Set(deptMembers.map(employee => employee.id));
    const certifiedCount = deptMembers.filter(employee => Boolean(employee.currentLevel)).length;
    return {
      key: orgKey(org),
      name: orgName(org),
      members: deptMembers.length,
      certifiedCount,
      levels: levelsOf(deptMembers).map(([level, count]) => `${level} ${count} 人`).join(" / "),
      reviews: completed.filter(review => ids.has(review.employeeId)).length,
    };
  });
  const tracking = employees.flatMap(employee => (plansByEmployee.get(employee.id) ?? [null]).map(plan => ({ employee, plan })));

  // 部门任职资格与评审筛选和分页
  const normalizedDeptQuery = deptQuery.trim().toLowerCase();
  const filteredDepartments = departmentsInScope.filter(row => {
    if (normalizedDeptQuery && !row.name.toLowerCase().includes(normalizedDeptQuery)) return false;
    if (deptStatusFilter === "certified" && row.certifiedCount === 0) return false;
    if (deptStatusFilter === "reviewed" && row.reviews === 0) return false;
    if (deptStatusFilter === "uncertified" && row.certifiedCount > 0) return false;
    return true;
  });
  const deptPageCount = Math.max(1, Math.ceil(filteredDepartments.length / DEPT_PAGE_SIZE));
  const safeDeptPage = Math.min(deptPage, deptPageCount);
  const pagedDepartments = filteredDepartments.slice((safeDeptPage - 1) * DEPT_PAGE_SIZE, safeDeptPage * DEPT_PAGE_SIZE);
  const deptFiltered = Boolean(normalizedDeptQuery || deptStatusFilter !== "all");

  // 发展计划跟踪筛选和分页
  const targetLevels = [...new Set(tracking.map(({ employee, plan }) => plan?.targetLevel || employee.targetLevel || "待补录"))]
    .sort((left, right) => {
      if (left === "待补录") return 1;
      if (right === "待补录") return -1;
      return left.localeCompare(right, "zh-CN", { numeric: true });
    });
  const activeTrackingLevel = trackingLevelFilter !== "all" && targetLevels.includes(trackingLevelFilter) ? trackingLevelFilter : "all";
  const normalizedTrackingQuery = trackingQuery.trim().toLowerCase();
  const filteredTracking = tracking.filter(({ employee, plan }) => {
    if (normalizedTrackingQuery) {
      const haystack = `${employee.name} ${employee.department || ""} ${employee.centerName || ""} ${employee.position || ""}`.toLowerCase();
      if (!haystack.includes(normalizedTrackingQuery)) return false;
    }
    const rowLevel = plan?.targetLevel || employee.targetLevel || "待补录";
    if (activeTrackingLevel !== "all" && rowLevel !== activeTrackingLevel) return false;
    if (trackingStatusFilter === "none" && plan) return false;
    if (trackingStatusFilter === "overdue" && (!plan || !plan.actions.some(action => action.status === "overdue"))) return false;
    if ((trackingStatusFilter === "draft" || trackingStatusFilter === "active" || trackingStatusFilter === "completed") && plan?.status !== trackingStatusFilter) return false;
    return true;
  });
  const trackingPageCount = Math.max(1, Math.ceil(filteredTracking.length / TRACKING_PAGE_SIZE));
  const safeTrackingPage = Math.min(trackingPage, trackingPageCount);
  const pagedTracking = filteredTracking.slice((safeTrackingPage - 1) * TRACKING_PAGE_SIZE, safeTrackingPage * TRACKING_PAGE_SIZE);
  const trackingFiltered = Boolean(normalizedTrackingQuery || trackingStatusFilter !== "all" || activeTrackingLevel !== "all");

  const [barsReady, setBarsReady] = useState(false);
  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setBarsReady(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);
  const barStyle = (pct: number, index: number): CSSProperties => ({
    "--bar-scale": String(barsReady ? Math.max(0, Math.min(1, pct / 100)) : 0),
    "--bar-index": String(index),
  } as CSSProperties);
  const outcomes = [
    { label: "评审通过率", accent: "complete", value: decided.filter(review => review.conclusion === "pass").length, total: decided.length, unit: "份已确认评审", empty: "暂无已确认结论" },
    { label: "IDP 覆盖率", accent: "active", value: covered, total: employees.length, unit: "名可见员工", empty: "暂无员工档案" },
    { label: "发展行动完成率", accent: "complete", value: actions.filter(action => action.status === "completed").length, total: actions.length, unit: "项发展行动", empty: "暂无发展行动" },
  ];
  return <section aria-labelledby="q-page-title-05">
    <QualificationPageTitle actions={<div className="q-analysis-filters">
      <ChoiceSelect searchable searchPlaceholder="搜索中心或部门" aria-label="组织范围" value={department} options={[
        { value: "全部部门", label: "全部部门" },
        ...departments.map(e => ({ value: departmentValue(e), label: orgName(e) })),
      ]} onValueChange={next => { onDepartmentChange(next); setPosition(""); setDeptPage(1); setTrackingPage(1); }} />
      {(positions.length > 1 || position) && <ChoiceSelect searchable searchPlaceholder="搜索岗位" aria-label="岗位" value={position} placeholder="全部岗位" options={[
        { value: "", label: "全部岗位" },
        ...positions.map(e => ({ value: roleKey(e), label: `${e.position} · ${orgName(e)}` })),
      ]} onValueChange={next => { setPosition(next); setDeptPage(1); setTrackingPage(1); }} />}
      {recycleAction}</div>} code="05" title="任职资格数据分析" />
    <div className="q-analytics-grid q-development-analysis">
      <section aria-labelledby="q-level-distribution"><header><h3 id="q-level-distribution">已获任职资格分布</h3><p>{employees.length} 名员工</p></header>
        {levels.length ? <div className="q-bar-chart">{levels.map(([level, count], index) => {
          const pct = Math.round(count / employees.length * 100);
          return <div key={level} data-level={level}><b>{level}</b><i aria-hidden="true"><span style={barStyle(pct, index)} /></i><strong>{count} 人 · {pct}%</strong></div>;
        })}</div> : <p className="q-empty-inline">所选范围内暂无员工资格档案。</p>}
      </section>
      <section aria-labelledby="q-process-health"><header><h3 id="q-process-health">流程健康</h3></header>
        <dl className="q-outcome-rates">{outcomes.map((outcome, index) => {
          const pct = outcome.total ? Math.round(outcome.value / outcome.total * 100) : null;
          return <div key={outcome.label} data-workflow-accent={pct === null ? undefined : outcome.accent}><dt>{outcome.label}</dt><dd>{pct === null ? "—" : `${pct}%`}</dd>
            <dd>{pct === null ? outcome.empty : `${outcome.value} / ${outcome.total} ${outcome.unit}`}</dd>
            <dd aria-hidden="true" className="q-rate-track"><i style={barStyle(pct ?? 0, index)} /></dd>
          </div>;
        })}</dl>
      </section>
      <section className="full" aria-labelledby="q-department-assessments">
        <header className="q-analytics-section-head">
          <div className="q-analytics-section-title">
            <h3 id="q-department-assessments">部门任职资格与评审</h3>
            {employees.length > 0 && <span>{deptFiltered ? `${filteredDepartments.length} / ${departmentsInScope.length} 个部门` : `${departmentsInScope.length} 个部门`}</span>}
          </div>
          {employees.length > 0 && <div className="q-analytics-table-filters">
            <label className="q-analytics-search ui-search-field">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索部门"
                placeholder="搜索中心或部门"
                value={deptQuery}
                onChange={event => { setDeptQuery(event.target.value); setDeptPage(1); }}
              />
            </label>
            <ChoiceSelect compact aria-label="部门认证状态筛选" value={deptStatusFilter} options={[
              { value: "all", label: "全部状态" },
              { value: "certified", label: "含已认证人员" },
              { value: "reviewed", label: "有已完成评审" },
              { value: "uncertified", label: "全员未认证" },
            ]} onValueChange={next => { setDeptStatusFilter(next); setDeptPage(1); }} />
            {deptFiltered && <Button size="small" variant="quiet" onClick={() => { setDeptQuery(""); setDeptStatusFilter("all"); setDeptPage(1); }}>清除筛选</Button>}
          </div>}
        </header>
        {employees.length ? (filteredDepartments.length ? <>
          <DataTable caption={<span className="sr-only">部门任职资格与评审</span>} className="q-table" mobileLayout="card-stack"
            rows={pagedDepartments} getRowKey={row => row.key} columns={[
              { key: "department", header: "部门", render: row => row.name },
              { key: "members", align: "right", header: "人数", render: row => row.members },
              { key: "levels", header: "已获资格结构", render: row => row.levels },
              { key: "reviews", align: "right", header: "已完成评审", render: row => row.reviews },
            ]} />
          {deptPageCount > 1 && <div className="q-analytics-pagination">
            <Pagination label="部门任职资格分页" summary={`共 ${filteredDepartments.length} 个部门 · 每页 ${DEPT_PAGE_SIZE} 条`}
              page={safeDeptPage} pageCount={deptPageCount} onPageChange={setDeptPage} />
          </div>}
        </> : <p className="q-empty-inline">没有符合筛选条件的部门。</p>) : <p className="q-empty-inline">暂无部门数据。</p>}
      </section>
      <section className="full" aria-labelledby="q-development-tracking">
        <header className="q-analytics-section-head">
          <div className="q-analytics-section-title">
            <h3 id="q-development-tracking">发展计划跟踪</h3>
            {employees.length > 0 && <span>{trackingFiltered ? `${filteredTracking.length} / ${tracking.length} 条记录` : `${tracking.length} 条记录`}</span>}
          </div>
          {employees.length > 0 && <div className="q-analytics-table-filters">
            <label className="q-analytics-search ui-search-field">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索员工或部门"
                placeholder="搜索员工、部门或岗位"
                value={trackingQuery}
                onChange={event => { setTrackingQuery(event.target.value); setTrackingPage(1); }}
              />
            </label>
            <ChoiceSelect compact aria-label="计划状态筛选" value={trackingStatusFilter} options={[
              { value: "all", label: "全部计划状态" },
              { value: "none", label: "未创建" },
              { value: "draft", label: "草稿" },
              { value: "active", label: "进行中" },
              { value: "completed", label: "已完成" },
              { value: "overdue", label: "含逾期行动" },
            ]} onValueChange={next => { setTrackingStatusFilter(next); setTrackingPage(1); }} />
            {targetLevels.length > 1 && <ChoiceSelect compact aria-label="目标等级筛选" value={activeTrackingLevel} options={[
              { value: "all", label: "全部目标等级" },
              ...targetLevels.map(level => ({ value: level, label: level })),
            ]} onValueChange={next => { setTrackingLevelFilter(next); setTrackingPage(1); }} />}
            {trackingFiltered && <Button size="small" variant="quiet" onClick={() => { setTrackingQuery(""); setTrackingStatusFilter("all"); setTrackingLevelFilter("all"); setTrackingPage(1); }}>清除筛选</Button>}
          </div>}
        </header>
        {employees.length ? (filteredTracking.length ? <>
          <DataTable caption={<span className="sr-only">发展计划跟踪</span>} className="q-table" mobileLayout="card-stack"
            rows={pagedTracking} getRowKey={({ employee, plan }) => JSON.stringify([employee.id, plan?.id])} columns={[
              { key: "employee", header: "员工", render: ({ employee }) => <><b>{employee.name}</b><small>{employee.department}</small></> },
              { key: "level", header: "目标等级", render: ({ employee, plan }) => plan?.targetLevel || employee.targetLevel || "待补录" },
              { key: "status", header: "计划状态", render: ({ plan }) => plan ? planStatus[plan.status] : "未创建" },
              { key: "progress", align: "right", header: "行动进度", render: ({ plan }) => plan?.actions.length
                ? `${Math.round(plan.actions.reduce((total, action) => total + action.progress, 0) / plan.actions.length)}%` : "—" },
              { key: "overdue", align: "right", header: "逾期行动", render: ({ plan }) => plan ? plan.actions.filter(action => action.status === "overdue").length : "—" },
              { key: "updated", header: "最近更新", render: ({ plan }) => formatDate(plan?.updatedAt) },
              { key: "actions", header: <span className="sr-only">操作</span>, render: ({ plan }) => plan && <Button className="q-view-plan" onClick={() => onOpenPlan(plan)} type="button">查看计划</Button> },
            ]} />
          {trackingPageCount > 1 && <div className="q-analytics-pagination">
            <Pagination label="发展计划跟踪分页" summary={`共 ${filteredTracking.length} 条 · 每页 ${TRACKING_PAGE_SIZE} 条`}
              page={safeTrackingPage} pageCount={trackingPageCount} onPageChange={setTrackingPage} />
          </div>}
        </> : <p className="q-empty-inline">没有符合筛选条件的记录。</p>) : <p className="q-empty-inline">暂无可跟踪的员工发展计划。</p>}
      </section>
    </div>
  </section>;
}
