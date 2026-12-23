import type { MailAnalysisVersion } from '../../lib/recruitment/mailAnalysisReport';
import { receivedLabel } from './resumeInboxView';

export function MailAnalysisHistory({versions}:{versions?:MailAnalysisVersion[]}) {
  if (!versions?.length) return null;
  return <section aria-label="简历分析历史">
    <h3 className="resume-review-section-title">分析历史（{versions.length}）</h3>
    {versions.map(report=>{
      const candidate=report.candidateSnapshot;
      const facts=[candidate.name,candidate.currentTitle,candidate.education,candidate.location,
        typeof candidate.experienceYears==='number' ? `${candidate.experienceYears} 年工作经验` : ''].filter(Boolean);
      const sections:Array<[string,string[]]>=[
        ['优势',report.strengths],['差距',report.gaps],['风险',report.risks],['项目亮点',report.projectHighlights],
        ['内部优势',report.swot.strengths],['内部劣势',report.swot.weaknesses],['外部机会',report.swot.opportunities],
        ['外部威胁',report.swot.threats],['待补充证据',report.missingEvidence],
      ];
      return <details className="resume-excerpt" key={report.id}>
        <summary>{report.jobTitle || '简历适配分析'} · {receivedLabel(report.generatedAt)}</summary>
        {facts.length>0 && <p>{facts.join(' · ')}</p>}
        {report.conclusion && <p><strong>{report.conclusion}</strong></p>}
        {report.summary && <p>{report.summary}</p>}
        {sections.filter(([,items])=>items.length>0).map(([title,items])=><div key={title}><h4>{title}</h4>
          <ul>{items.map((line,index)=><li key={index}>{line}</li>)}</ul></div>)}
      </details>;
    })}
  </section>;
}
