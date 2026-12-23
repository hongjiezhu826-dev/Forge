import type {AssessmentProfile} from '../../../lib/assessment/profile';
import {gridPolygon,rings,scoreFigure,starWidths,SCORE_VISUAL_CSS} from '../../../lib/assessment/scoreFigure';

export function AssessmentScoreFigure({profile}:{profile:AssessmentProfile}){
  const {rows,radar}=scoreFigure(profile);
  return <div className="potential-viz">
    <style>{SCORE_VISUAL_CSS}</style>
    <div className="viz-layout" data-partial={!radar||undefined}>
      {radar&&<div className="viz-radar" role="img" aria-label="八维得分雷达图，中心为零，最外圈为五分。各项数值见评分列表。">
        {[...rings].reverse().map(w=><i key={w} className="viz-ring" style={{width:w,clipPath:gridPolygon}}/>)}
        {radar.axes.map(a=><i key={a.id} className="viz-spoke" style={{transform:'rotate('+a.axis+')'}}/>)}
        <i className="viz-shape" style={{clipPath:radar.shape}}/>
        {radar.axes.map(a=><i key={a.id} className="viz-edge" style={{left:a.x,top:a.y,width:a.width,transform:'rotate('+a.angle+')'}}/>)}
        {radar.axes.map(a=><i key={a.id} className="viz-mark" style={{left:a.x,top:a.y}}/>)}
        {radar.axes.map((a,i)=><span key={a.id} className="viz-axis" data-side={i===2?'right':i===6?'left':undefined} style={{left:a.labelX,top:a.labelY}}>{a.short}</span>)}
      </div>}
      <ol className="viz-scores" aria-label="八个维度的评分">
        {rows.map(({id,label,score})=><li key={id} className="score-row" data-missing={score===null||undefined}>
          <span>{label}</span>
          {score!==null&&<span className="viz-stars" aria-hidden="true">
            {starWidths(score).map((width,i)=><i key={i} className="viz-star"><i style={{width}}/></i>)}
          </span>}
          <strong aria-label={score===null?undefined:score+' / 5'}>{score??'未评分'}</strong>
        </li>)}
      </ol>
    </div>
  </div>;
}
