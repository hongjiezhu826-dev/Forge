import {strictObject} from './batchContracts';
import {mutationUuid} from './stockContracts';
export type MonthlyLimitScope='person'|'department';
export type MonthlyLimitRow={scope:MonthlyLimitScope;subjectId:string;subjectName:string;monthlyLimit:number;version:number;used:number};
export type MonthlyLimitsView={month:string;monthStart:string;monthEnd:string;limits:MonthlyLimitRow[];people:{userId:string;name:string;source?:'feishu'|'web';departmentName?:string}[];departments:{departmentId:string;name:string;people:number}[]};
export type SetMonthlyLimitInput={id:string;scope:MonthlyLimitScope;subjectId:string;version:number;monthlyLimit:number};
export const MAX_MONTHLY_LIMIT=99999999;
export const monthlyLimitScopes:readonly MonthlyLimitScope[]=['person','department'];
/** Beijing calendar month, matching the stock window used by the catalog. */
export function monthWindow(now=new Date()){
 const shifted=new Date(now.getTime()+8*3600000),start=Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),1)-8*3600000,end=Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth()+1,1)-8*3600000;
 return {month:new Date(start+8*3600000).toISOString().slice(0,7),start:new Date(start).toISOString(),end:new Date(end).toISOString()};
}
/** `0` records "no cap"; a missing row means the same thing. */
export function monthlyLimitLabel(value:number){return value>0?`${value.toLocaleString('zh-CN')}`:'不限额';}
export function parseSetMonthlyLimit(input:unknown):SetMonthlyLimitInput{
 const row=strictObject(input,['id','scope','subjectId','version','monthlyLimit']);
 if(row.scope!=='person'&&row.scope!=='department')throw new TypeError('限额对象类型无效。');
 if(typeof row.subjectId!=='string'||!row.subjectId||row.subjectId.length>120||row.subjectId!==row.subjectId.trim())throw new TypeError('请选择需要设置限额的人员或部门。');
 if(!Number.isSafeInteger(row.version)||Number(row.version)<0||Number(row.version)>=Number.MAX_SAFE_INTEGER)throw new TypeError('限额版本无效，请重新打开设置。');
 if(!Number.isSafeInteger(row.monthlyLimit)||Number(row.monthlyLimit)<0||Number(row.monthlyLimit)>MAX_MONTHLY_LIMIT)throw new TypeError('每月限额须为 0 至 99999999 的整数，0 表示不限额。');
 return {id:mutationUuid(row.id),scope:row.scope as MonthlyLimitScope,subjectId:row.subjectId,version:row.version as number,monthlyLimit:row.monthlyLimit as number};
}
