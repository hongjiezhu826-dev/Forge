import type { OfferApprovalDecision, OfferApprovalStatus, OfferTerms } from './offerApprovalTypes';
import { expectedHttpError } from '../../lib/server/httpErrors';
export function validateDecisionComment(decision:OfferApprovalDecision,comment:string):string {
  if(!['approved','returned','rejected'].includes(decision) || typeof comment!=='string') throw expectedHttpError('invalid_request');
  const value=comment.trim();
  if(value.length>2000 || (decision!=='approved'&&!value)) throw expectedHttpError('invalid_request');
  return value;
}
export function validateOfferTerms(input:OfferTerms):OfferTerms {
  if(!input || !/^[A-Z]{3}$/.test(input.currency) || !Number.isSafeInteger(input.baseMonthlyMinor) || input.baseMonthlyMinor<=0 || !Number.isSafeInteger(input.variableAnnualMinor) || input.variableAnnualMinor<0 || !Number.isInteger(input.salaryMonths) || input.salaryMonths<=0 || input.salaryMonths>36 || typeof input.otherTerms!=='string' || input.otherTerms.length>6000) throw expectedHttpError('invalid_request');
  return {currency:input.currency,baseMonthlyMinor:input.baseMonthlyMinor,salaryMonths:input.salaryMonths,variableAnnualMinor:input.variableAnnualMinor,otherTerms:input.otherTerms.trim()};
}
export function canConsumeApproval(input:{status:OfferApprovalStatus;consumedAt:string;expiresAt:string;now:string;snapshotMatches:boolean}):boolean {
  return input.status==='approved'&&!input.consumedAt&&input.snapshotMatches&&Date.parse(input.now)<Date.parse(input.expiresAt);
}
