'use client';

import { useId, useState } from 'react';
import { companyContextPresentation } from '../../lib/recruitment/companyContextPresentation';
import { Button } from '../components/ui/Button';
import type { RecruitmentAIAnalysis } from './recruitmentTypes';

const fitCategories = [
  { label: '匹配', overall: '较匹配', tone: 'match' },
  { label: '部分匹配', overall: '部分匹配', tone: 'partial' },
  { label: '待核验', overall: '信息不足', tone: 'pending' },
  { label: '不匹配', overall: '明显不匹配', tone: 'gap' },
] as const;

export function CompanyContextAssessment({ assessment, title }: { assessment: RecruitmentAIAnalysis['companyContextAssessment']; title: string }) {
  const sectionId = useId();
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [openDetails, setOpenDetails] = useState<ReadonlySet<number>>(() => new Set());
  const { summary, overallFit, factors } = companyContextPresentation(assessment);
  if (!summary && !overallFit && !factors.length) return null;

  const cards = factors.map(factor => {
    const judgment = factor.details.find(detail => detail.label === '适配判断')?.value;
    const question = factor.details.find(detail => detail.label === '核验问题')?.value;
    const details = factor.details.filter(detail => detail.label !== '适配判断' && detail.label !== '核验问题');
    const sourceLabel = [factor.source.title, factor.source.knowledgeId, factor.source.evidenceGrade].filter(Boolean).join(' · ');
    return { ...factor, judgment, question, details, sourceLabel };
  });
  const distribution = fitCategories.map(category => ({
    ...category,
    count: cards.filter(card => card.judgment === category.label).length,
  }));
  const overallTone = fitCategories.find(({ label, overall }) => overall === overallFit || label === overallFit)?.tone;
  const expandable = cards.flatMap((card, index) => card.details.length || card.sourceLabel ? [index] : []);
  const allExpanded = expandable.every(index => openDetails.has(index));
  const longSummary = summary.length >= 90;
  const summaryId = `${sectionId}-summary`;
  const factorsId = `${sectionId}-factors`;

  return <section className="ros-company-context">
    <header className="ros-context-head">
      <div className="ros-context-title">
        <h4>{title}</h4>
        {overallFit && <span className="ros-context-pill" data-fit={overallTone}>总体适配 {overallFit}</span>}
      </div>
      {expandable.length > 0 && <Button variant="secondary" size="small" aria-expanded={allExpanded} aria-controls={factorsId}
        onClick={() => setOpenDetails(new Set(allExpanded ? [] : expandable))}>
        {allExpanded ? '收起全部详情' : '展开全部详情'}
      </Button>}
    </header>
    {distribution.some(category => category.count > 0) && <div className="ros-context-distribution" role="group" aria-label="适配度分布">
      <div className="ros-context-bar" aria-hidden="true">
        {distribution.filter(category => category.count > 0).map(({ tone, count }) => <span key={tone} data-fit={tone} style={{ flexGrow: count }} />)}
      </div>
      <div className="ros-context-legend">
        {distribution.map(({ label, tone, count }) => <span className="ros-context-pill" data-fit={tone} key={tone}>{label} {count}</span>)}
      </div>
    </div>}
    {summary && <div className="ros-context-conclusion">
      <p id={summaryId} className={longSummary && !summaryExpanded ? 'is-clamped' : undefined}>{summary}</p>
      {longSummary && <Button variant="quiet" size="small" aria-expanded={summaryExpanded} aria-controls={summaryId}
        onClick={() => setSummaryExpanded(current => !current)}>{summaryExpanded ? '收起' : '展开结论'}</Button>}
    </div>}
    {cards.length > 0 && <div className="ros-context-factors" id={factorsId}>
      {cards.map((card, index) => {
        const tone = fitCategories.find(category => category.label === card.judgment)?.tone;
        return <article className="ros-context-factor" key={`${card.source.knowledgeId || 'context'}-${index}`} data-fit={tone}>
          {(card.title || card.importance) && <div className="ros-context-factor-title">
            {card.title && <h5>{card.title}</h5>}
            {card.importance && <span className="ros-context-pill">{card.importance}</span>}
          </div>}
          {card.judgment && <span className="ros-context-pill" data-fit={tone}>{card.judgment}</span>}
          {card.question && <p className="ros-context-question"><b>核验问题</b><span>{card.question}</span></p>}
          {(card.details.length > 0 || card.sourceLabel) && <details className="ros-context-details" open={openDetails.has(index)}
            onToggle={event => {
              const open = event.currentTarget.open;
              setOpenDetails(current => {
                if (current.has(index) === open) return current;
                const next = new Set(current);
                if (open) next.add(index);
                else next.delete(index);
                return next;
              });
            }}>
            <summary>查看要求与证据详情</summary>
            <dl>
              {card.details.map(detail => <div key={detail.label}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}
              {card.sourceLabel && <div><dt>背景资料来源</dt><dd>{card.sourceLabel}</dd></div>}
            </dl>
          </details>}
        </article>;
      })}
    </div>}
  </section>;
}
