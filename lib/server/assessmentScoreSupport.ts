import type {AssessmentProfile,ScoreBasis} from '../assessment/profile';
import type {ActionEvidence} from './assessmentActionEvidence';
import type {BehaviorAnalysis} from './assessmentBehaviorAnalysis';
import {isQualityScore,PREFERENCE_LIMIT,PROPOSAL_LIMIT} from './assessmentQuality';

type Source={id:string;answer:string;kind:string};
const answered=(source:Source)=>Boolean(source.answer.trim())&&source.answer.trim()!=='暂不回答';

/** One reference per source; generation can repeat the same ID for action and feedback. */
export function uniqueGeneratedReferences(value:unknown):unknown{
 if(!value||typeof value!=='object'||Array.isArray(value))return value;
 const v=value as Record<string,unknown>;
 const collection=(rows:unknown)=>Array.isArray(rows)?rows.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row))return row;
  const d=row as Record<string,unknown>;
  if(!Array.isArray(d.evidence))return row;
  const seen=new Set<string>();
  return {...d,evidence:d.evidence.filter(e=>{
   if(!e||typeof e!=='object'||typeof e.answerId!=='string')return true;
   if(seen.has(e.answerId))return false;
   seen.add(e.answerId);return true;
  })};
 }):rows;
 return {...v,dimensions:collection(v.dimensions),workDirections:collection(v.workDirections)};
}

function supportedFactScore(facts:ActionEvidence['facts']){
 const qualified=facts.filter(f=>f.quality&&isQualityScore(f.quality.score)&&typeof f.quality.rationale==='string'&&f.quality.rationale.trim()
  &&(f.quality.score<3||Boolean(f.method)));
 const scores=qualified.map(f=>f.quality.score);
 if(!scores.length)return {scores,maximum:0,mode:'none' as const};
 const baseMax=Math.max(...scores);
 // Repeated ineffective-only actions remain bounded so clear failures never inflate.
 if(qualified.every(f=>f.effectiveness==='ineffective'))return {scores,maximum:Math.min(2.5,baseMax),mode:'weak-action' as const};
 // Any verified real action with concrete method unlocks full 1-5 holistic analytic rubric scoring in Stage 2.
 if(qualified.some(f=>Boolean(f.method)))return {scores,maximum:5,mode:'action-full' as const};
 // Verified real action without a separate method quote supports up to 3.5.
 return {scores,maximum:Math.max(3.5,baseMax),mode:'action-partial' as const};
}

const FABRICATED_ROLE_JARGON=/(?:改法|试点|试验|小范围|核验|验真|复盘|交接|切换|沉淀|带教|指引|手册|模板|材料|工具落地|根因|卡点|上线验收|一线教练|新手|规则配置|数据逻辑|经验验证|实施验证|保障支持|控制分析|规范编写|评估支持|案例开发|案例设计|训练设计|岗位训练|标准设计|改善项目|改进顾问|项目履约)/u;
const FABRICATED_ROLE_SUFFIX=/(?:引导员|协调人|支持岗|分析岗|开发人员|设计人员|制定专员|支持专员|诊断专员|沉淀专员|编写专员|配置专员|测试助理|复盘助理|试点助理|试验协调员|验证协调员|落地协调员|履约协调员|模板管理员)$/u;

/** Reject prose-concatenated fabricated job titles while accepting standard real-world roles (including HR and cross-functional titles). */
export function fabricatedRoleReason(role:string):string|null{
 const parts=role.split(/[\/／]/u).map(part=>part.trim()).filter(Boolean);
 if(!parts.length)return '岗位名称不能为空';
 for(const part of parts){
  const core=part.replace(/[（(][^）)]{1,12}[）)]/gu,'').replace(/\s+/g,'');
  if(!core)return `「${role}」缺少岗位名称`;
  if(/[的或]/u.test(core))return `「${role}」像句子拼接而非真实招聘岗位名`;
  if(core.length>9)return `「${role}」过长且像行为短语拼接，请改为 2—7 字的真实企业通用标准岗位名`;
  if(FABRICATED_ROLE_JARGON.test(core)||FABRICATED_ROLE_SUFFIX.test(core))return `「${role}」像答卷行为拼接出的生造岗名，请替换为招聘市场真实在招的标准岗位名（如 HRBP 专员、组织发展（OD）、人才发展（TD）、招聘专家、培训经理、薪酬绩效专员、项目经理、PMO 专员、运营经理、业务分析师、客户成功经理等）`;
 }
 return null;
}

const PEOPLE_HEAVY_ROLES=/(?:招聘|HRBP|员工关系|大客户|商务经理|客户成功|渠道经理|售前|内训师)/u;
const TRANSFORMATION_ROLES=/(?:组织发展|数字化转型|HRBP\s*经理|产品经理)/u;
const ENABLEMENT_ROLES=/(?:组织发展|人才发展|内训师|课程设计|解决方案顾问)/u;
const CREATIVE_ROLES=/(?:产品经理|品牌公关|内容运营|市场经理)/u;

/** Block obvious capability-to-role mismatches so low dimensions never get pushed into roles that heavily require them. */
export function roleCapabilityMismatchReason(role:string,scoreMap:ReadonlyMap<string,number>):string|null{
 const people=scoreMap.get('people')??5;
 const change=scoreMap.get('change')??5;
 const mental=scoreMap.get('mental')??5;
 const transfer=scoreMap.get('transfer')??5;
 const creation=scoreMap.get('creation')??5;
 if(people<=2&&PEOPLE_HEAVY_ROLES.test(role))return `「${role}」强依赖高阶人际洞察与多方博弈，但人际敏锐度当前仅 ${people} 分（明显短板），请改推更契合优势维度的岗位`;
 if((change<=2.5||mental<=2.5)&&TRANSFORMATION_ROLES.test(role))return `「${role}」要求较强的模糊变革推动与复杂系统拆解，但变革敏锐度（${change}）或心智敏锐度（${mental}）当前偏弱，请改推规则边界更清晰的岗位`;
 if(transfer<=2&&ENABLEMENT_ROLES.test(role))return `「${role}」高度依赖跨场景方法论抽象与迁移赋能，但学习迁移当前仅 ${transfer} 分（明显短板），请改推更契合优势维度的岗位`;
 if(creation<=2&&CREATIVE_ROLES.test(role))return `「${role}」高度依赖 0-1 创意策划与主动探索，但创造与主动探索当前仅 ${creation} 分（明显短板），请改推重执行、核验或协作的岗位`;
 return null;
}

export function validateWorkDirectionsSupport(dimensions:readonly Pick<AssessmentProfile['dimensions'][number],'id'|'score'>[],workDirections:AssessmentProfile['workDirections']):string[]{
 const issues:string[]=[];
 if(!workDirections.length)return issues;
 const scoreMap=new Map(dimensions.map(d=>[d.id,d.score??0] as const));
 const maxScore=Math.max(...scoreMap.values());
 workDirections.forEach((direction,idx)=>{
  if(direction.evidence?.some(e=>e.answerId==='context'))issues.push(`workDirections[${idx}].evidence 不能引用入口背景 context，须依据选择题和访谈中的能力表现推导推荐方向。`);
  const dirScores=direction.dimensionIds.map(id=>scoreMap.get(id)??0);
  const hardFailDims=direction.dimensionIds.filter(id=>(scoreMap.get(id)??0)<=1.5);
  const lowDims=direction.dimensionIds.filter(id=>(scoreMap.get(id)??0)<=2);
  if((hardFailDims.length||lowDims.length>=2)&&maxScore>=3)issues.push(`workDirections[${idx}].dimensionIds 包含明显薄弱项（${(hardFailDims.length?hardFailDims:lowDims).join('、')}），请围绕得分较高的优势能力维度组合推荐，不要把薄弱项作为核心关联维度。`);
  const meanDir=dirScores.length?dirScores.reduce((a,b)=>a+b,0)/dirScores.length:0;
  if(maxScore>=3.5&&meanDir<3)issues.push(`workDirections[${idx}] 关联维度均分偏低（${meanDir.toFixed(2)}），请改由本人高分优势维度组合推导推荐方向。`);
  direction.roles.forEach((role,roleIdx)=>{
   const reason=fabricatedRoleReason(role);
   if(reason)issues.push(`workDirections[${idx}].roles[${roleIdx}] ${reason}。`);
   else{
    const mismatch=roleCapabilityMismatchReason(role,scoreMap);
    if(mismatch)issues.push(`workDirections[${idx}].roles[${roleIdx}] ${mismatch}。`);
   }
  });
 });
 return issues;
}

export function scoreLimits(actions:ActionEvidence,choice:BehaviorAnalysis){
 return choice.dimensions.map(d=>{
  const {maximum:actualMax,mode}=supportedFactScore(actions.facts.filter(f=>f.dimensionId===d.id));
  const proposals=(actions.proposedMethods??[]).filter(f=>f.dimensionId===d.id).map(f=>Math.min(PROPOSAL_LIMIT,f.quality.score));
  const choiceMax=d.evidence.length?Math.min(PREFERENCE_LIMIT,d.initialScore):1;
  const evidenceType=mode!=='none'?mode:proposals.length?'proposal':'preference';
  return {id:d.id,evidenceType,choiceMax,maximum:Math.max(choiceMax,actualMax,...proposals)};
 });
}

/** Generation-only source check. Semantic relevance and effectiveness still require model review. */
export function validateScoreSupport(profile:AssessmentProfile,sources:readonly Source[],actions:ActionEvidence,choiceAnalysis?:BehaviorAnalysis){
 const available=new Map(sources.filter(answered).map(source=>[source.id,source]));
 const issues:string[]=[];
 const bases=new Map<string,ScoreBasis>();
 for(const dimension of profile.dimensions){
  if(dimension.score===null){issues.push(`${dimension.id}.score 须给出 1—5 分的数字，允许半分，不能返回 null 或待观察。综合本维度独立的方法质量初评与实际行为判断，不按事件数量、是否写开放故事或把握度机械压低，不补固定中位数，也不补造行为。`);continue;}
  const cited=dimension.evidence.flatMap(e=>{const source=available.get(e.answerId);return source?[source]:[];});
  if(!cited.length){issues.push(`${dimension.id}.evidence 须引用本次有效作答编号，低分也不能使用不存在或未作答的来源。`);continue;}
  const ids=new Set(cited.map(e=>e.id));
  // Require all parts of a fact to still exist in available answers, and require Stage 2 to cite the action answerId.
  const facts=actions.facts.filter(f=>f.dimensionId===dimension.id
    &&[f.action,f.method,f.feedback].every(q=>!q||available.has(q.answerId))
    &&ids.has(f.action.answerId));
  const {scores:qualityScores,maximum:actionMax}=supportedFactScore(facts);
  const proposed=(actions.proposedMethods??[]).filter(p=>p.dimensionId===dimension.id&&ids.has(p.method.answerId)&&available.get(p.method.answerId)?.answer.includes(p.method.quote)&&p.quality&&isQualityScore(p.quality.score)&&typeof p.quality.rationale==='string'&&p.quality.rationale.trim());
  const basis:ScoreBasis=qualityScores.length?'action':proposed.length?'proposal':'preference';
  if(basis==='preference'){
    const options=[...actions.facts.filter(f=>f.dimensionId===dimension.id).map(f=>[...new Set([f.action,f.method,f.feedback].flatMap(q=>q?[q.answerId]:[]))].join('、')),
      ...(actions.proposedMethods??[]).filter(p=>p.dimensionId===dimension.id).map(p=>p.method.answerId)];
    if(options.length)issues.push(`${dimension.id} 已有本维度的行为或具体方案，不能仅评偏好。请完整引用以下任一组的原始回答编号：${options.join(' 或 ')}。`);
  }
  bases.set(dimension.id,basis);
  const supportedCaps=[1,...(actionMax?[actionMax]:[]),...proposed.map(p=>Math.min(PROPOSAL_LIMIT,p.quality.score))];
  const choice=choiceAnalysis?.dimensions.find(d=>d.id===dimension.id);
  if(choice&&isQualityScore(choice.initialScore)&&choice.analysis.trim()&&choice.evidence.length&&choice.evidence.some(e=>ids.has(e.answerId))&&choice.evidence.every(e=>['self-reported-situational-choice','self-reported-frequency'].includes(available.get(e.answerId)?.kind??'')))supportedCaps.push(Math.min(PREFERENCE_LIMIT,choice.initialScore));
  // Missing method evidence retains only the scale's starting point. Confidence does not lower an existing quality judgment.
  const supportedQuality=Math.max(...supportedCaps);
  if(dimension.score>supportedQuality){
   const choices=choice&&isQualityScore(choice.initialScore)?`选择题最多支持 ${Math.min(PREFERENCE_LIMIT,choice.initialScore)} 分，须关联其中至少一条且全部原来源仍有效： ${choice.evidence.map(e=>e.answerId).join('、')||'尚无相关选择'}；`:'';
   const actionOptions=actions.facts.filter(f=>f.dimensionId===dimension.id&&f.quality&&isQualityScore(f.quality.score)).map(f=>`${f.quality.score} 分：${[...new Set([f.action,f.method,f.feedback].flatMap(q=>q?[q.answerId]:[]))].join('、')}`).join('；');
   const proposedOptions=(actions.proposedMethods??[]).filter(p=>p.dimensionId===dimension.id&&p.quality&&isQualityScore(p.quality.score)).map(p=>`${p.quality.score} 分：${p.method.answerId}`).join('；');
   issues.push(`${dimension.id} 的 ${dimension.score} 分超出已关联且来源有效的独立方法质量判断（当前支持到 ${supportedQuality} 分）。${choices}${actionOptions?`实际行为质量及所需编号：${actionOptions}。`:''}${proposedOptions?`尚未发生的方法质量及所需编号：${proposedOptions}。`:''}请关联有效的同维度初评组，或完整引用具体设想及实际行动的质量依据，按具体质量修正评分；选择偏好最多支持 ${PREFERENCE_LIMIT} 分，设想最多支持 ${PROPOSAL_LIMIT} 分，不能靠结果标签、重复讲述或固定中位数加分；方法设想不能写成已发生的成果。`);
  }
 }
 if(!actions.facts.length&&profile.workDirections.length)issues.push('没有可用的实际行为，暂不推荐职业方向，workDirections 使用空数组；偏好可在兴趣和下一步小任务中保留，不编造适配优势。');
 // Anti-halo check: a single interview answer cannot simultaneously anchor 4+ dimensions at >=4.0 without independent stories.
 const peakDims=profile.dimensions.filter(d=>d.score!==null&&d.score>=4&&bases.get(d.id)==='action');
 if(peakDims.length>=4){
  const openSets=peakDims.map(d=>({id:d.id,ids:d.evidence.map(e=>e.answerId).filter(id=>!/^[bq]\d{2,3}$/.test(id)&&id!=='context'&&id!=='scenario1')}));
  const counts=new Map<string,string[]>();
  for(const item of openSets){
   if(item.ids.length===1){
    const list=counts.get(item.ids[0])??[];
    list.push(item.id);
    counts.set(item.ids[0],list);
   }
  }
  for(const [ansId,dimIds] of counts){
   if(dimIds.length>=4)issues.push(`同一段回答（${ansId}）被同时作为 ${dimIds.length} 个高分维度（${dimIds.join('、')}）的唯一开放依据，存在光环连坐。一段经历最多主支撑 2—3 个核心高分维（≥4 分），其余顺带提及的维度如无独立经历展开请按常规辅助水平审慎定分。`);
  }
 }
 issues.push(...validateWorkDirectionsSupport(profile.dimensions,profile.workDirections));
 if(issues.length)throw new Error(issues.join(' '));
 return profile.dimensions.map(d=>({...d,basis:bases.get(d.id)!}));
}
