import { DateInput } from "../../components/ui/DateInput";
import { ReadableText } from "../../components/ui/ReadableText";
import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { archiveDate, archiveLabels, archiveRecord, archiveStatusLabel, updateArchiveItem } from "./archiveFields";
import type { EmployeeRecord } from "../../../db/employee/types";
import type { EmployeeReviewLocation } from "../../../db/talentMap/internalTypes";
import { FormalReviewPreview } from "./FormalReviewPreview";
import { employeeReviewHref } from "./archiveLocation";

const statusFields = new Set(["status", "result", "conclusion", "confirmationStatus"]);
const narrativeFields = new Set(["goal", "goals", "objective", "note", "summary", "comment", "gap", "completionStandard", "evidence", "strategyRationale", "assessment", "recommendation", "milestone", "deliverable"]);
const dateFields = new Set(["decidedAt", "uploadedAt", "date", "startDate", "endDate", "dueDate", "deadline", "updatedAt", "confirmedAt"]);
const recordIdentifiers = new Set(["id", "reviewId", "standardId", "sourceId", "resultId", "publicationId", "taskId"]);

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function isHistoricalTalentPlan(plan: Record<string, unknown> | null) {
  return plan?.source === "talent_assessment" || archiveRecord(plan?.source).type === "talent_assessment";
}

function BusinessValue({ field, value }: { field: string; value: unknown }) {
  if (value === null || value === undefined || value === "") return <>未记录</>;
  if (statusFields.has(field)) return <>{archiveStatusLabel(value)}</>;
  if (dateFields.has(field)) return <>{archiveDate(value)}</>;
  if (field === "type" || field === "source") return <>{({ "application/pdf": "PDF 文件", "image/jpeg": "JPEG 图片", "image/png": "PNG 图片", talent_assessment: "人才盘点", qualification_review: "任职资格评审" } as Record<string, string>)[String(value)] ?? (typeof value === "object" ? <BusinessRecord value={value} /> : String(value))}</>;
  if (field === "size" && typeof value === "number") return <>{Math.round(value / 1024)} KB</>;
  if (typeof value === "object") return <BusinessRecord value={value} />;
  if (typeof value === "string" && narrativeFields.has(field)) return <ReadableText text={value} />;
  return <>{typeof value === "boolean" ? value ? "是" : "否" : String(value)}</>;
}

export function BusinessRecord({ value }: { value: unknown }) {
  if (Array.isArray(value)) return <div className="employee-archive-list">{value.map((item, index) => <div className="employee-archive-record" key={index}><BusinessRecord value={item} /></div>)}</div>;
  if (typeof value === "string" && value) return <ReadableText text={value} />;
  if (!value || typeof value !== "object") return <p className="employee-muted">{value === null || value === undefined || value === "" ? "暂无记录。" : String(value)}</p>;
  const entries = Object.entries(archiveRecord(value));
  const visible = entries.filter(([key]) => key in archiveLabels && !recordIdentifiers.has(key));
  return visible.length
    ? <dl className="employee-business-fields">{visible.map(([key, item]) => <div key={key} className={narrativeFields.has(key) || (item && typeof item === "object") ? "employee-business-field--wide" : undefined}><dt>{archiveLabels[key]}</dt><dd><BusinessValue field={key} value={item} /></dd></div>)}</dl>
    : <p className="employee-muted">暂无可展示字段。</p>;
}

function QualificationEvidence({ items }: { items: unknown[] }) {
  return <div className="employee-archive-list">{items.map((item, index) => <div className="employee-archive-record" key={index}>
    <BusinessRecord value={item} />
  </div>)}</div>;
}

function EmployeeIdpSummary({ plan, progress }: { plan: Record<string, unknown>; progress: number }) {
  const status = textValue(plan.status);
  const startDate = textValue(plan.startDate);
  const endDate = textValue(plan.endDate);
  const strategyLabel = textValue(plan.strategyLabel);
  const currentLevel = textValue(plan.currentLevel);
  const targetLevel = textValue(plan.targetLevel);
  const title = textValue(plan.title);
  const goal = textValue(plan.goal);
  const actions = Array.isArray(plan.actions) ? plan.actions.map(archiveRecord) : [];
  const periodText = startDate || endDate ? `${startDate ? archiveDate(startDate) : "待定"} — ${endDate ? archiveDate(endDate) : "待定"}` : "";
  const levelText = currentLevel && targetLevel && currentLevel !== targetLevel ? `${currentLevel} → ${targetLevel}` : (currentLevel || targetLevel);

  return <div className="employee-idp">
    <div className="employee-idp-summary">
      <div className="employee-idp-meta">
        {status && <span className="employee-idp-pill">{archiveStatusLabel(status)}</span>}
        {strategyLabel && <span className="employee-idp-pill is-accent">{strategyLabel}</span>}
        {levelText && <span className="employee-idp-meta-item">等级 <b>{levelText}</b></span>}
        {periodText && <span className="employee-idp-meta-item">周期 <b>{periodText}</b></span>}
      </div>
      <div className="employee-idp-progress">
        <span>完成度</span>
        <strong>{progress}%</strong>
      </div>
    </div>
    {title && <p className="employee-idp-lead">{title}</p>}
    {goal && <ReadableText text={goal} />}
    {actions.length > 0 ? <div className="employee-idp-actions">
      {actions.map((action, index) => {
        const actionTitle = textValue(action.title) || textValue(action.gap) || `发展行动 ${index + 1}`;
        const category = textValue(action.category);
        const gap = textValue(action.gap);
        const subtitle = [category, gap && gap !== actionTitle ? gap : ""].filter(Boolean).join(" · ");
        const owner = textValue(action.owner);
        const dueDate = textValue(action.dueDate) || textValue(action.deadline);
        const actionStatus = textValue(action.status);
        const actionProgress = typeof action.progress === "number" && Number.isFinite(action.progress) ? action.progress : Number(action.progress || 0);
        const standard = textValue(action.completionStandard);
        const evidence = textValue(action.evidence);
        const quarters = Array.isArray(action.quarters) ? action.quarters.map(archiveRecord) : [];

        return <article className="employee-idp-card" key={textValue(action.id) || index}>
          <header className="employee-idp-card__head">
            <span className="employee-idp-card__index">{String(index + 1).padStart(2, "0")}</span>
            <div className="employee-idp-card__title">
              <h4>{actionTitle}</h4>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <div className="employee-idp-card__status">
              <strong>{Number.isFinite(actionProgress) ? actionProgress : 0}%</strong>
              {actionStatus && <span className="employee-idp-pill">{archiveStatusLabel(actionStatus)}</span>}
            </div>
          </header>
          <div className="employee-idp-card__facts">
            {owner && <div><span>负责人</span><b>{owner}</b></div>}
            {dueDate && <div><span>期限</span><b>{archiveDate(dueDate)}</b></div>}
            {standard && <div className="is-wide"><span>完成标准</span><ReadableText text={standard} /></div>}
            {evidence && <div className="is-wide"><span>完成依据</span><ReadableText text={evidence} /></div>}
          </div>
          {quarters.length > 0 && <div className="employee-idp-quarters">
            {quarters.map((q, qIndex) => <div className="employee-idp-quarter" key={textValue(q.quarter) || qIndex}>
              <span className="employee-idp-quarter__tag">{textValue(q.quarter) || `Q${qIndex + 1}`}</span>
              <b>{textValue(q.milestone) || "待补充阶段目标"}</b>
              {textValue(q.deliverable) && <small>{textValue(q.deliverable)}</small>}
            </div>)}
          </div>}
        </article>;
      })}
    </div> : !title && !goal && <BusinessRecord value={plan} />}
  </div>;
}

export function EmployeeArchive({ employee, reviewLocations, search, page }: {
  employee: EmployeeRecord; reviewLocations: EmployeeReviewLocation[]; search: string; page: number;
}) {
  const linked = Boolean(employee.qualificationEmployeeId);
  const planLinked = linked || Boolean(employee.idpPlan?.id || employee.idpPlan?.source);
  return <>
    <section>
      <div className="employee-section-head"><h3>任职资格认证</h3><a href="/qualification">前往任职资格</a></div>
      {employee.qualificationLevel || employee.qualificationResult ? <dl>
        {employee.qualificationLevel && <div><dt>认证等级</dt><dd>{employee.qualificationLevel}</dd></div>}
        {employee.qualificationResult && <div><dt>认证结果</dt><dd>{archiveStatusLabel(employee.qualificationResult)}</dd></div>}
      </dl> : <p className="employee-muted">尚未记录认证等级与结果。</p>}
    </section>
    {Boolean(employee.formalQualificationSources?.length) && <section className="employee-review-records"><h3>正式评审结果</h3><ul>{employee.formalQualificationSources?.map(source=>
      <li key={source.caseId} id={`qualification-case-${source.caseId}`} tabIndex={-1}>
        <div className="employee-review-row">
          <span><strong>{source.decision==='pass'?'通过':'未通过'}</strong> · {source.targetLevel} · {archiveDate(source.decidedAt)}{source.standardVersion ? ` · 标准 ${source.standardVersion}` : ""}</span>
          {source.canOpenSource && <FormalReviewPreview employeeName={employee.name} source={source}
            href={`/qualification/reviews/${encodeURIComponent(source.caseId)}?${new URLSearchParams({ employeeId: employee.id, archiveQ: search, archivePage: String(page) })}`} />}
        </div>
      </li>)}</ul></section>}
    <section>
      <div className="employee-section-head"><h3>资格历史</h3>{linked && <a href="/qualification">前往任职资格</a>}</div>
      {employee.qualificationHistory.length ? <QualificationEvidence items={employee.qualificationHistory} /> : <p className="employee-muted">暂无资格历史。</p>}
    </section>
    <section>
      <div className="employee-section-head"><h3>认证材料</h3><a href="/qualification">前往查看材料</a></div>
      {employee.qualificationMaterials.length ? <QualificationEvidence items={employee.qualificationMaterials} /> : <p className="employee-muted">暂无认证材料。</p>}
    </section>
    <section>
      <div className="employee-section-head"><h3>个人发展计划（IDP）</h3>{planLinked && !isHistoricalTalentPlan(employee.idpPlan) && <a href="/qualification?tab=idp">前往发展计划</a>}</div>
      {employee.idpPlan ? <EmployeeIdpSummary plan={employee.idpPlan} progress={employee.idpProgress} />
        : employee.idpProgress ? <p className="employee-muted">计划完成度 {employee.idpProgress}%</p>
          : <p className="employee-muted">暂无发展计划。</p>}
    </section>
    <section><h3>过往绩效</h3>{employee.performanceHistory.length ? <BusinessRecord value={employee.performanceHistory} /> : <p className="employee-muted">暂无绩效历史。</p>}</section>
    <section id="employee-reviews"><h3>人才盘点结果</h3>
      {employee.talentReviews.length > 0 && <><h4>历史盘点</h4><BusinessRecord value={employee.talentReviews} /></>}
      {reviewLocations.length ? <><h4>内部继任盘点</h4><ul>{reviewLocations.map(record =>
        <li key={record.roleId + "/" + record.periodId}><a href={employeeReviewHref(record, search, page)}>{record.roleTitle} · {record.start} 至 {record.end}</a></li>
      )}</ul></> : <p className="employee-muted">当前没有可查看的内部继任盘点记录。</p>}
    </section>
  </>;
}

type FieldDefinition = { key: string; label: string; type?: "date" | "number"; options?: Array<[string, string]> };
const qualificationFields: FieldDefinition[] = [
  { key: "decidedAt", label: "认证日期", type: "date" }, { key: "level", label: "认证等级" },
  { key: "conclusion", label: "认证结论", options: [["pending", "待确认"], ["pass", "通过"], ["conditional", "有条件通过"], ["not-pass", "未通过"]] },
  { key: "position", label: "适用岗位" }, { key: "standardVersion", label: "标准版本" }, { key: "reviewer", label: "评审人" }, { key: "note", label: "说明" },
];
const materialFields: FieldDefinition[] = [{ key: "name", label: "文件名" }, { key: "type", label: "文件类型" }, { key: "uploadedAt", label: "上传日期", type: "date" }];
const actionFields: FieldDefinition[] = [{ key: "title", label: "行动名称" }, { key: "gap", label: "发展目标" }, { key: "owner", label: "负责人" }, { key: "dueDate", label: "期限", type: "date" }, { key: "completionStandard", label: "完成标准" }, { key: "progress", label: "进展（%）", type: "number" }, { key: "evidence", label: "完成依据" }];

function ArchiveRowsEditor({ label, items, fields, onChange }: { label: string; items: unknown[]; fields: FieldDefinition[]; onChange: (next: unknown[]) => void }) {
  return <div className="employee-manual-records"><h4>{label}</h4>{items.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return <div className="employee-archive-record" key={index}><BusinessRecord value={item} /></div>;
    const value = archiveRecord(item);
    return <details className="employee-archive-record" key={index}><summary>{String(value.name || value.title || value.level || `${label} ${index + 1}`)}</summary><div className="employee-form-grid">{fields.map((field) => <label key={field.key}>{field.label}{field.options ? <ChoiceSelect aria-label={field.label} compact onValueChange={(next) => onChange(updateArchiveItem(items, index, field.key, next))} placeholder="未记录" value={String(value[field.key] ?? "")} options={[{ value: "", label: "未记录" }, ...(Boolean(value[field.key]) && !field.options.some(([key]) => key === value[field.key]) ? [{ value: String(value[field.key]), label: archiveStatusLabel(value[field.key]) }] : []), ...field.options.map(([key, text]) => ({ value: key, label: text }))]} /> : field.type === "date" ? <DateInput value={String(value[field.key] ?? "").slice(0, 10)} onValueChange={next => onChange(updateArchiveItem(items, index, field.key, next))} /> : <input max={field.type === "number" ? 100 : undefined} min={field.type === "number" ? 0 : undefined} onChange={(event) => onChange(updateArchiveItem(items, index, field.key, field.type === "number" ? Number(event.target.value) : event.target.value))} type={field.type ?? "text"} value={String(value[field.key] ?? "")} />}</label>)}</div></details>;
  })}<button onClick={() => onChange([...items, {}])} type="button">添加{label}</button></div>;
}

export function ManualArchiveEditor({ employee, history, materials, plan, onHistory, onMaterials, onPlan }: {
  employee: EmployeeRecord | null; history: unknown[]; materials: unknown[]; plan: Record<string, unknown> | null;
  onHistory: (value: unknown[]) => void; onMaterials: (value: unknown[]) => void; onPlan: (value: Record<string, unknown>) => void;
}) {
  const qualificationLinked = Boolean(employee?.qualificationEmployeeId);
  const planLinked = qualificationLinked || Boolean(plan?.id || plan?.source);
  return <fieldset><legend>历史、材料与发展计划</legend>
    {qualificationLinked ? <p className="employee-source"><a href="/qualification">前往任职资格维护</a></p> : <><ArchiveRowsEditor fields={qualificationFields} items={history} label="资格历史" onChange={onHistory} /><ArchiveRowsEditor fields={materialFields} items={materials} label="材料记录" onChange={onMaterials} /></>}
    {isHistoricalTalentPlan(plan) ? <BusinessRecord value={plan} /> : planLinked ? <p className="employee-source"><a href="/qualification">前往发展计划来源</a></p> : <><h4>个人发展计划（IDP）</h4><div className="employee-form-grid">{([{ key: "title", label: "计划名称" }, { key: "goal", label: "计划目标" }, { key: "startDate", label: "开始日期", type: "date" }, { key: "endDate", label: "结束日期", type: "date" }] as FieldDefinition[]).map((field) => <label key={field.key}>{field.label}{field.type === "date" ? <DateInput value={String(plan?.[field.key] ?? "").slice(0, 10)} onValueChange={next => onPlan({ ...plan, [field.key]: next })} /> : <input onChange={(event) => onPlan({ ...plan, [field.key]: event.target.value })} type={field.type ?? "text"} value={String(plan?.[field.key] ?? "")} />}</label>)}</div><ArchiveRowsEditor fields={actionFields} items={Array.isArray(plan?.actions) ? plan.actions : []} label="发展行动" onChange={(actions) => onPlan({ ...plan, actions })} /></>}
  </fieldset>;
}
