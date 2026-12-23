import {shanghaiDate} from './contracts';

export type CommunicationFields={frequency:string;channel:string;content:string;assignee:string};
export type CommunicationPlan=CommunicationFields&{
  stakeholderId:string;name:string;quadrant:string;revision:number;sourceScoreRevision:number;
  currentScoreRevision:number;needsReview:boolean;saved:boolean;
};
export function communicationCandidate(score:{power:number;support:number}){
  if(score.power>=5&&score.support>=5)return {quadrant:'重点管理',frequency:'每周',channel:'一对一沟通',content:'核对关键进展、决策与所需支持'};
  if(score.power>=5)return {quadrant:'争取转化',frequency:'每两周',channel:'专项汇报',content:'核对关注事项、事实依据及下一步安排'};
  if(score.support>=5)return {quadrant:'保持满意',frequency:'每月',channel:'进展同步',content:'同步成果与后续参与安排'};
  return {quadrant:'日常观察',frequency:'里程碑节点',channel:'进展通报',content:'通报里程碑成果和相关变化'};
}
export function contactGap(referenceDate:string,now:string,thresholdDays:number){
  const days=Math.max(0,Math.round((Date.parse(shanghaiDate(new Date(now)))-Date.parse(referenceDate))/86400000));
  return {days,overdue:days>thresholdDays};
}
