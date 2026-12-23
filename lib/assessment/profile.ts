import {isScenarioId} from './scenarioPool';

export const POTENTIAL_DIMENSIONS=[
  {id:'mental',label:'心智敏锐度',focus:'识别约束、拆解复杂问题、连接不同信息，比较替代解释。',source:'元能力；人才盘点的新工具；学习明锐度研究'},
  {id:'people',label:'人际敏锐度',focus:'理解他人的目标和约束，调整沟通方式，借助不同经验共同学习。',source:'元能力；学习明锐度研究'},
  {id:'change',label:'变革敏锐度',focus:'面对陌生或变化情境主动试验，检验假设、管理风险并调整路径。',source:'元能力；人才盘点的新工具'},
  {id:'results',label:'结果推进',focus:'在模糊条件下拆出可执行步骤、协调资源和复盘反馈；结果单列，不能用业绩反推学习能力。',source:'元能力；学习明锐度研究'},
  {id:'selfAwareness',label:'自我认知',focus:'识别优势、局限、情境影响与代价，接受不同反馈并校准判断。',source:'人才盘点的新工具；学习明锐度研究'},
  {id:'transfer',label:'学习迁移',focus:'从本人及他人经验提炼方法，辨别适用条件，迁移到不同任务并根据反馈修正。',source:'元能力；学习明锐度研究'},
  {id:'energy',label:'内在驱动与持续投入',focus:'自然兴趣、做事后的能量、持续练习与恢复边界；擅长但耗竭不能算高内在驱动。',source:'成长的斜率 读书卡片'},
  {id:'creation',label:'创造与主动探索',focus:'自主寻找问题、提出新视角、形成作品或方法，并检验实际价值；怪癖和表达新奇本身不加分。',source:'成长的斜率 读书卡片；人才盘点的新工具'},
] as const;
export type PotentialDimensionId=typeof POTENTIAL_DIMENSIONS[number]['id'];
export type ScoreBasis='preference'|'proposal'|'action';
export type PotentialDimension={basis?:ScoreBasis;id:PotentialDimensionId;score:number|null;judgment:string;evidence:Array<{answerId:string;observation:string}>;development?:string;boundary?:string;alternative?:string};
export type WorkDirection={name:string;roles:string[];tasks:string[];dimensionIds:PotentialDimensionId[];fit:string;environment:string;gap:string;experiment:string;successSignal:string;tradeoff?:string;stopSignal?:string;evidence?:Array<{answerId:string;observation:string}>};
export type AssessmentProfile={analysisVersion?:2|3;calibration?:{demonstrated:string;preferences:string;hypotheses:string};summary:string;dimensions:PotentialDimension[];workDirections:WorkDirection[];conditions:{energizers:string;drainers:string;collaboration:string};nextStep:string};
export function dimensionParagraph({judgment,development,basis}:PotentialDimension){
  const text=judgment.trim().replace(/\s*[\r\n]+\s*/g,'');
  // Historical reports stored advice separately. New reviews are one complete paragraph.
  const note=basis==='preference'?'偏好参考分，证据较弱。':basis==='proposal'?'本项依据具体设想评估，尚待实践验证。':'';
  if(development===undefined)return note+text;
  const advice=development.trim().replace(/\s*[\r\n]+\s*/g,'');
  return note+text+(/[。！？…”’」』.!?；，：]$/u.test(text)?'':'。')+advice;
}
export const SUBSTANTIVE_MIN_DIMENSIONS=5;
export function meanDimensionScore(scores:readonly (number|null)[]){
  let sum=0;
  for(const score of scores){
    if(score===null)return null;
    sum+=score;
  }
  return scores.length===POTENTIAL_DIMENSIONS.length?Math.round(sum*100/POTENTIAL_DIMENSIONS.length)/100:null;
}
export function effectiveOverallScore(dimensions:readonly Pick<PotentialDimension,'score'|'basis'>[]){
  const scores=dimensions.map(d=>d.score);
  const fullMean=meanDimensionScore(scores);
  if(fullMean===null)return null;
  const substantive=dimensions.filter(d=>d.basis!=='preference');
  if(substantive.length>=SUBSTANTIVE_MIN_DIMENSIONS&&substantive.length<POTENTIAL_DIMENSIONS.length){
    const sum=substantive.reduce((total,d)=>total+(d.score as number),0);
    return Math.round(sum*100/substantive.length)/100;
  }
  return fullMean;
}
export function overallScore(profile:AssessmentProfile){
  const score=effectiveOverallScore(profile.dimensions);
  return score===null?null:score.toFixed(2);
}
export const SCORE_FORMULA='八个维度各占 12.5%，按原分取平均，保留两位小数。';
export function scoreFormulaFor(profile?:Pick<AssessmentProfile,'dimensions'>|null){
  if(!profile||profile.dimensions.length!==POTENTIAL_DIMENSIONS.length||profile.dimensions.some(d=>d.score===null))return SCORE_FORMULA;
  const substantive=profile.dimensions.filter(d=>d.basis!=='preference').length;
  if(substantive>=SUBSTANTIVE_MIN_DIMENSIONS&&substantive<POTENTIAL_DIMENSIONS.length){
    return `综合分按有访谈行为或方案依据的 ${substantive}/8 项维度等权平均，保留两位小数；其余 ${POTENTIAL_DIMENSIONS.length-substantive} 项仅含迫选偏好参考，不拉低综合分。`;
  }
  return SCORE_FORMULA;
}
export const SCORE_GUIDE='评分依据本次自述中体现的方法质量，范围 1—5 分，允许半分。1 分：尚未体现可用方法；2 分：已有局部方法，对目标或反馈的处理尚不完整；3 分：方法适合任务，能检查并调整；4 分：能在复杂约束下作出取舍、调整方法并检验；5 分：能深入整合信息，检验替代解释，说明方法的适用条件。不按故事数量、篇幅或选项编号计分。分数用于发展探索，不代表人群排名或职业资格。';
export function excessiveEnglish(text:string){
  const count=(s:string,re:RegExp)=>(s.match(re)??[]).length;
  const latin=count(text,/[A-Za-z]/g),han=count(text,/\p{Script=Han}/gu);
  return latin>0&&(han===0||latin>Math.max(40,han*0.12)||text.split(/\n\s*\n/).some(p=>count(p,/[A-Za-z]/g)>Math.max(40,count(p,/\p{Script=Han}/gu)*0.5)));
}
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('测评简报格式无效。');return v as Record<string,unknown>;}
// Only fixed schema paths and allowed keys enter repair hints; unknown keys may themselves contain private text.
function fields(v:Record<string,unknown>,keys:string[],path:string){if(Object.keys(v).some(k=>!keys.includes(k)))throw new Error(`${path} 包含未知字段。仅允许字段：${keys.join('、')}；删除其余字段。`);}
function text(v:unknown,min=20,max=900,field='测评简报'){if(typeof v!=='string'||v.trim().length<min||v.length>max||excessiveEnglish(v))throw new Error(`${field}须为 ${min}—${max} 字的中文为主的具体分析。`);return v.trim();}
export const PROFILE_COLLECTION_LIMITS={dimensions:[8,8],dimensionEvidence:[1,5],workDirections:[0,3],roles:[1,4],tasks:[2,4],dimensionIds:[2,5],directionEvidence:[1,3]} as const;
function list(v:unknown,min:number,max:number,field:string){if(!Array.isArray(v)||v.length<min||v.length>max)throw new Error(`${field} 须为含 ${min}—${max} 项的数组，当前${Array.isArray(v)?`为 ${v.length} 项`:'不是数组'}。`);return v;}
function ids(v:unknown,field:string){const values=list(v,...PROFILE_COLLECTION_LIMITS.dimensionIds,field);if(values.some(x=>!POTENTIAL_DIMENSIONS.some(d=>d.id===x))||new Set(values).size!==values.length)throw new Error(`${field} 须使用不重复的有效维度编号。`);return values as PotentialDimensionId[];}
/** Safe field paths and constraints only: no answers or model prose in repair hints. */
export function profileTextRepairHints(value:unknown):string[]{
  if(!value||typeof value!=='object'||Array.isArray(value))return [];
  const v=value as Record<string,unknown>,issues:string[]=[];
  const checkValue=(val:unknown,path:string,min:number,max:number)=>{
    if(v.analysisVersion===3&&min>=20)min=1;
    if(typeof val!=='string'||val.trim().length<min||val.length>max||excessiveEnglish(val))issues.push(`${path}：字符串，${min}—${max} 字，中文为主`);
  };
  const check=(obj:unknown,path:string,spec:Record<string,[number,number]>)=>{
    if(!obj||typeof obj!=='object'||Array.isArray(obj))return;
    for(const [key,[min,max]] of Object.entries(spec)){
      const val=(obj as Record<string,unknown>)[key];
      checkValue(val,`${path}${key}`,min,max);
    }
  };
  check(v,'',{summary:[100,1800],nextStep:[40,1200]});
  if(v.analysisVersion===2||v.analysisVersion===3)check(v.calibration,'calibration.',{demonstrated:[30,900],preferences:[30,900],hypotheses:[30,900]});
  if(Array.isArray(v.dimensions))v.dimensions.slice(0,8).forEach((d,index)=>{
    check(d,`dimensions[${index}].`,{judgment:[v.analysisVersion===3?120:30,v.analysisVersion===3?1800:900],...(v.analysisVersion===3&&d?.development===undefined?{}:{development:[20,1200] as [number,number]}),...(v.analysisVersion===2?{boundary:[20,900] as [number,number],alternative:[20,900] as [number,number]}:{})});
  });
  if(Array.isArray(v.workDirections))v.workDirections.slice(0,3).forEach((d,index)=>{
    check(d,`workDirections[${index}].`,{fit:[v.analysisVersion===3?120:30,v.analysisVersion===3?1800:900],environment:[20,900],gap:[20,900],experiment:[30,900],successSignal:[20,900],...([2,3].includes(v.analysisVersion as number)?{tradeoff:[20,900] as [number,number],stopSignal:[20,900] as [number,number]}:{})});
    if(d&&typeof d==='object'&&!Array.isArray(d)){
      for(const [key,min,max] of [['tasks',4,250],['roles',2,60]] as const){
        const values=(d as Record<string,unknown>)[key];
        if(Array.isArray(values))values.slice(0,4).forEach((value,i)=>checkValue(value,`workDirections[${index}].${key}[${i}]`,min,max));
      }
    }
  });
  check(v.conditions,'conditions.',{energizers:[20,900],drainers:[20,900],collaboration:[20,900]});
  return issues;
}
/** Collect every repairable collection error in one pass; paths and counts contain no private prose. */
export function profileRepairHints(value:unknown):string[]{
  const issues=profileTextRepairHints(value);
  if(!value||typeof value!=='object'||Array.isArray(value))return ['根字段须为 JSON 对象。'];
  const v=value as Record<string,unknown>;
  const check=(val:unknown,path:string,min:number,max:number)=>{
    if(!Array.isArray(val)||val.length<min||val.length>max)issues.push(`${path}：数组，${min}—${max} 项，当前${Array.isArray(val)?val.length+' 项':'不是数组'}`);
  };
  check(v.dimensions,'dimensions',...PROFILE_COLLECTION_LIMITS.dimensions);
  check(v.workDirections,'workDirections',...PROFILE_COLLECTION_LIMITS.workDirections);
  if(Array.isArray(v.dimensions))v.dimensions.slice(0,8).forEach((d,index)=>{
    if(!d||typeof d!=='object'||Array.isArray(d)){issues.push(`dimensions[${index}]：对象`);return;}
    check(d.evidence,`dimensions[${index}].evidence`,d.score===null?0:PROFILE_COLLECTION_LIMITS.dimensionEvidence[0],PROFILE_COLLECTION_LIMITS.dimensionEvidence[1]);
  });
  if(Array.isArray(v.workDirections))v.workDirections.slice(0,3).forEach((d,index)=>{
    if(!d||typeof d!=='object'||Array.isArray(d)){issues.push(`workDirections[${index}]：对象`);return;}
    for(const key of ['roles','tasks','dimensionIds'] as const){const [min,max]=PROFILE_COLLECTION_LIMITS[key];check(d[key],`workDirections[${index}].${key}`,min,max);}
    if(v.analysisVersion===2||v.analysisVersion===3)check(d.evidence,`workDirections[${index}].evidence`,...PROFILE_COLLECTION_LIMITS.directionEvidence);
  });
  return issues;
}
const fixedSourceId=/^(?:context|b(?:0[1-9]|[12]\d|3[0-6])|q(?:0[1-9]|1\d|2[0-4])|scenario1|experience[12]|learningCurve|energyGain|energyCost|flow|shadow|followup-(?:[1-9]|10))$/;
const isSourceId=(id:string)=>fixedSourceId.test(id)||isScenarioId(id);
export function validateAssessmentProfile(value:unknown,availableEvidence?:readonly string[]):AssessmentProfile{
  const v=object(value);fields(v,['analysisVersion','calibration','summary','dimensions','workDirections','conditions','nextStep'],'root');
  if(v.analysisVersion!==undefined&&v.analysisVersion!==2&&v.analysisVersion!==3)throw new Error('测评分析版本无效。');
  const calibrated=v.analysisVersion===2||v.analysisVersion===3;
  const integrated=v.analysisVersion===3;
  const contentText=(value:unknown,min=20,max=900,field='测评简报')=>text(value,integrated&&min>=20?1:min,max,field);
  const calibration=calibrated?(()=>{const c=object(v.calibration);fields(c,['demonstrated','preferences','hypotheses'],'calibration');return {demonstrated:contentText(c.demonstrated,30,900,'calibration.demonstrated'),preferences:contentText(c.preferences,30,900,'calibration.preferences'),hypotheses:contentText(c.hypotheses,30,900,'calibration.hypotheses')};})():undefined;
  const dimensions=list(v.dimensions,...PROFILE_COLLECTION_LIMITS.dimensions,'dimensions').map((entry,index)=>{
    const d=object(entry);fields(d,['id','score','basis','confidence','judgment','evidence','development','boundary','alternative'],`dimensions[${index}]`);
    // Historical confidence labels are accepted for reading, but never returned or displayed.
    if(!POTENTIAL_DIMENSIONS.some(p=>p.id===d.id))throw new Error('测评维度无效。');
    if(d.score!==null&&(typeof d.score!=='number'||!Number.isFinite(d.score)||d.score<1||d.score>5||d.score*2%1!==0))throw new Error('测评维度评分无效。');
    const evidence=list(d.evidence,d.score===null?0:PROFILE_COLLECTION_LIMITS.dimensionEvidence[0],PROFILE_COLLECTION_LIMITS.dimensionEvidence[1],`dimensions[${index}].evidence`).map((entry,evidenceIndex)=>{const e=object(entry);fields(e,['answerId','observation'],`dimensions[${index}].evidence[${evidenceIndex}]`);if(typeof e.answerId!=='string'||!isSourceId(e.answerId)||availableEvidence&&!availableEvidence.includes(e.answerId))throw new Error('测评依据未对应有效作答。');return {answerId:e.answerId,observation:contentText(e.observation,12,500)};});
    if(new Set(evidence.map(e=>e.answerId)).size!==evidence.length)throw new Error('测评依据重复。');
    if(v.analysisVersion===2&&typeof d.score==='number'&&d.score>=4&&evidence.filter(e=>!/^(context|scenario|b\d|q\d)/.test(e.answerId)).length<2)throw new Error('高分须结合至少两项实际经历或追问，不能仅由情境选择得出。');
    if(d.basis!==undefined&&d.basis!=='preference'&&d.basis!=='proposal'&&d.basis!=='action')throw new Error('测评依据类型无效。');
    return {...(d.basis===undefined?{}:{basis:d.basis as ScoreBasis}),id:d.id as PotentialDimensionId,score:d.score as number|null,judgment:contentText(d.judgment,integrated?120:30,integrated?1800:900,`${d.id}.judgment`),evidence,...(integrated&&d.development===undefined?{}:{development:contentText(d.development,20,1200,`${d.id}.development`)}),...(v.analysisVersion===2?{boundary:contentText(d.boundary,20,900,`${d.id}.boundary`),alternative:contentText(d.alternative,20,900,`${d.id}.alternative`)}:{})};
  });
  if(new Set(dimensions.map(d=>d.id)).size!==8)throw new Error('测评维度重复。');
  const workDirections=list(v.workDirections,...PROFILE_COLLECTION_LIMITS.workDirections,'workDirections').map((entry,index)=>{const d=object(entry),path=`workDirections[${index}]`;fields(d,['name','roles','tasks','dimensionIds','fit','environment','gap','experiment','successSignal','tradeoff','stopSignal','evidence'],path);const evidence=calibrated?list(d.evidence,...PROFILE_COLLECTION_LIMITS.directionEvidence,`${path}.evidence`).map((entry,evidenceIndex)=>{const e=object(entry);fields(e,['answerId','observation'],`${path}.evidence[${evidenceIndex}]`);if(typeof e.answerId!=='string'||!isSourceId(e.answerId)||availableEvidence&&!availableEvidence.includes(e.answerId))throw new Error('工作方向依据未对应有效作答。');return {answerId:e.answerId,observation:contentText(e.observation,12,500)};}):undefined;if(evidence&&new Set(evidence.map(e=>e.answerId)).size!==evidence.length)throw new Error('工作方向依据重复。');return {name:contentText(d.name,4,60),roles:list(d.roles,...PROFILE_COLLECTION_LIMITS.roles,`${path}.roles`).map(x=>contentText(x,2,60)),tasks:list(d.tasks,...PROFILE_COLLECTION_LIMITS.tasks,`${path}.tasks`).map(x=>contentText(x,4,250,'工作方向 tasks')),dimensionIds:ids(d.dimensionIds,`${path}.dimensionIds`),fit:contentText(d.fit,integrated?120:30,integrated?1800:900),environment:contentText(d.environment),gap:contentText(d.gap),experiment:contentText(d.experiment,30),successSignal:contentText(d.successSignal),...(calibrated?{tradeoff:contentText(d.tradeoff),stopSignal:contentText(d.stopSignal),evidence}:{})};});
  if(new Set(workDirections.map(d=>d.name)).size!==workDirections.length)throw new Error('工作方向重复。');
  const c=object(v.conditions);fields(c,['energizers','drainers','collaboration'],'conditions');
  return {...(calibrated?{analysisVersion:v.analysisVersion as 2|3,calibration}:{}),summary:contentText(v.summary,100,1800),dimensions:POTENTIAL_DIMENSIONS.map(d=>dimensions.find(p=>p.id===d.id)!),workDirections,conditions:{energizers:contentText(c.energizers),drainers:contentText(c.drainers),collaboration:contentText(c.collaboration)},nextStep:contentText(v.nextStep,40,1200)};
}
export function assessmentBriefText(profile:AssessmentProfile){
  const label=(id:PotentialDimensionId)=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)!.label;
  const overall=overallScore(profile);
  return [...(overall===null?[]:['## 综合分 '+overall+' / 5',scoreFormulaFor(profile)]),'## 综合判断',profile.summary,...(profile.calibration?['### 已表现出的做法',profile.calibration.demonstrated,'### 兴趣与偏好',profile.calibration.preferences,'### 待实践检验的潜力',profile.calibration.hypotheses]:[]),'## 维度评估',SCORE_GUIDE,...profile.dimensions.flatMap(d=>[`### ${label(d.id)} · ${d.score===null?'未评分':`${d.score} / 5`}`,dimensionParagraph(d)]),'## 潜力适合的工作方向',...(profile.workDirections.length?[]:['先通过一次实际任务，看看哪些工作更适合你。']),...profile.workDirections.flatMap((d,i)=>[`### ${i+1}. ${d.name}`,`岗位举例：${d.roles.join('、')}`,`适合承担：${d.tasks.join('；')}`,`能力组合：${d.dimensionIds.map(label).join('、')}`,d.fit,...(d.tradeoff?[`方向取舍：${d.tradeoff}`]:[]),`适合环境：${d.environment}`,`需补足：${d.gap}`,`验证任务：${d.experiment}`,`观察信号：${d.successSignal}`,...(d.stopSignal?[`调整方向的信号：${d.stopSignal}`]:[])]),'## 让潜力发挥的条件',`能量来源：${profile.conditions.energizers}`,`容易消耗：${profile.conditions.drainers}`,`合作方式：${profile.conditions.collaboration}`,'## 下一步',profile.nextStep].join('\n\n');
}
