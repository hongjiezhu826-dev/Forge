import {reportNarrative} from './reportPresentation';
import type {AssessmentReport} from './contracts';
import {assessmentBriefText} from './profile';
export function assessmentReportText(report:AssessmentReport,generatedAt:string){
  const sections=['个人测评报告',`生成时间：${new Date(generatedAt).toLocaleString('zh-CN',{hour12:false})}`,`正文汉字数：${report.characterCount}`];
  if(report.profile)sections.push(assessmentBriefText(report.profile),'展开分析');
  sections.push(reportNarrative(report.narrative));
  return sections.join('\n\n').replace(/^#{1,3}\s*/gm,'').replace(/\*\*/g,'');
}
