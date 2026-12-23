"use client";

import { ArrowRight, CalendarClock, Clock3, Files, TrendingUp, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { tenantFetch } from "../../lib/client/tenantFetch";
import { Button } from "../components/ui/Button";
import { Pagination } from "../components/ui/Pagination";
import { QualificationLevelPill, QualificationOrganizationPath, QualificationStandardStatus, qualificationCenterStyle } from "./QualificationStandardLabels";
import { standardGaps } from "./QualificationArchivePanels";
import type { QualificationEmployee, QualificationReview, QualificationStandard, QualificationWorkspaceData } from "./types";

const day = 24 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai" });

export function QualificationIndicators({ workspace, formalReview = false }: { workspace: QualificationWorkspaceData; formalReview?: boolean }) {
  const [today] = useState(Date.now);
  const [reviewSummary, setReviewSummary] = useState<{ people: number; cases: number } | null>(null);
  const [reviewFailed, setReviewFailed] = useState(false);
  useEffect(() => {
    if (!formalReview) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await tenantFetch("/api/qualification/review-workflow?summary=1", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = await response.json() as { people: number; cases: number };
        if (!Number.isInteger(result.people) || !Number.isInteger(result.cases)) throw new Error();
        if (!controller.signal.aborted) { setReviewSummary(result); setReviewFailed(false); }
      } catch { if (!controller.signal.aborted) { setReviewSummary(null); setReviewFailed(true); } }
    }
    void refresh();
    window.addEventListener("qualification-reviews-updated", refresh);
    return () => { controller.abort(); window.removeEventListener("qualification-reviews-updated", refresh); };
  }, [formalReview, workspace.version]);
  const published = workspace.standards.filter(standard => standard.status === "published");
  const older = published.filter(standard => Date.parse(standard.updatedAt) < today - 30 * day);
  const metrics = [
    { label: "可见岗位标准", value: workspace.standards.length, unit: "份", detail: `其中 ${published.length} 份已发布`, icon: Files, tone: "info" },
    formalReview ? { label: "评审中", value: reviewSummary?.people ?? "—", unit: "人", detail: reviewSummary ? `${reviewSummary.cases} 个进行中的案例` : reviewFailed ? "评审统计暂不可用" : "正在读取评审案例", icon: Clock3, tone: "review" }
      : { label: "已认证员工", value: workspace.employees.filter(employee => employee.currentLevel).length, unit: "人", detail: `共 ${workspace.employees.length} 份员工资格档案`, icon: Users, tone: "certified" },
    { label: "待更新标准", value: older.length, unit: "份", detail: "已发布且超过 30 天未更新", icon: CalendarClock, tone: "neutral" },
    { label: "关联发展行动", value: workspace.idps.reduce((sum, plan) => sum + plan.actions.length, 0), unit: "项", detail: `来自 ${workspace.idps.length} 份发展计划`, icon: TrendingUp, tone: "development" },
  ];
  return <section aria-label="任职资格关键指标" className="q-development-metrics ui-kpi-strip">
    {metrics.map(({ label, value, unit, detail, icon: Icon, tone }) => <div data-metric={tone} key={label}>
      <span>{label}</span><Icon aria-hidden="true" size={16} />
      <strong>{value}<small>{unit}</small></strong><p>{detail}</p>
    </div>)}
  </section>;
}

const pageSize = 6;
function positionKey(center: string, department: string, position: string) {
  return JSON.stringify([center, department, position.trim()]);
}

export function QualificationStandardList({ standards, employees, reviews, emptyAction, locationOf, onSelect, resumeId }: {
  resumeId?: string;
  standards: QualificationStandard[];
  employees: QualificationEmployee[];
  reviews: QualificationReview[];
  emptyAction?: ReactNode;
  locationOf: (standard: QualificationStandard) => { center: string; department: string };
  onSelect: (id: string) => void;
}) {
  const [requestedPage, setPage] = useState(() => {
    const index = standards.findIndex(item => item.id === resumeId);
    return index < 0 ? 1 : Math.floor(index / pageSize) + 1;
  });
  const pageCount = Math.max(1, Math.ceil(standards.length / pageSize));
  const page = Math.min(pageCount, requestedPage);
  const visible = standards.slice((page - 1) * pageSize, page * pageSize);
  const peopleByPosition = useMemo(() => {
    const counts = new Map<string, number>();
    for (const employee of employees) {
      if (!employee.centerId || !employee.departmentId || !employee.position) continue;
      const key = positionKey(employee.centerId, employee.departmentId, employee.position);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [employees]);
  if (!standards.length) return <div className="q-standard-empty-selection"><Files aria-hidden="true" size={24} /><h3>当前范围内没有岗位标准</h3>{emptyAction}</div>;
  return <div className="q-standard-summary-list">
    <h3 className="sr-only" tabIndex={-1}>岗位标准列表</h3>
    <div className="q-standard-columns" aria-hidden="true">
      <span>岗位与版本</span><span>适用等级</span><span>岗位人员</span><span>当前差距</span><span>标准负责人</span><span>操作</span>
    </div>
    {visible.map(standard => {
      const location = locationOf(standard);
      const center = qualificationCenterStyle(location.center);
      const updated = Date.parse(standard.updatedAt);
      const people = standard.centerId && standard.departmentId && standard.position
        ? peopleByPosition.get(positionKey(standard.centerId, standard.departmentId, standard.position)) ?? 0
        : null;
      const {gaps, emptyLabel} = standardGaps(standard, reviews);
      return <article data-org-tone={center.tone} key={standard.id}>
        <header>
          <div className="q-standard-record-title">
            <div><h4><Button variant="quiet" size="small" data-standard-id={standard.id} title={standard.position} onClick={() => onSelect(standard.id)}>{standard.position}</Button></h4><p className="q-standard-record-meta">
              <QualificationOrganizationPath {...location} />
              <span className="q-standard-update"><span>{standard.version}</span>
                {Number.isFinite(updated) && <time dateTime={standard.updatedAt}>更新于 {dateFormat.format(updated)}</time>}
                <QualificationStandardStatus status={standard.status} />
              </span>
            </p></div>
          </div>
          <Button aria-label={`查看${standard.position}标准`} onClick={() => onSelect(standard.id)} size="small" variant="quiet">查看标准 <ArrowRight aria-hidden="true" size={14} /></Button>
        </header>
        <dl>
          <div><dt>适用等级</dt><dd>{standard.levels.length ? standard.levels.slice(0, 4).map(level => <QualificationLevelPill key={level.level} level={level.level} />) : "待配置"}
            {standard.levels.length > 4 && <Button variant="quiet" size="small" aria-label={"查看" + standard.position + "全部等级"}
              onClick={() => onSelect(standard.id)}>+{standard.levels.length - 4}</Button>}</dd></div>
          <div><dt>岗位人员</dt><dd>{people === null ? "未关联组织岗位" : `${people} 人`}</dd></div>
          <div><dt>当前差距</dt><dd title={gaps[0] || emptyLabel}>{gaps[0] || emptyLabel}{gaps.length > 1 && `（共 ${gaps.length} 项）`}</dd></div>
          <div><dt>标准负责人</dt><dd>{standard.ownerName || "待补录"}</dd></div>
        </dl>
      </article>;
    })}
    {pageCount > 1 && <Pagination label="岗位标准分页" onPageChange={setPage} page={page} pageCount={pageCount} summary={`共 ${standards.length} 份标准`} />}
  </div>;
}
