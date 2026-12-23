import { FeishuError, tenantToken, type FeishuConfig, type FeishuMutationGuard } from './feishuClient';
import { baseFields, type SupplyRecord } from '../../features/administration/contracts';
import {inboundBaseFields,type InboundRecord} from '../../features/administration/stockContracts';
export type LedgerDestination={base_app_token:string;base_table_id:string};
async function baseRequest(config:FeishuConfig,path:string,body:unknown,beforeMutation?:FeishuMutationGuard){
 const token=await tenantToken(config);let response:Response;
 await beforeMutation?.();
 try{response=await fetch('https://open.feishu.cn/open-apis/bitable/v1/'+path,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000),redirect:'manual'});}catch{throw new FeishuError('BASE_NETWORK',true);}
 const value=await response.json().catch(()=>null) as {code?:number;data?:{items?:{record_id:string}[];has_more?:boolean;record?:{record_id:string}}}|null;
 if(response.ok&&(!value||typeof value.code!=='number'))throw new FeishuError('BASE_RESPONSE_UNKNOWN',true);
 if(!response.ok||!value||value.code!==0)throw new FeishuError(`BASE_${value?.code??response.status}`,response.status>=500||response.status===429||[1254290,1254291,1255040,99991400].includes(value?.code??0));
 if(!value.data)throw new FeishuError('BASE_RESPONSE_UNKNOWN',true);return value.data;
}
export async function writeSupplyLedger(record:SupplyRecord,destination:LedgerDestination,config:FeishuConfig,beforeMutation?:FeishuMutationGuard):Promise<{recordId:string}>{
 return writeLedgerRecord(record.id,'领用单号',baseFields(record),destination,config,beforeMutation);
}
export async function writeInboundLedger(record:InboundRecord,destination:LedgerDestination,config:FeishuConfig,beforeMutation?:FeishuMutationGuard):Promise<{recordId:string}>{
 return writeLedgerRecord(record.id,'入库单号',inboundBaseFields(record),destination,config,beforeMutation);
}
export async function writeLedgerRecord(id:string,key:string,fields:Record<string,unknown>,destination:LedgerDestination,config:FeishuConfig,beforeMutation?:FeishuMutationGuard,clientToken=id):Promise<{recordId:string}>{
 if(!/^[A-Za-z0-9]{5,80}$/.test(destination.base_app_token)||!/^tbl[A-Za-z0-9]{3,77}$/.test(destination.base_table_id))throw new FeishuError('BASE_DESTINATION_INVALID');
 const path=`apps/${destination.base_app_token}/tables/${destination.base_table_id}/records`;
 const found=await baseRequest(config,path+'/search?page_size=2',{field_names:[key],filter:{conjunction:'and',conditions:[{field_name:key,operator:'is',value:[id]}]}});
 if(!Array.isArray(found.items)||typeof found.has_more!=='boolean')throw new FeishuError('BASE_SEARCH_UNKNOWN',true);
 if(found.items.length>1||found.has_more)throw new FeishuError('BASE_DUPLICATE_RECORDS');
 if(found.items.length===1){if(typeof found.items[0]?.record_id!=='string'||!found.items[0].record_id)throw new FeishuError('BASE_RECORD_UNKNOWN',true);return {recordId:found.items[0].record_id};}
 const result=await baseRequest(config,path+'?client_token='+encodeURIComponent(clientToken),{fields},beforeMutation);
 if(typeof result.record?.record_id!=='string'||!result.record.record_id)throw new FeishuError('BASE_CREATE_UNKNOWN',true);return {recordId:result.record.record_id};
}
