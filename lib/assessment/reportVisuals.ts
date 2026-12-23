import {POTENTIAL_DIMENSIONS,type AssessmentProfile} from './profile';

export function dimensionChartRows(profile:AssessmentProfile){
  return POTENTIAL_DIMENSIONS.map(d=>{
    const score=profile.dimensions.find(item=>item.id===d.id)?.score;
    const value=typeof score==='number'&&Number.isFinite(score)&&score>=1&&score<=5?score:null;
    return {id:d.id,label:d.label,score:value,percent:value===null?null:value/5*100,display:value===null?'未评分':`${value} / 5`};
  });
}
