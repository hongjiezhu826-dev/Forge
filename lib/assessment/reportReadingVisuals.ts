import {POTENTIAL_DIMENSIONS,type AssessmentProfile} from './profile';
import type {ReportBlock} from './reportPresentation';

export type ReadingVisualCell={label:string;text?:string;items?:string[]};
export type ReadingVisual={kind:'directions'|'conditions'|'practice';title:string;rows:Array<{title:string;cells:ReadingVisualCell[]}>};
export type ReadingVisualInsert={afterId:string;visual:ReadingVisual};

// Uses only the saved profile. No new interpretation, scores, requests, or changes to the report.
export function reportVisualInserts(blocks:ReportBlock[],profile:AssessmentProfile|undefined):ReadingVisualInsert[]{
 if(!profile)return [];
 const visuals:ReadingVisual[]=[
  {kind:'directions',title:'工作方向对照',rows:profile.workDirections.map(d=>({title:d.name,cells:[{label:'可以带过去的能力',items:d.dimensionIds.map(id=>POTENTIAL_DIMENSIONS.find(dim=>dim.id===id)!.label)},{label:'适合着手的任务',items:d.tasks},{label:'发挥条件',text:d.environment}]}))},
  {kind:'conditions',title:'让投入更可持续',rows:[{title:'能量与合作条件',cells:[{label:'带来能量',text:profile.conditions.energizers},{label:'容易消耗',text:profile.conditions.drainers},{label:'需要的合作',text:profile.conditions.collaboration}]}]},
  {kind:'practice',title:'把方向变成一次尝试',rows:profile.workDirections.map(d=>({title:d.name,cells:[{label:'开始尝试',text:d.experiment},{label:'观察反馈',text:d.successSignal},...(d.stopSignal?[{label:'适时调整',text:d.stopSignal}]:[])]}))},
 ];
 let length=0;const candidates:Array<{id:string;progress:number;heading:string;opening:boolean}>=[];let heading='',opening=true;
 for(const block of blocks){if(block.kind==='heading'){heading=block.text;opening=true;continue;}length+=block.text.length;if(block.kind==='paragraph'||block.kind==='takeaway'){candidates.push({id:block.id,progress:length,heading,opening});opening=false;}}
 if(!candidates.length)return [];
 const used=new Set<string>(),targets=[.4,.65,.88],topics=[/方向|职业|工作选择/u,/能量|发挥条件|合作|环境/u,/尝试|实践|行动|练习/u];
 return visuals.flatMap((visual,index)=>{
  if(!visual.rows.length)return [];
  const available=candidates.filter(c=>!used.has(c.id));if(!available.length)return [];
  const related=available.filter(c=>c.opening&&topics[index].test(c.heading));
  // Do not move a missing direction or practice chapter into an unrelated section.
  if(visual.kind!=='conditions'&&!related.length&&blocks.some(b=>b.kind==='heading'))return [];
  const pool=related.length?related:available;
  const anchor=pool.reduce((best,c)=>Math.abs(c.progress/length-targets[index])<Math.abs(best.progress/length-targets[index])?c:best);
  used.add(anchor.id);return [{afterId:anchor.id,visual}];
 });
}
