import {CALIBRATION_EXEMPLARS,DIMENSION_RUBRIC} from './assessmentDimensionAnchors';
export type AssessmentQuality={score:number;rationale:string};
export type AssessmentConfidence='low'|'medium'|'high';
export type AnalyticRubric={execution:number;complexity:number;feedback:number;transfer:number;penalty:number};

export function isQualityScore(value:unknown):value is number{
 return typeof value==='number'&&Number.isFinite(value)&&value>=1&&value<=5&&value*2%1===0;
}
export function isRubricStep(value:unknown):value is 0|0.5|1{
 return value===0||value===0.5||value===1;
}
/**
 * Guttman stage-gate scoring: prevents routine answers from stacking four 0.5s into 4.0
 * while preserving genuine 4.0-5.0 ceilings for verified non-standard breakthroughs and transfer.
 */
export function rubricScore(rubric:AnalyticRubric):number{
 const {execution:e,complexity:c,feedback:f,transfer:t,penalty:p}=rubric;
 const advanced=c+f+t;
 const fullCount=(c===1?1:0)+(f===1?1:0)+(t===1?1:0);
 let base:number;
 if(e===0){
  base=advanced>=1?2:1.5;
 }else if(e===0.5){
  base=advanced>=1?2.5:2;
 }else if(c===1&&f===1&&t===1){
  base=5;
 }else if(advanced>=2.5&&fullCount>=2){
  base=4.5;
 }else if(advanced>=2&&(c===1||f===1)){
  base=4;
 }else if(fullCount>=1||advanced>=1.5){
  base=3.5;
 }else if(advanced>=0.5){
  base=3;
 }else{
  base=2.5;
 }
 return Math.min(5,Math.max(1,Math.round((base-p)*2)/2));
}

export const ANALYTIC_RUBRIC_GUIDE=`【四阶跃迁门控计分法（拉开真实区分度，严禁把普通常规做法抬成 3.5—4.0）】
对每项有实际行为依据的维度，先如实核对以下 4 个正向观察点与 1 个反证扣分项（每项只取 0、0.5 或 1），系统按**阶梯门控**自动定分（不能靠凑四个 0.5 混进高分）：
1. execution（独立行动与方法完整度）：0=被动跟做或仅空泛表态；0.5=只有局部单点动作、抽象泛述（缺少具体约束、取舍、行动步骤或反馈细节）或顺带沾边；1=围绕本维度清晰拆解并独立推进完整做法。
2. complexity（非标难点、冲突与约束取舍）：0=顺境按已知常规流程处理；0.5=有一定压力、小偏差或常规差异；1=【硬门槛】面对明显陌生场景、原有做法失效、信息冲突或多方立场分歧，主动识别核心矛盾并打破惯性作出关键取舍。
3. feedback（真实反馈验证与行为迭代）：0=未体现基于结果、他人反应或自我觉察的调整；0.5=做了局部微调或口头复盘；1=【硬门槛】拿到真实外部反馈/反例/结果数据后，明确重构了原做法或推翻了原判断，且可见后续实际变化。
4. transfer（跨情境迁移与机制沉淀）：0=仅限于当前这一次事务；0.5=在同类工作里沉淀出清单、模板或固定习惯；1=【硬门槛】把新方法成功迁移到另一类不同任务/对象，或带动协作方/团队形成可复制机制。
5. penalty（确切负向反证扣减）：0=无明显反证；0.5=存在局部回避、明显盲区、耗竭未调或固守旧法；1=面对明确反例仍持续回避、排斥反馈或照搬失效做法。
四阶断层标尺（严格守住每一级硬门槛，拉开长短板与个体差距）：
- 1.0—2.0：存在负向反证、被动跟随或仅零散单点动作（e≤0.5 且无进阶）；
- 2.5：顺境按熟路做完、或简短泛述/局部动作（e=1 且 c=f=t=0，或 e=0.5 有微调）；
- 3.0（胜任执行者基准）：独立把岗位内常规任务做对、做细并有常规应对或小微调（e=1 且仅 c/f/t 合计 0.5—1.0 且无完整 1.0 突破）——**大多数认真作答员工的常规维度应稳稳落在 2.5—3.0**；
- 3.5（稳健优化者）：独立推进且至少有一项完整 1.0 突破（或三项进阶全达 0.5）；
- 4.0（非标破局者）：必须 e=1、c+f+t≥2.0 且至少在 complexity 或 feedback 达到完整 1.0（真实破局或真实迭代重构）；
- 4.5（高潜尖峰）：必须 e=1、c+f+t≥2.5 且 complexity/feedback/transfer 中至少两项达完整 1.0；
- 5.0（标杆机制创造者）：四项正向全满 1.0 且无反证。`;

/** Method quality and confidence are independent; neither answer length nor event count is a score. */
export const PREFERENCE_LIMIT=2.5;
export const PROPOSAL_LIMIT=3;
export const SCORE_BASIS_RULES=`
每维先区分证据性质，再作判断。单靠选择偏好最多支持 ${PREFERENCE_LIMIT} 分，标为偏好参考分，证据较弱；它只反映倾向，不能据此推断能力低。只有具体方法设想而没有相应实践时最多支持 ${PROPOSAL_LIMIT} 分；清晰、有条件取舍的设想可评 2.5—3 分，未落地的设想不能跨越 3 分线。实际行为严格按四阶跃迁门控计分法定分：常规熟练执行落在 2.5—3.0 分，单项深化优化落 3.5 分，只有真实跨越非标冲突破局、反馈重构或跨情境迁移硬门槛的维度才给 4.0—5.0 分。
【主归属原则（反光环连坐）】同一段经历最多只作为 2—3 个最核心直接相关维度的高分主力依据（≥4.0 分）；同一件事里顺带提及的辅助动作（如“顺手沟通了一下”“顺手记了笔记”）若无另一段独立展开的做法，只能评为常规辅助水平（≤3.0 分），绝不能靠一个好故事把八个维度一起抬成 3.5—4.5 分！存在较低质量的实际表现时，积极选择不能抵消确切反证。`;
export const ASSESSMENT_QUALITY_ANCHORS=`
【八维行为标准】
按照每个维度自己的行为描述与四阶跃迁门控计分法逐项定分。3 分代表职场中能独立胜任常规工作的执行者基准；2—2.5 分代表被动跟做、局部零散或简短泛述；3.5 分代表有清晰局部优化；4.0—4.5 分仅授予真实跨过非标破局、反馈重构或经验迁移硬门槛的突出维度；5.0 分授予跨情境形成可复制机制的标杆表现。不要把认真答题的普通执行表现一律抬到 3.5—4.0 分，也不要因为朴素口语或缺少专业术语压低真实破局表现。实际反馈可包括前后做法改变、他人反应、本人精力变化、可查产出或试验未达预期。只有完成任务的事实不能跨维度加分。没有选择某个选项、不具备某类任务机会，不能等同于反复出现负向行为。
${ANALYTIC_RUBRIC_GUIDE}
${DIMENSION_RUBRIC}
${CALIBRATION_EXEMPLARS}
各维独立核对同维度的支持证据和反例，先区分个人内部的相对强项与相对弱项，再据实落分。无真实经历的设想最高评 3 分，不作为已发生的成果。
confidence 仅表示结论的把握度。不能从把握度推算方法质量或用人数分布倒推分数。不得把偏好参考分当成实际能力水平。`;
