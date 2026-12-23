import {REVIEW_MESSAGE} from './assessmentValidity';
import {DomainError} from './httpErrors';

// Fixed messages only: provider exception text may contain private assessment data.
const messages:Record<string,string>={
  assessment_review_needed:REVIEW_MESSAGE,
  assessment_ai_timeout:'报告生成超时，作答已保留。请重新生成，无需重新答题。',
  assessment_ai_network:'生成报告时连接中断，作答已保留。请重新生成，无需重新答题。',
  assessment_ai_empty:'AI 暂未返回正文，作答已保留。请重新生成，无需重新答题。',
  assessment_provider_429:'AI 服务当前繁忙，作答已保留。请稍后重新生成报告。',
  assessment_report_language:'报告的中文校对未完成，作答已保留。请重新生成，无需重新答题。',
  assessment_report_incomplete:'报告尚未完整生成，作答已保留。请重新生成，无需重新答题。',
  assessment_report_review:'报告复核尚未完成，作答已保存。请重新生成，无需重新答题。',
  assessment_profile_invalid:'本次维度分析未完整生成，作答已保留。请重新生成，无需重新答题。',
  assessment_behavior_invalid:'本次选择题分析尚未完成，作答已保留。请重新生成，无需重新答题。',
  assessment_storage_failed:'报告保存未完成，作答已保留。请稍后重试。',
};
export function assessmentFailure(error:unknown,stage:'generation'|'storage'){
  const reasonCode=error instanceof DomainError&&/^assessment_[a-z0-9_]{1,48}$/.test(error.reasonCode)?error.reasonCode:stage==='storage'?'assessment_storage_failed':'assessment_generation_failed';
  return {reasonCode,message:messages[reasonCode]??'本次报告未能完成，作答已保留。请重新生成，无需重新答题。'};
}
