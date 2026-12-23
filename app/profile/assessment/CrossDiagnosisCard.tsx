'use client';
import type { ReactNode } from 'react';
import { AlertTriangle, Compass, Sparkles } from 'lucide-react';
import type { CrossDiagnosis } from '../../../lib/assessment/ceiling/contracts';
import { StatusTag, type StatusTagProps } from '../../components/ui/StatusTag';

const TONE_MAP: Record<CrossDiagnosis['badgeTone'], NonNullable<StatusTagProps['status']>> = {
  star: 'success',
  alert: 'danger',
  growth: 'info',
  steady: 'neutral',
  neutral: 'draft',
};

export function CrossDiagnosisCard({
  diagnosis,
  action,
}: {
  diagnosis: CrossDiagnosis;
  action?: ReactNode;
}) {
  const Icon = diagnosis.isMisfitAlert ? AlertTriangle : diagnosis.badgeTone === 'star' ? Sparkles : Compass;
  return (
    <section
      className="ceiling-cross-card"
      data-alert={diagnosis.isMisfitAlert ? 'true' : 'false'}
      aria-label="潜能上限与潜能发挥度双测交叉诊断"
    >
      <header className="ceiling-cross-header">
        <div className="ceiling-cross-title">
          <Icon size={18} aria-hidden="true" />
          <h3>双测交叉诊断 · {diagnosis.title}</h3>
          <StatusTag status={TONE_MAP[diagnosis.badgeTone]}>
            {diagnosis.isMisfitAlert ? '岗位压制预警' : diagnosis.title.split(' · ')[0]}
          </StatusTag>
        </div>
        {action}
      </header>

      <div className="ceiling-cross-metrics">
        <div className="ceiling-cross-metric">
          <span className="ceiling-cross-metric-label">工具二 · 潜能上限</span>
          <strong>
            {diagnosis.ceilingLabel}
            {diagnosis.ceilingAverage !== null && <span className="ceiling-score-pill">{diagnosis.ceilingAverage.toFixed(2)} / 5</span>}
          </strong>
        </div>
        <div className="ceiling-cross-metric">
          <span className="ceiling-cross-metric-label">工具一 · 潜能发挥度</span>
          <strong>
            {diagnosis.fulfillmentLabel}
            {diagnosis.fulfillmentAverage !== null && <span className="ceiling-score-pill">{diagnosis.fulfillmentAverage.toFixed(2)} / 5</span>}
          </strong>
        </div>
      </div>

      <div className="ceiling-cross-copy">
        <p><strong>交叉解读：</strong>{diagnosis.diagnosis}</p>
        <p><strong>行动建议：</strong>{diagnosis.actionAdvice}</p>
      </div>
    </section>
  );
}
