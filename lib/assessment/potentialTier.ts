import {POTENTIAL_DIMENSIONS,SUBSTANTIVE_MIN_DIMENSIONS,type PotentialDimensionId} from './profile';

export const CORE_LEARNING_DIMENSION_IDS:readonly PotentialDimensionId[]=['mental','people','change','selfAwareness','transfer'];
export const POTENTIAL_TIER_RULE_VERSION='owner-potential-tier-v7';
export const POTENTIAL_TIER_EXPORT_NOTE=`内部潜力分档（底盘 + 尖峰 + 护栏）
仅按本次已保存评分逐维判定，不重新分析、不补分。
当有访谈行为或具体方案依据的维度不少于 ${SUBSTANTIVE_MIN_DIMENSIONS} 项时，综合分按这些有效维度等权平均，避免未在访谈中覆盖的迫选偏好参考分拉低总分；核心五维分取心智敏锐度、人际敏锐度、变革敏锐度、自我认知、学习迁移五项有效维度的等权平均。
信息不足：有效访谈行为或方案依据不足 ${SUBSTANTIVE_MIN_DIMENSIONS} 维时，说明作答信息不足以稳定判定，单列为信息不足，不直接判低潜也不算高潜。
低潜：有效依据不少于 ${SUBSTANTIVE_MIN_DIMENSIONS} 维，且满足以下任一条件：综合分不高于 2.65 分；或有效维度存在 2 项及以上不高于 2.0 分短板且综合分不高于 2.75 分；或有效维度存在 3 项及以上不高于 2.0 分短板且综合分低于 2.90 分。
高潜：满足有效依据不少于 ${SUBSTANTIVE_MIN_DIMENSIONS} 维、无不高于 1.5 分的硬性短板，且符合以下任一路径：
1. 均衡高潜：综合分不低于 3.60 分，核心五维分不低于 3.60 分，且无不高于 2.0 分的明显短板；
2. 尖刀高潜：综合分不低于 3.35 分、核心五维分不低于 3.50 分，且至少 2 项达到 4.0 分；若存在 1 项 2.0 分明显短板，则标为“高潜（含短板风险）”以提示针对性校准。
中潜：有效依据不少于 ${SUBSTANTIVE_MIN_DIMENSIONS} 维、未达高潜且未触及低潜条件，同时标出画像特征（尖峰型、稳健偏上、稳健均衡或待补短板）。
薄弱项：单项低于 3 分的维度，随分数一并标出。
暂不判定：历史报告不适用当前规则，或八维存在缺失、未评分、重复、非法评分或未知维度；不因缺分判低。
评分采用 1—5 分职场行为阶梯锚点，允许半分。分档依据本次自述行为评分，是固定的内部规则，不使用常模、百分位或合成样本校准，不代表人群排名或录用结论，也不代表长期潜力上限。
分档仅附于所有者和站点管理员导出的 CSV、JSON，个人报告及其 HTML 保留原内容。每份已完成记录单独判定，未合并为人员终身标签。`;

export type PotentialTierResult={
  tier:'high'|'general'|'low'|'insufficient'|null;
  label:'高潜'|'高潜（含短板风险）'|'中潜'|'低潜'|'信息不足'|'暂不判定';
  pattern:string;
  ruleVersion:typeof POTENTIAL_TIER_RULE_VERSION;
  assertion:string;
  basis:{
    analysisVersion:2|3|null;
    expectedDimensionCount:number;
    validScoreCount:number;
    substantiveDimensionCount:number;
    atLeast4Count:number;
    atLeast45Count:number;
    atLeast35Count:number;
    below3Count:number;
    allAtLeast3:boolean|null;
    allAtLeast35:boolean|null;
    averageScore:number|null;
    coreAverageScore:number|null;
    minimumScore:number|null;
    weakDimensionIds:PotentialDimensionId[];
    severeWeakDimensionIds:PotentialDimensionId[];
    missingDimensionIds:PotentialDimensionId[];
    duplicateDimensionIds:PotentialDimensionId[];
    invalidScoreDimensionIds:PotentialDimensionId[];
    unexpectedDimensionCount:number;
  };
};

const record=(value:unknown):Record<string,unknown>|undefined=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const labels=(ids:PotentialDimensionId[])=>ids.map(id=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)!.label).join('、');
const round2=(value:number)=>Math.round(value*100)/100;
const mean=(values:number[])=>round2(values.reduce((total,score)=>total+score,0)/values.length);

/** Owner export only: derives a versioned structured tier from saved scores without changing them. */
export function assessPotentialTier(profile:unknown):PotentialTierResult{
  const input=record(profile);
  const dimensions=Array.isArray(input?.dimensions)?input.dimensions:[];
  const entries=dimensions.map(record);
  const missingDimensionIds:PotentialDimensionId[]=[];
  const duplicateDimensionIds:PotentialDimensionId[]=[];
  const invalidScoreDimensionIds:PotentialDimensionId[]=[];
  const weakDimensionIds:PotentialDimensionId[]=[];
  const severeWeakDimensionIds:PotentialDimensionId[]=[];
  const scores:number[]=[];
  const substantiveScores:number[]=[];
  const coreScores:number[]=[];
  const substantiveCoreScores:number[]=[];
  let hardFailCount=0;
  for(const {id} of POTENTIAL_DIMENSIONS){
    const matches=entries.filter(entry=>entry?.id===id);
    if(matches.length>1){duplicateDimensionIds.push(id);continue;}
    const score=matches[0]?.score;
    if(score===null||score===undefined){missingDimensionIds.push(id);continue;}
    if(typeof score!=='number'||!Number.isFinite(score)||score<1||score>5||score*2%1!==0){invalidScoreDimensionIds.push(id);continue;}
    const isPreference=matches[0]?.basis==='preference';
    scores.push(score);
    if(!isPreference){
      substantiveScores.push(score);
      if(score<=2)severeWeakDimensionIds.push(id);
      if(score<=1.5)hardFailCount+=1;
    }
    if(CORE_LEARNING_DIMENSION_IDS.includes(id)){
      coreScores.push(score);
      if(!isPreference)substantiveCoreScores.push(score);
    }
    if(score<3)weakDimensionIds.push(id);
  }
  const unexpectedDimensionCount=entries.filter(entry=>!POTENTIAL_DIMENSIONS.some(d=>d.id===entry?.id)).length;
  const complete=scores.length===POTENTIAL_DIMENSIONS.length&&unexpectedDimensionCount===0;
  const atLeast4Count=scores.filter(score=>score>=4).length;
  const atLeast45Count=scores.filter(score=>score>=4.5).length;
  const atLeast35Count=scores.filter(score=>score>=3.5).length;
  const below3Count=scores.filter(score=>score<3).length;
  const substantiveCount=substantiveScores.length;
  const useSubstantive=complete&&substantiveCount>=SUBSTANTIVE_MIN_DIMENSIONS&&substantiveCount<POTENTIAL_DIMENSIONS.length;
  const averageScore=complete?(useSubstantive?mean(substantiveScores):mean(scores)):null;
  const useSubstantiveCore=complete&&substantiveCoreScores.length>=3&&substantiveCoreScores.length<CORE_LEARNING_DIMENSION_IDS.length;
  const coreAverageScore=complete?(useSubstantiveCore?mean(substantiveCoreScores):mean(coreScores)):null;
  const minimumScore=complete?Math.min(...scores):null;
  const basis:PotentialTierResult['basis']={
    analysisVersion:input?.analysisVersion===2||input?.analysisVersion===3?input.analysisVersion:null,
    expectedDimensionCount:POTENTIAL_DIMENSIONS.length,validScoreCount:scores.length,
    substantiveDimensionCount:substantiveCount,atLeast4Count,atLeast45Count,atLeast35Count,below3Count,
    allAtLeast3:complete?below3Count===0:null,
    allAtLeast35:complete?scores.every(score=>score>=3.5):null,
    averageScore,coreAverageScore,minimumScore,weakDimensionIds,severeWeakDimensionIds,
    missingDimensionIds,duplicateDimensionIds,invalidScoreDimensionIds,unexpectedDimensionCount,
  };
  if(input?.analysisVersion!==3||!complete){
    const reasons=[
      ...(input?.analysisVersion!==3?['这份历史报告不适用当前分档规则']:[]),
      ...(missingDimensionIds.length?[`缺失或未评分维度：${labels(missingDimensionIds)}`]:[]),
      ...(duplicateDimensionIds.length?[`重复维度：${labels(duplicateDimensionIds)}`]:[]),
      ...(invalidScoreDimensionIds.length?[`评分无效维度：${labels(invalidScoreDimensionIds)}`]:[]),
      ...(unexpectedDimensionCount?[`存在 ${unexpectedDimensionCount} 项未知或无效维度`]:[]),
    ];
    return {tier:null,label:'暂不判定',pattern:'暂不判定',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
      assertion:`本次已保存评分暂不判定：${reasons.join('；')}。不补分，不判低。`};
  }
  const preferences=entries.flatMap(d=>d?.basis==='preference'?[d.id as PotentialDimensionId]:[]);
  const reference=preferences.length===8?'作答质量低，八维均为偏好参考分，证据较弱。':preferences.length?`偏好参考分，证据较弱（${labels(preferences)}）。`:'';
  const weakNote=weakDimensionIds.length?`薄弱项（单项低于 3 分）：${labels(weakDimensionIds)}`:'薄弱项：无';
  const coverageNote=useSubstantive?`（按有访谈依据的 ${substantiveCount}/8 维均分）`:'';
  const summary=`综合分 ${averageScore}${coverageNote}，核心五维 ${coreAverageScore}，${atLeast4Count}/8 维达到 4 分，最低 ${minimumScore} 分，${weakNote}`;
  if(substantiveCount<SUBSTANTIVE_MIN_DIMENSIONS){
    return {tier:'insufficient',label:'信息不足',pattern:'作答信息不足',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
      assertion:`${reference}本次已保存评分：${summary}；有效访谈依据仅 ${substantiveCount}/8 维（不足 ${SUBSTANTIVE_MIN_DIMENSIONS} 维），信息不足，暂不判低潜也不算高潜。`};
  }
  const isLow=averageScore!<=2.65||(severeWeakDimensionIds.length>=2&&averageScore!<=2.75)||(severeWeakDimensionIds.length>=3&&averageScore!<2.9);
  if(isLow){
    const lowReason=averageScore!<=2.65?'综合分不高于 2.65 分，归为低潜'
      :severeWeakDimensionIds.length>=2&&averageScore!<=2.75?`有效维度存在 ${severeWeakDimensionIds.length} 项不高于 2.0 分短板且综合分不高于 2.75 分，归为低潜`
        :`有效维度存在 ${severeWeakDimensionIds.length} 项不高于 2.0 分短板且综合分低于 2.90 分，归为低潜`;
    return {tier:'low',label:'低潜',pattern:'低潜·待发展',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
      assertion:`${reference}本次已保存评分：${summary}；${lowReason}。`};
  }
  const severeCount=severeWeakDimensionIds.length;
  const isBalancedHigh=hardFailCount===0&&severeCount===0&&averageScore!>=3.6&&coreAverageScore!>=3.6;
  const isSpikeHigh=hardFailCount===0&&severeCount<=1&&averageScore!>=3.35&&coreAverageScore!>=3.5&&atLeast4Count>=2;
  if(isBalancedHigh){
    return {tier:'high',label:'高潜',pattern:'均衡高潜',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
      assertion:`${reference}本次已保存评分：${summary}；综合分与核心五维底盘均达均衡高潜线且无明显短板，归为高潜（均衡高潜）。`};
  }
  if(isSpikeHigh){
    if(severeCount===1){
      return {tier:'high',label:'高潜（含短板风险）',pattern:'尖刀高潜（含短板风险）',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
        assertion:`${reference}本次已保存评分：${summary}；具备核心底盘与突出尖峰，达到尖刀高潜线，但存在 1 项 2.0 分明显短板（${labels(severeWeakDimensionIds)}），归为高潜（含短板风险）。`};
    }
    return {tier:'high',label:'高潜',pattern:'尖刀高潜',ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
      assertion:`${reference}本次已保存评分：${summary}；具备核心底盘与突出尖峰且无明显短板，归为高潜（尖刀高潜）。`};
  }
  const pattern=atLeast4Count>=1&&hardFailCount===0&&severeCount<=1?'中潜·尖峰型'
    :severeCount>0?'中潜·待补短板'
      :averageScore!>=3.25||atLeast35Count>=3?'中潜·稳健偏上':'中潜·稳健均衡';
  const midReason=hardFailCount>0?`存在不高于 1.5 分硬性短板（${labels(severeWeakDimensionIds)}），不进入高潜，归为中潜（${pattern}）`
    :severeCount>1?`存在 ${severeCount} 项不高于 2.0 分短板（${labels(severeWeakDimensionIds)}），归为中潜（${pattern}）`
      :`未达均衡或尖刀高潜线且高于低潜线，归为中潜（${pattern}）`;
  return {tier:'general',label:'中潜',pattern,ruleVersion:POTENTIAL_TIER_RULE_VERSION,basis,
    assertion:`${reference}本次已保存评分：${summary}；${midReason}。`};
}
