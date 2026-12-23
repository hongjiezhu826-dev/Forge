import type {AssessmentProfile,PotentialDimensionId} from '../assessment/profile';
import {POTENTIAL_DIMENSIONS,PROFILE_COLLECTION_LIMITS,profileRepairHints,validateAssessmentProfile} from '../assessment/profile';
import type {assessmentPrompt} from './personalAssessmentPrompt';
import {WORK_DIRECTIONS_GUIDANCE} from './assessmentProfilePrompt';
import {uniqueGeneratedReferences,validateWorkDirectionsSupport} from './assessmentScoreSupport';

export const BLIND_DIRECTION_SYSTEM_PREFIX='你是资深职业发展与人才匹配顾问。本轮严格执行【现职题材盲推】';

type Complete=(system:string,input:string,history?:Array<{role:'assistant'|'user';content:string}>)=>Promise<{content:string;complete:boolean}>;

function dimensionTierLabel(score:number|null,basis?:string){
 if(basis==='preference')return '偏好参考（未在访谈覆盖）';
 if(score===null)return '未评分';
 if(score>=4)return '核心尖峰优势';
 if(score>=3.5)return '突出优势';
 if(score>=3)return '稳健胜任';
 if(score>=2.5)return '偏弱需谨慎';
 return '明显短板（禁止推荐强依赖此维度的岗位）';
}

/** Build a strictly domain-blind input: zero entry context, zero interview stories, zero dimension judgments. */
export function buildBlindDirectionInput(profile:AssessmentProfile,prompt:ReturnType<typeof assessmentPrompt>){
 const choices=prompt.input.evidence
  .filter(e=>(e.kind==='self-reported-situational-choice'||e.kind==='self-reported-frequency')&&typeof e.answer==='string'&&e.answer.trim()&&e.answer!=='暂不回答')
  .map(e=>({id:e.id,question:e.question,answer:e.answer}));
 const dimensions=profile.dimensions.map(d=>({
  id:d.id,
  label:POTENTIAL_DIMENSIONS.find(p=>p.id===d.id)?.label??d.id,
  score:d.score,
  basis:d.basis??'action',
  level:dimensionTierLabel(d.score,d.basis),
 }));
 return {dimensions,conditions:profile.conditions,choices};
}

export async function deriveBlindWorkDirections(profile:AssessmentProfile,prompt:ReturnType<typeof assessmentPrompt>,complete:Complete):Promise<AssessmentProfile>{
 if(!profile.workDirections.length)return profile;
 const blindInput=buildBlindDirectionInput(profile,prompt);
 const choiceIdSet=new Set(blindInput.choices.map(c=>c.id));
 if(!choiceIdSet.size)return profile;
 const allAvailable=prompt.input.evidence
  .filter(e=>e.id!=='context'&&typeof e.answer==='string'&&e.answer.trim()&&e.answer!=='暂不回答')
  .map(e=>e.id);

 const system=`${BLIND_DIRECTION_SYSTEM_PREFIX}，完全不知道也不猜测受测者当前岗位、部门或行业，仅凭八维能力分数形态、能量/消耗条件与行为选择题，从全行业中国企业真实在招岗位中公平匹配最适合的 2—3 个工作方向。

${WORK_DIRECTIONS_GUIDANCE}

【盲推专属纪律与理论推理骨架（硬性红线）】
1. **彻底不猜测现职**：你看不到受测者的当前岗位、部门与经历故事，严禁在 fit、tasks、experiment 或 nextStep 中预设受测者当前正在从事某个具体岗位或部门工作；四周验证任务请自然落到“在当前手头或身边可切入的一项真实任务中……”这类通用可落地动作。
2. **四步理论推演（内化于推理，严禁向用户输出理论家、书名或英文术语）**：
   - 第一步（能力×能量四象限）：用高分优势维 + energizers 锚定“已实现优势”作第一方向主引擎；避开 drainers 指向的“高胜任但持续耗竭的习得陷阱”（即使某项做得熟、只要高度消耗也不排第一）；把高能待练项作为延伸探索空间。
   - 第二步（核心工作对象定位）：先判断此人的能力与选择偏向哪 2—3 类工作对象（信息数据/规则建模、复杂人际与组织推动、方案产品与内容建构、流程质量与内控交付、商务增长），再从对应职族匹配真实标准岗位。
   - 第三步（自主/胜任/关系与生态条件校准）：核对 conditions 中的自主空间、反馈节奏、确定性与协作偏好（如偏高自主/专业深度 → 分析/专家/咨询/产品；偏清晰边界与可控节奏 → 质量/内控/PMO/薪酬/供应链；偏关系带动与高变化 → 客户成功/商务/项目经理/OD/HRBP），让方向与组织生态真正咬合。
   - 第四步（强制跨工作对象多样性）：2—3 个方向须覆盖至少 2 种不同的核心工作对象，绝不把全部方向挤在同一个职族里。
3. **evidence 仅引用输入 choices 中的选择题 id**（如 b01、b102 等），每项 1—3 条，不引用不存在的 id。

【输出约定】
只输出一个完整 JSON 对象，仅包含 workDirections 与 nextStep 两个字段，不要代码块或其他说明，字段名与下列模板严格一致：
{
  "workDirections": [
    {
      "name": "4—12字真实职能赛道或工作方向",
      "roles": ["招聘市场真实通用标准岗位名一（含中文）", "真实标准岗位名二"],
      "tasks": ["具体工作一（15—45字）", "具体工作二（15—45字）"],
      "dimensionIds": ["2—5个高分优势维度id"],
      "evidence": [{"answerId": "仅使用输入 choices 中存在的选择题 id", "observation": "12字以上，说明该行为选择如何支撑此方向"}],
      "fit": "80—140字，从能力组合与能量条件推导适配性，不假定对方现职",
      "tradeoff": "20字以上，与另一方向比较取舍，遵循数组优先顺序",
      "environment": "20字以上的发挥条件",
      "gap": "20字以上的待补技能或经历",
      "experiment": "30字以上的四周内具体验证任务、时限与产出",
      "successSignal": "20字以上的结果与能量观察指标",
      "stopSignal": "20字以上，会削弱匹配判断并需要调整方向的信号"
    }
  ],
  "nextStep": "40字以上，围绕 workDirections[0] 安排四周内起步动作与回看节点，不预设对方现职"
}
要求：workDirections 2—3 项，roles ${PROFILE_COLLECTION_LIMITS.roles.join('—')} 项（必须含中文且为真实招聘标准岗名，不写纯英文缩写或生造拼接词），tasks ${PROFILE_COLLECTION_LIMITS.tasks.join('—')} 项，dimensionIds ${PROFILE_COLLECTION_LIMITS.dimensionIds.join('—')} 项，evidence ${PROFILE_COLLECTION_LIMITS.directionEvidence.join('—')} 项。自然语言文字中不得出现 mental、creation 等内部代码名，也不得出现“材料完整度/材料质量/材料有限/不足”等表达。`;

 const inputJson=JSON.stringify(blindInput);
 const history:Array<{role:'assistant'|'user';content:string}>=[];

 for(let attempt=0;attempt<3;attempt++){
  const result=await complete(system,inputJson,history);
  let candidate:unknown;
  try{
   if(!result.complete)throw new Error('盲推工作方向输出尚未完整结束。');
   const raw=JSON.parse(result.content.replace(/^```(?:json)?\s*|\s*```$/g,'')) as {workDirections?:unknown;nextStep?:unknown};
   if(!Array.isArray(raw.workDirections)||raw.workDirections.length<2||raw.workDirections.length>3)throw new Error('workDirections 须给出 2—3 项有明显区分的真实职业方向。');
   if(typeof raw.nextStep!=='string'||raw.nextStep.trim().length<40)throw new Error('nextStep 须为 40 字以上围绕第一项方向的起步行动。');
   candidate=uniqueGeneratedReferences({...profile,workDirections:raw.workDirections,nextStep:raw.nextStep.trim()});
   const validated=validateAssessmentProfile(candidate,allAvailable);
   const badEvidence=validated.workDirections.flatMap((d,i)=>(d.evidence??[]).filter(e=>!choiceIdSet.has(e.answerId)).map(e=>`workDirections[${i}].evidence 引用了非选择题编号 ${e.answerId}`));
   if(badEvidence.length)throw new Error(`${badEvidence.join('；')}。请仅引用输入 choices 中的有效选择题 id。`);
   const wdIssues=validateWorkDirectionsSupport(validated.dimensions,validated.workDirections);
   if(wdIssues.length)throw new Error(wdIssues.join(' '));
   const newText=JSON.stringify({workDirections:validated.workDirections,nextStep:validated.nextStep});
   if(/材料(?:一般|充分|有限|不足)|材料的?(?:完整度|完整性|充分程度|质量)/u.test(newText))throw new Error('请删除涉及材料完整度或质量的表达，改用数据口径或业务信息。');
   if(/\b(?:mental|people|change|results|selfAwareness|transfer|energy|creation)\b/u.test(newText.replace(/"dimensionIds":\[[^\]]*\]/g,'')))throw new Error('自然语言内容中不得出现维度英文代码名。');
   const dimIds:PotentialDimensionId[]=POTENTIAL_DIMENSIONS.map(d=>d.id);
   if(validated.dimensions.length!==dimIds.length)throw new Error('已锁定的维度评分与评语不可更改。');
   return {...profile,workDirections:validated.workDirections,nextStep:validated.nextStep};
  }catch(error){
   const hint=error instanceof SyntaxError?'请输出完整可解析 JSON。':error instanceof Error?error.message:'校验未通过';
   const fields=candidate?profileRepairHints(candidate):[];
   console.warn('personal_assessment_direction_validation',{attempt:attempt+1,hint:hint.slice(0,300),fields});
   history.push({role:'assistant',content:result.content},{role:'user',content:`校验未通过：${hint} ${fields.length?`待修复字段：${fields.join('；')}。`:''}请保留合理判断，严格遵守短板避让与真实标准岗名规则，重新输出完整的 {workDirections, nextStep} JSON。`});
  }
 }
 // Preserve original validated directions rather than failing the whole report if blind pass exhausts retries.
 return profile;
}
