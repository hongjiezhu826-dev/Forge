import { DEEPSEEK_MODEL } from "../../ai/longContext.mjs";
import type {Coverage,EvidenceBlock,Verdict} from './types';
import {DomainError,expectedHttpError} from '../../server/httpErrors';
export const COMPARISON_PROMPT_VERSION='deliverable-comment-checks/v1';
export const COMPARISON_MODEL=DEEPSEEK_MODEL;
export const VERDICTS:readonly Verdict[]=['closed','partial','no_matching_change','insufficient'];
export type ComparisonEvidence={blockId:string;quote:string};
export type ComparisonMaterial={blocks:EvidenceBlock[];coverage:Coverage;comments:Array<{id:string;content:string}>};
export type ValidatedCheck={commentId:string;status:'completed'|'failed';verdict:Verdict|null;evidence:ComparisonEvidence[];reason:string;error:string|null};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max:number,empty=false):v is string=>typeof v==='string'&&v.length<=max&&(empty||!!v.trim())&&!v.includes('\0');
const BLOCK_FIELDS=new Set(['id','kind','oldLocation','newLocation','before','after']);
const COVERAGE_FIELDS=new Set(['extraction','totalBlocks','submittedBlockIds','omittedReasons']);
export function validateComparisonInput(value:unknown):asserts value is ComparisonMaterial {
 if(!record(value)||!Array.isArray(value.blocks)||!Array.isArray(value.comments)||!record(value.coverage))throw expectedHttpError('invalid_request');
 if(value.blocks.length>100||value.comments.length>20)throw expectedHttpError('payload_too_large');
 if(!value.comments.length)throw expectedHttpError('invalid_request');
 const ids=new Set<string>();let chars=0;
 for(const b of value.blocks){if(!record(b)||Object.keys(b).some(key=>!BLOCK_FIELDS.has(key))||!text(b.id,160)||ids.has(b.id)||!['text','cell-value','cell-formula','number-format'].includes(String(b.kind))||!text(b.oldLocation,500,true)||!text(b.newLocation,500,true)||!text(b.before,40000,true)||!text(b.after,40000,true)||b.before===b.after)throw expectedHttpError('invalid_request');ids.add(b.id);chars+=b.oldLocation.length+b.newLocation.length+b.before.length+b.after.length;}
 const comments=new Set<string>();for(const c of value.comments){if(!record(c)||!text(c.id,160)||comments.has(c.id)||!text(c.content,40000))throw expectedHttpError('invalid_request');comments.add(c.id);chars+=c.content.length;}
 const c=value.coverage;if(Object.keys(c).some(key=>!COVERAGE_FIELDS.has(key))||!['complete','partial'].includes(String(c.extraction))||!Number.isSafeInteger(c.totalBlocks)||Number(c.totalBlocks)<ids.size||!Array.isArray(c.submittedBlockIds)||c.submittedBlockIds.length!==ids.size||new Set(c.submittedBlockIds).size!==ids.size||!c.submittedBlockIds.every(id=>typeof id==='string'&&ids.has(id))||!Array.isArray(c.omittedReasons)||c.omittedReasons.length>30||!c.omittedReasons.every(r=>text(r,500)))throw expectedHttpError('invalid_request');
 chars+=c.omittedReasons.join('').length;if(chars>40000)throw expectedHttpError('payload_too_large');
 if(!value.blocks.length)throw new DomainError({code:'NO_CONTENT_CHANGES',status:422,publicMessage:'未检测到文本、数值或公式差异，意见保持原状态。',reasonCode:'no_content_changes'});
 if(value.blocks.every(b=>b.kind==='number-format'))throw new DomainError({code:'FORMAT_ONLY_CHANGES',status:422,publicMessage:'本次仅有数字格式变化，请人工确认。',reasonCode:'format_only_changes'});
}
export function validateComparisonResults(value:unknown,input:ComparisonMaterial):ValidatedCheck[] {
 const items=Array.isArray(value)?value:[];
 return input.comments.map(c=>{
  const failed:ValidatedCheck={commentId:c.id,status:'failed',verdict:null,evidence:[],reason:'',error:'核对结果缺失或证据无效，请重新生成或人工确认。'};
  const matches=items.filter(i=>record(i)&&i.commentId===c.id);if(matches.length!==1)return failed;const item=matches[0] as Record<string,unknown>;
  if(!VERDICTS.includes(item.verdict as Verdict)||!text(item.reason,200)||!Array.isArray(item.evidence)||item.evidence.length>10||(item.verdict==='closed'&&!item.evidence.length))return failed;
  const evidence:ComparisonEvidence[]=[];for(const e of item.evidence){if(!record(e)||!text(e.blockId,160)||!text(e.quote,60))return failed;const block=input.blocks.find(b=>b.id===e.blockId);if(!block||(!block.before.includes(e.quote)&&!block.after.includes(e.quote)))return failed;evidence.push({blockId:e.blockId,quote:e.quote});}
  return {commentId:c.id,status:'completed',verdict:item.verdict as Verdict,evidence,reason:item.reason,error:null};
 });
}
