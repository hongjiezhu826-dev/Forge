import {expectedHttpError} from '../../server/httpErrors';
import type {
  CreateStakeholderContactInput,CreateStakeholderInput,DeleteStakeholderInput,ListStakeholderPageInput,
  StakeholderCursor,StakeholderDetailsVisibility,UpdateStakeholderInput,UpdateStakeholderSettingsInput,
} from './types';

type Input=Record<string,unknown>;
const fail=():never=>{throw expectedHttpError('invalid_request');};
function object(value:unknown):Input{if(!value||typeof value!=='object'||Array.isArray(value))return fail();return value as Input;}
function only(value:Input,allowed:readonly string[]){if(Object.keys(value).some(key=>!allowed.includes(key)))fail();}
function text(value:unknown,max:number,optional=false){
  if(typeof value!=='string'||value.length>max||/\u0000/u.test(value))return fail();
  const result=value.trim();if(!optional&&!result)return fail();return result;
}
function integer(value:unknown,min=1,max=Number.MAX_SAFE_INTEGER){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)return fail();return value;}
function score(value:unknown){return integer(value,0,10);}
function visibility(value:unknown,defaultValue:StakeholderDetailsVisibility='managers'){
  const result=value===undefined?defaultValue:value;if(result!=='managers'&&result!=='project')return fail();return result;
}
function nullableUsername(value:unknown){return value===null||value===undefined||value===''?null:text(value,160);}
function optionalBoolean(value:unknown){if(typeof value!=='boolean')return fail();return value;}

export function parseCreateStakeholderInput(value:unknown):CreateStakeholderInput{
  const input=object(value);only(input,['projectId','name','orgRole','memberUsername','power','support','positioned','concern','detailsVisibility','requestKey']);
  const hasPower=input.power!==undefined,hasSupport=input.support!==undefined;if(hasPower!==hasSupport)fail();
  return {projectId:text(input.projectId,160),name:text(input.name,100),orgRole:text(input.orgRole??'',200,true),
    memberUsername:nullableUsername(input.memberUsername),power:hasPower?score(input.power):5,support:hasSupport?score(input.support):5,
    positioned:input.positioned===undefined?(hasPower&&hasSupport):optionalBoolean(input.positioned),
    concern:text(input.concern??'',2000,true),detailsVisibility:visibility(input.detailsVisibility),requestKey:text(input.requestKey,128)};
}

export function parseUpdateStakeholderInput(value:unknown):UpdateStakeholderInput{
  const input=object(value);const mutable=['name','orgRole','memberUsername','power','support','positioned','concern','detailsVisibility'];
  only(input,['projectId','id','revision','requestKey',...mutable]);if(!mutable.some(key=>Object.hasOwn(input,key)))fail();
  const result:UpdateStakeholderInput={projectId:text(input.projectId,160),id:text(input.id,160),revision:integer(input.revision),requestKey:text(input.requestKey,128)};
  if(Object.hasOwn(input,'name'))result.name=text(input.name,100);
  if(Object.hasOwn(input,'orgRole'))result.orgRole=text(input.orgRole,200,true);
  if(Object.hasOwn(input,'memberUsername'))result.memberUsername=nullableUsername(input.memberUsername);
  if(Object.hasOwn(input,'power'))result.power=score(input.power);
  if(Object.hasOwn(input,'support'))result.support=score(input.support);
  if(Object.hasOwn(input,'positioned'))result.positioned=optionalBoolean(input.positioned);
  if(Object.hasOwn(input,'concern'))result.concern=text(input.concern,2000,true);
  if(Object.hasOwn(input,'detailsVisibility'))result.detailsVisibility=visibility(input.detailsVisibility);
  return result;
}

export function parseDeleteStakeholderInput(value:unknown):DeleteStakeholderInput{
  const input=object(value);only(input,['projectId','id','revision','requestKey']);
  return {projectId:text(input.projectId,160),id:text(input.id,160),revision:integer(input.revision),requestKey:text(input.requestKey,128)};
}

/** Removing one recorded score move: the map trail drawn from it disappears too. */
export function parseDeleteStakeholderHistoryInput(value:unknown){
  const input=object(value);only(input,['projectId','stakeholderId','historyId','requestKey']);
  return {projectId:text(input.projectId,160),stakeholderId:text(input.stakeholderId,160),historyId:text(input.historyId,160),requestKey:text(input.requestKey,128)};
}

export function shanghaiDate(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)?.value??'';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function validDate(value:unknown,today:string){
  const result=text(value,10);if(!/^\d{4}-\d{2}-\d{2}$/u.test(result)||result>today)return fail();
  const [year,month,day]=result.split('-').map(Number);const date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return fail();return result;
}
export function parseCreateStakeholderContactInput(value:unknown,today=shanghaiDate()):CreateStakeholderContactInput{
  const input=object(value);only(input,['projectId','stakeholderId','revision','contactDate','method','summary','reaction','power','support','detailsVisibility','requestKey']);
  const hasPower=input.power!==undefined&&input.power!==null,hasSupport=input.support!==undefined&&input.support!==null;if(hasPower!==hasSupport)fail();
  return {projectId:text(input.projectId,160),stakeholderId:text(input.stakeholderId,160),revision:integer(input.revision),
    contactDate:validDate(input.contactDate,today),method:text(input.method,100),summary:text(input.summary,2000),
    reaction:text(input.reaction??'',1000,true),power:hasPower?score(input.power):null,support:hasSupport?score(input.support):null,
    detailsVisibility:visibility(input.detailsVisibility),requestKey:text(input.requestKey,128)};
}

export function parseUpdateStakeholderSettingsInput(value:unknown):UpdateStakeholderSettingsInput{
  const input=object(value);only(input,['projectId','revision','thresholdDays','requestKey']);
  return {projectId:text(input.projectId,160),revision:integer(input.revision),thresholdDays:integer(input.thresholdDays,1,365),requestKey:text(input.requestKey,128)};
}
export function parseStakeholderPageInput(value:unknown):ListStakeholderPageInput{
  const input=object(value);only(input,['projectId','stakeholderId','cursor']);
  const result:ListStakeholderPageInput={projectId:text(input.projectId,160),stakeholderId:text(input.stakeholderId,160)};
  if(input.cursor!==undefined)result.cursor=text(input.cursor,1000);return result;
}

export function encodeStakeholderCursor(cursor:StakeholderCursor){
  return btoa(JSON.stringify(cursor)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'');
}
export function decodeStakeholderCursor(value:string):StakeholderCursor{
  try{
    const padded=value.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(value.length/4)*4,'=');
    const parsed=JSON.parse(atob(padded)) as unknown,input=object(parsed);only(input,['createdAt','id']);
    const createdAt=text(input.createdAt,40),id=text(input.id,160);
    if(Number.isNaN(Date.parse(createdAt)))return fail();return {createdAt,id};
  }catch(error){if(error&&typeof error==='object'&&'status' in error)throw error;return fail();}
}
