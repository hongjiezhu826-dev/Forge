import {DEVELOPMENT_DIMENSIONS} from '../talent/developmentTypes';
import type {IdpSource} from './sourceTypes';

export function idpRecord(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
const text=(value:unknown)=>typeof value==='string'&&Boolean(value.trim());
const strategies=new Set(['next-level-gap','current-gap-next-level','current-level-gap']);
export function validIdpGoals(value:unknown):boolean{
 if(!Array.isArray(value)||value.length!==2||Object.keys(value).length!==2)return false;
 const actions=value.map(idpRecord);
 return new Set(actions.map(action=>action.id)).size===2&&actions.every(action=>{
  const quarters=action.quarters;
  return ['id','gap','title','owner','dueDate','completionStandard'].every(key=>text(action[key]))
   &&typeof action.progress==='number'&&Number.isFinite(action.progress)&&action.progress>=0&&action.progress<=100
   &&typeof action.status==='string'&&['not-started','in-progress','overdue','completed'].includes(action.status)
   &&Array.isArray(quarters)&&quarters.length===4&&Object.keys(quarters).length===4
   &&quarters.every((raw,index)=>{const quarter=idpRecord(raw);return quarter.quarter===['Q1','Q2','Q3','Q4'][index]&&text(quarter.milestone)&&text(quarter.deliverable);});
 });
}
/** Legacy absence is qualification-only and never fabricates a review identity. */
export function readIdpSource(value:unknown):IdpSource|null{
 const plan=idpRecord(value);
 if(plan.source===undefined){return text(plan.reviewId)&&typeof plan.strategy==='string'&&strategies.has(plan.strategy)?{type:'qualification_review',reviewId:plan.reviewId as string,strategy:plan.strategy as 'current-level-gap'}:null;}
 const source=idpRecord(plan.source);
 if(source.type==='qualification_review'){
  if(Object.keys(source).some(key=>!['type','reviewId','strategy'].includes(key))||!text(source.reviewId)||source.reviewId!==plan.reviewId||typeof source.strategy!=='string'||!strategies.has(source.strategy)||source.strategy!==plan.strategy)return null;
  return source as IdpSource;
 }
 if(source.type!=='talent_assessment'||Object.keys(source).some(key=>!['type','publicationId','publicationVersion','employeeRecordId','selectedDimensionIds'].includes(key))
  ||!text(source.publicationId)||!Number.isSafeInteger(source.publicationVersion)||Number(source.publicationVersion)<1||!text(source.employeeRecordId)||source.employeeRecordId!==plan.employeeId
  ||['reviewId','strategy','strategyLabel','targetLevel','currentLevel','comparisonLevel','strategyRationale','reviewSnapshot'].some(key=>Object.hasOwn(plan,key))
  ||!Array.isArray(source.selectedDimensionIds)||source.selectedDimensionIds.length<1||source.selectedDimensionIds.length>5
  ||new Set(source.selectedDimensionIds).size!==source.selectedDimensionIds.length||source.selectedDimensionIds.some(id=>typeof id!=='string'||!(DEVELOPMENT_DIMENSIONS as readonly string[]).includes(id)))return null;
 return source as IdpSource;
}
