'use client';
import {POTENTIAL_DIMENSIONS,dimensionParagraph,type AssessmentProfile} from '../../../lib/assessment/profile';
import {SectionHeader} from '../../components/ui/SectionHeader';
import './assessment-brief.css';

export function AssessmentBrief({profile}:{profile:AssessmentProfile}){
  const label=(id:string)=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)?.label??id;
  return <div className="assessment-brief">
    {profile.calibration&&<section><SectionHeader headingLevel={3} title="表现、兴趣与潜力"/><dl className="assessment-condition-fields"><div><dt>已表现出的做法</dt><dd>{profile.calibration.demonstrated}</dd></div><div><dt>兴趣与偏好</dt><dd>{profile.calibration.preferences}</dd></div><div><dt>待实践检验的潜力</dt><dd>{profile.calibration.hypotheses}</dd></div></dl></section>}
    <section><SectionHeader headingLevel={3} title="八个维度，看见你的潜力组合"/>
      <div className="assessment-dimensions">{profile.dimensions.map(d=>
        <section className="assessment-dimension" key={d.id}>
          <div className="assessment-dimension-heading">
            <h4>{label(d.id)}</h4>
            <div className="assessment-dimension-score">{d.score===null?<strong>未评分</strong>:<><strong>{d.score}</strong><span> / 5</span></>}</div>
          </div>
          <p>{dimensionParagraph(d)}</p>
        </section>
      )}</div>
    </section>
    {profile.workDirections.length>0&&<section><SectionHeader headingLevel={3} title="适合探索的工作方向"/>
      {profile.workDirections.map((d,i)=><section className="assessment-direction" key={d.name}>
        <h4>{i+1}. {d.name}</h4><p>岗位举例：{d.roles.join('、')}</p><p>{d.fit}</p>
        <p className="assessment-meta">能力组合：{d.dimensionIds.map(label).join(' · ')}</p>
        {d.tradeoff&&<p>方向取舍：{d.tradeoff}</p>}
        <dl className="assessment-direction-fields"><div><dt>适合承担的工作</dt><dd><ul>{d.tasks.map(task=><li key={task}>{task}</li>)}</ul></dd></div><div><dt>发挥条件</dt><dd>{d.environment}</dd></div><div><dt>需要补足</dt><dd>{d.gap}</dd></div><div><dt>四周验证任务</dt><dd>{d.experiment}</dd></div><div><dt>观察这些信号</dt><dd>{d.successSignal}</dd></div>{d.stopSignal&&<div><dt>调整方向的信号</dt><dd>{d.stopSignal}</dd></div>}</dl>
      </section>)}
    </section>}
    <section><SectionHeader headingLevel={3} title="让潜力发挥的条件"/><dl className="assessment-work-conditions"><div><dt>能量来源</dt><dd>{profile.conditions.energizers}</dd></div><div><dt>容易消耗</dt><dd>{profile.conditions.drainers}</dd></div><div><dt>合作方式</dt><dd>{profile.conditions.collaboration}</dd></div></dl></section>
  </div>;
}
