"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { ArrowRight, Info, Paperclip, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, IconButton } from "../components/ui/Button";
import { DataTable } from "../components/ui/DataTable";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { supportedMaterialExtensions } from "../workbench/materialReader";
import { QualificationDialog, type QualificationPresenceProps } from "./QualificationDialogs";
import { QualificationPersonPicker, qualificationEmployeeOptions } from "./QualificationPersonPicker";
import { QualificationLevelPill, QualificationStandardStatus } from "./QualificationStandardLabels";
import type { QualificationEmployee, QualificationReview, QualificationStandard } from "./types";

export function standardGaps(standard: QualificationStandard, reviews: QualificationReview[]) {
  const completed = reviews.filter(review => review.status === "completed" && review.standardId === standard.id &&
    (!review.standardSnapshot || review.standardSnapshot.version === standard.version));
  return {
    gaps: [...new Set(completed.flatMap(review => review.gaps).filter(Boolean))],
    emptyLabel: completed.length ? "暂无已确认差距" : "尚未评审",
  };
}

export function QualificationStandardSummary({ standard, location, people, reviews, onClose, onDetail, ...presence }: {
  standard: QualificationStandard; location: { center: string; department: string }; people: QualificationEmployee[];
  reviews: QualificationReview[]; onClose: () => void; onDetail: () => void;
} & QualificationPresenceProps) {
  const {gaps, emptyLabel} = standardGaps(standard, reviews);
  const updated = new Date(standard.updatedAt);
  const count = standard.centerId && standard.departmentId
    ? people.filter(person => person.centerId === standard.centerId && person.departmentId === standard.departmentId && person.position.trim() === standard.position.trim()).length : null;
  return <QualificationDialog {...presence} title={`${standard.position} · ${standard.version}`} wide onClose={onClose}
    secondary={<Button variant="secondary" onClick={onClose}>关闭</Button>}
    primary={<Button variant="primary" onClick={onDetail}>完整标准与版本管理</Button>}>
    <div className="q-standard-brief"><h3>{standard.position}</h3><p>{location.center} / {location.department}</p>
      <p>负责人 {standard.ownerName || "待补录"}{Number.isFinite(updated.getTime()) && ` · 更新于 ${updated.toLocaleDateString("zh-CN")}`}</p>
      <div className="q-brief-tags"><QualificationStandardStatus status={standard.status} />
        {standard.levels.map(level => <QualificationLevelPill key={level.level} level={level.level} />)}
        {count !== null && <span>{count} 名员工</span>}</div>
    </div>
    <section className="q-brief-section"><h3>等级要求</h3><dl className="q-brief-levels">{standard.levels.map(level =>
      <div key={level.level} className={!level.title && level.summary ? "q-brief-summary" : undefined}><dt>{level.level}</dt>
        <dd>{level.title || (level.summary ? <ReadableText text={level.summary} /> : `${level.requirements.length} 项资格要求`)}</dd></div>)}</dl>
      {!standard.levels.length && <p>尚未配置资格等级。</p>}</section>
    <section className="q-brief-section"><h3>当前差距</h3>
      {gaps.length ? <ul>{gaps.map(gap => <li key={gap}>{gap}</li>)}</ul> : <p className="q-action-note"><Info size={16} />{emptyLabel}</p>}</section>
  </QualificationDialog>;
}

export function QualificationArchiveTable({ employees, reviews, canStartReview, onReview, onSelect, onRemove }: {
  employees: QualificationEmployee[]; reviews: QualificationReview[]; canStartReview: boolean;
  onReview: (employee: QualificationEmployee) => void; onSelect: (employee: QualificationEmployee) => void;
  onRemove?: (employee: QualificationEmployee) => void;
}) {
  const rows = employees.map(employee => {
      const latest = reviews.filter(review => review.employeeId === employee.id && review.status === "completed"
        && (!employee.targetLevel || review.targetLevel === employee.targetLevel))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      const ratings = latest?.items ?? [];
      const countLabel = new Set(ratings.map(item => item.requirementId || item.id)).size === ratings.length ? "项符合" : "条评审意见符合";
      const pending = employee.materials.filter(material => material.status === "needs-review").length;
      return { employee, latest, ratings, countLabel, pending };
  });
  return <div className="q-archive-table"><DataTable aria-label="员工资格档案" caption={<span className="sr-only">员工资格档案</span>}
    className="q-table" mobileLayout="card-stack" rows={rows} getRowKey={({ employee }) => employee.id} columns={[
      { key: "employee", header: "员工 / 岗位", render: ({ employee }) => <div className="q-archive-person">
        <PersonAvatar name={employee.name} size="sm" /><div><b>{employee.name}</b><small>{[employee.position, employee.department, employee.employeeNo].filter(Boolean).join(" · ")}</small></div>
      </div> },
      { key: "level", header: "当前等级", render: ({ employee }) => <span className="q-archive-tag" data-tone={employee.currentLevel ? "success" : undefined}>{employee.currentLevel || "未认证"}</span> },
      { key: "materials", header: "材料状态", render: ({ employee, pending }) => <>
        <span className="q-archive-tag" data-tone={pending || !employee.materials.length ? "warning" : undefined}>{employee.materials.length} 份材料</span>
        {pending > 0 && <small>{pending} 份待确认</small>}
      </> },
      { key: "match", header: "资格匹配", render: ({ latest, ratings, countLabel }) => latest ? <>
        {ratings.length ? `${ratings.filter(item => item.finalStatus === "met").length} / ${ratings.length} ${countLabel}` : "已完成评审"}
        <small>本次评审 {latest.targetLevel}</small>
      </> : "尚未校验" },
      { key: "next", header: "下一步", render: ({ employee }) => employee.employeeRecordId && employee.targetLevel && canStartReview
        ? <Button size="small" variant="primary" onClick={() => onReview(employee)}>进入正式评审</Button>
        : <small>{!employee.employeeRecordId ? "历史档案" : !employee.targetLevel ? "待补申报等级" : ""}</small> },
      { key: "actions", header: <span className="sr-only">操作</span>, render: ({ employee }) => <ActionBar className="q-archive-actions" label="员工档案操作" surface="inline"
        secondary={<Button variant="quiet" size="small" aria-label={`查看${employee.name}的资格档案`} onClick={() => onSelect(employee)}>查看档案 <ArrowRight size={14} /></Button>}
        danger={!employee.employeeRecordId && onRemove && <IconButton tone="danger" tooltip={false} size="small" label={`将${employee.name}的历史档案移入回收站`} onClick={() => onRemove(employee)}><Trash2 size={15} /></IconButton>} /> },
    ]} /></div>;
}

export function QualificationUploadDialog({ employees, initialEmployee, fixedEmployee, busy, progress, onClose, onUpload, ...presence }: {
  employees: QualificationEmployee[]; initialEmployee?: string; fixedEmployee: boolean; busy: boolean; progress: string; onClose: () => void;
  onUpload: (employeeId: string, file: File) => Promise<boolean>;
} & QualificationPresenceProps) {
  const [employeeId, setEmployeeId] = useState(initialEmployee ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const pending = busy || uploading;
  const employeeOptions = qualificationEmployeeOptions(employees);
  const employee = employeeOptions.find(option => option.value === employeeId);
  return <QualificationDialog {...presence} title="上传资格材料" className="q-archive-upload-dialog" onClose={onClose} busy={pending}
    secondary={<Button variant="secondary" disabled={pending} onClick={onClose}>取消</Button>} primary={<Button form="q-archive-upload" type="submit" variant="primary" loading={pending}
      disabled={!employeeId || !file} icon={<Paperclip size={15} />}>{pending ? progress || "正在上传" : "上传并提取"}</Button>}>
    <form id="q-archive-upload" className="q-upload-fields" onSubmit={async event => {
      event.preventDefault(); if (!employeeId || !file || pending) return;
      setUploading(true);
      try { if (await onUpload(employeeId, file)) onClose(); } finally { setUploading(false); }
    }}>
      {fixedEmployee && employee ? <div className="q-upload-employee" role="group" aria-label="员工">
        <span aria-hidden="true">员工</span>
        <div className="q-upload-employee-value"><strong>{employee.label}</strong>{employee.detail && <small>{employee.detail}</small>}</div>
      </div> : <QualificationPersonPicker label="员工" options={employeeOptions} value={employeeId} onValueChange={setEmployeeId}
        placeholder="搜索姓名、工号、中心、部门或岗位" disabled={pending || fixedEmployee} required />}
      <label><span>材料文件</span><input type="file" accept={supportedMaterialExtensions} required disabled={pending} onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
    </form>
  </QualificationDialog>;
}
