'use client';
import {SCORE_GUIDE,type AssessmentProfile} from '../../../lib/assessment/profile';
import {splitLead} from '../../../lib/assessment/reportPresentation';
import {AssessmentScoreFigure} from './AssessmentScoreFigure';

export function AssessmentOverview({profile}:{profile:AssessmentProfile}){
  const summary=splitLead(profile.summary),next=splitLead(profile.nextStep);
  return <section className="assessment-overview" aria-label="报告重点">
    <div className="assessment-overview-main">
      <section><h3>综合判断</h3><p className="assessment-key-conclusion">{summary.lead}</p>{summary.rest&&<p>{summary.rest}</p>}</section>
      <section className="assessment-direction-preview"><h3>优先探索的工作方向</h3>{profile.workDirections.length?<ol>{profile.workDirections.map(d=><li key={d.name}>{d.name}</li>)}</ol>:<p>先通过一次实际任务，看看哪些工作更适合你。</p>}</section>
      <p className="assessment-score-guide">{SCORE_GUIDE}</p>
    </div>
    <figure className="assessment-chart">
      <figcaption>八维潜力图</figcaption>
      <AssessmentScoreFigure profile={profile}/>
    </figure>
    <section className="assessment-next-action"><h3>下一步，先做这件事</h3><p><strong>{next.lead}</strong></p>{next.rest&&<p>{next.rest}</p>}</section>
  </section>;
}
