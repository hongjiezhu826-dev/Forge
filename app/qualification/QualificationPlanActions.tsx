import { DateInput } from "../components/ui/DateInput";
import type { IdpAction, QualificationIdp } from "./types";

const statusLabels: Record<IdpAction["status"], string> = {
  "not-started": "未开始", "in-progress": "进行中", overdue: "已逾期", completed: "已完成",
};

export function formatIdpShortCode(id: string): string {
  const cleaned = id.replace(/^(?:IDP|REV|REVIEW)[-_]?/i, "").replace(/[^a-zA-Z0-9]/g, "");
  return cleaned ? `IDP-${cleaned.slice(0, 6).toUpperCase()}` : id;
}

export function formatIdpSourceCaption(plan: QualificationIdp): string {
  if (plan.source?.type === "talent_assessment") {
    return "人才盘点";
  }
  return "正式评审";
}

export function QualificationPlanActions({ actions, disabled, update }: {
  actions: IdpAction[];
  disabled: boolean;
  update: (id: string, patch: Partial<IdpAction>) => void;
}) {
  return <section aria-label="发展行动清单" className="q-plan-actions">
    {actions.map((action, index) => {
      const quarters = action.quarters ?? [];
      const updateQuarter = (quarterIndex: number, field: "milestone" | "deliverable", value: string) => {
        update(action.id, {
          quarters: quarters.map((item, itemIndex) => itemIndex === quarterIndex ? { ...item, [field]: value } : item),
        });
      };
      return <article className="q-plan-action-card" key={action.id}>
        <header className="q-plan-action-head">
          <span className="q-plan-action-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          <div className="q-plan-action-heading">
            <h4>{action.title || `行动 ${index + 1}`}</h4>
            {action.gap && <p>{[action.category, action.gap].filter(Boolean).join(" · ")}</p>}
          </div>
          <div className="q-plan-action-badges">
            <strong className="q-plan-action-pct">{action.progress}%</strong>
            <span className={`q-status ${action.status}`}>{statusLabels[action.status]}</span>
          </div>
        </header>
        <fieldset className="q-plan-action-body">
          <legend className="q-plan-action-legend">行动信息</legend>
          <div className="q-plan-action-primary">
            <label><span>行动名称</span><input disabled={disabled} onChange={event => update(action.id, { title: event.target.value })} value={action.title} /></label>
            <label className="q-plan-criterion"><span>完成标准</span><textarea disabled={disabled} onChange={event => update(action.id, { completionStandard: event.target.value })} rows={3} value={action.completionStandard} /></label>
          </div>
          <div className="q-plan-action-meta">
            <label><span>责任人</span><input disabled={disabled} aria-label={`${action.title}的责任人`} onChange={event => update(action.id, { owner: event.target.value })} value={action.owner} /></label>
            <label><span>截止日期</span><DateInput disabled={disabled} onValueChange={dateValue => update(action.id, { dueDate: dateValue })} type="date" value={action.dueDate} /></label>
            <label className="q-plan-progress"><span><span>完成进度</span><b>{action.progress}%</b></span><input disabled={disabled} aria-label={`${action.title}完成进度`} max={100} min={0}
              onChange={event => update(action.id, { progress: Number(event.target.value) })} step={10} type="range" value={action.progress} /></label>
          </div>
        </fieldset>
        {quarters.length > 0 && <section aria-label={`${action.title || `行动 ${index + 1}`}季度检查点`} className="q-plan-checkpoints">
          <div className="q-plan-checkpoints-head">
            <h5>季度检查点</h5>
          </div>
          <div className="q-plan-checkpoints-grid">
            {quarters.map((quarter, quarterIndex) => <div className="q-plan-quarter-card" key={quarter.quarter}>
              <div className="q-plan-quarter-badge">{quarter.quarter}</div>
              <label>
                <span>阶段目标</span>
                <input
                  aria-label={`${action.title || `行动 ${index + 1}`}${quarter.quarter}阶段目标`}
                  disabled={disabled}
                  onChange={event => updateQuarter(quarterIndex, "milestone", event.target.value)}
                  placeholder="填写本季度里程碑目标"
                  value={quarter.milestone}
                />
              </label>
              <label>
                <span>交付物</span>
                <textarea
                  aria-label={`${action.title || `行动 ${index + 1}`}${quarter.quarter}交付物`}
                  disabled={disabled}
                  onChange={event => updateQuarter(quarterIndex, "deliverable", event.target.value)}
                  placeholder="填写验证产出或交付物"
                  rows={2}
                  value={quarter.deliverable}
                />
              </label>
            </div>)}
          </div>
        </section>}
      </article>;
    })}
    {!actions.length && <p className="q-empty-inline">这份计划尚未记录发展行动。</p>}
  </section>;
}
