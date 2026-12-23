import {DomainError} from '../server/httpErrors';
import {validateHandwrittenSignature} from '../recruitmentIntake/schema';
export const BACKGROUND_AUTHORIZATION_VERSION = 'S8-07-v1';
export const BACKGROUND_COMPANY_NAME = '示例企业';
export type BackgroundCheckStatus = 'sending'|'sent'|'failed'|'unknown'|'submitted'|'revoked';
export type BackgroundCheckPayload = {
 identityNumber:string;
 education?:Array<{school:string;major:string;degree:string;startDate:string;endDate:string}>;
 employment?:Array<{company:string;position:string;startDate:string;endDate:string;description:string}>;
 noEmployment?:boolean;
 references?:Array<{name:string;company:string;relationship:string;phone:string;email:string}>;
 referenceNote?:string;
 qualifications?:string;
 notes?:string;
 consent:true;handwrittenSignature:string;authorizationVersion:string;
};
export type BackgroundCheckSummary = {id:string;status:BackgroundCheckStatus;expiresAt:string;sentAt:string|null;submittedAt:string|null;version:number;contactName:string;contactPhone:string;contactEmail:string;errorCode:string|null};
export type BackgroundOfferOption = {offerId:string;applicationId:string;candidateName:string;positionTitle:string;email:string;check:BackgroundCheckSummary|null};
export type BackgroundPublicView = {companyName:string;candidateName:string;positionTitle:string;expiresAt:string;status:BackgroundCheckStatus;contactName:string;contactPhone:string;contactEmail:string;authorizationVersion:string;authorizationText?:string};
const fail = (message:string):never => {throw new DomainError({code:'BACKGROUND_CHECK_INVALID',status:400,publicMessage:message,reasonCode:'background_check_invalid'});};
const keys = ['identityNumber','education','employment','noEmployment','references','referenceNote','qualifications','notes','consent','handwrittenSignature','authorizationVersion'];
function object(value:unknown,allowed:string[]):Record<string,unknown> {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))return fail('资料包含无效或不支持的字段。');
 return value as Record<string,unknown>;
}
function text(value:unknown,label:string,max:number,required=true,multiline=false):string {
 if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)||(!multiline&&/[\r\n\t]/.test(value)))return fail(`${label}内容无效或过长。`);
 const result=value.trim();if(required&&!result)return fail(`请填写${label}。`);return result;
}
function dates(row:Record<string,string>) {
 for(const key of ['startDate','endDate']){const m=/^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(row[key]);if(!m)return fail('请填写有效的开始和结束日期。');const y=+m[1],month=+m[2],d=+(m[3]||1);if(y<1900||y>2200||month<1||month>12||d<1||d>new Date(Date.UTC(y,month,0)).getUTCDate())return fail('日期无效。');}
 if(row.startDate.padEnd(10,'-01')>row.endDate.padEnd(10,'-01'))return fail('结束日期不能早于开始日期。');
}
export function validateBackgroundCheckPayload(input:unknown):BackgroundCheckPayload {
 const data=object(input,keys);
 if(data.consent!==true)return fail('请阅读并确认背景调查授权委托书。');
 if(data.authorizationVersion!==BACKGROUND_AUTHORIZATION_VERSION)return fail('授权书版本已变化，请重新打开邀请。');
 const output:Record<string,unknown>={
  identityNumber:text(data.identityNumber,'身份证号',80,true,false),
  consent:true,
  authorizationVersion:BACKGROUND_AUTHORIZATION_VERSION,
 };
 // 向后兼容历史可选字段：若提交中包含旧版字段，仍执行格式与长度校验，但不强制要求填写。
 if(data.noEmployment!==undefined){
  if(typeof data.noEmployment!=='boolean')return fail('工作经历状态无效。');
  output.noEmployment=data.noEmployment;
 }
 for(const [key,label,max] of [['referenceNote','证明人补充说明',1000],['qualifications','专业资格及证书',3000],['notes','补充说明',3000]] as const){
  if(data[key]!==undefined)output[key]=text(data[key],label,max,false,true);
 }
 const sections=[['education',0,6,['school','major','degree','startDate','endDate']],['employment',0,10,['company','position','startDate','endDate','description']],['references',0,8,['name','company','relationship','phone','email']]] as const;
 for(const [key,min,max,fields] of sections){
  if(data[key]===undefined)continue;
  const rows=data[key];
  if(!Array.isArray(rows)||rows.length<min||rows.length>max)return fail(`${key==='education'?'教育经历':key==='employment'?'工作经历':'证明人'}数量无效。`);
  output[key]=rows.map(value=>{const row=object(value,[...fields]);const result:Record<string,string>={};for(const field of fields)result[field]=text(row[field],field,field==='description'?2000:field==='email'?254:field==='phone'?80:300,field!=='email'&&field!=='description',field==='description');if(key!=='references')dates(result);else {if(!/^[+\d ()-]{7,80}$/.test(result.phone)||result.phone.replace(/\D/g,'').length<7||result.phone.replace(/\D/g,'').length>18)return fail('证明人联系电话无效。');if(result.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email))return fail('证明人邮箱无效。');}return result;});
 }
 try{output.handwrittenSignature=validateHandwrittenSignature(data.handwrittenSignature);}catch{return fail('请重新手写签名，签名须为900×300像素且不超过80KB的PNG图片。');}
 return output as BackgroundCheckPayload;
}
