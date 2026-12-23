import {FeishuError,type FeishuConfig,type FeishuMutationGuard} from './feishuClient';
import {writeInboundLedger,writeSupplyLedger,writeLedgerRecord,type LedgerDestination} from './administrationFeishu';
import type {WarehouseSettings} from '../../db/administrationWarehouses';
import type {SupplyRecord} from '../../features/administration/contracts';
import type {InboundRecord} from '../../features/administration/stockContracts';

type Destination=LedgerDestination&Pick<WarehouseSettings,'warehouseId'|'ledgerKind'|'fieldMapping'|'inventoryTableId'>;
type Source={sourceRecordId?:string};
function linked(destination:Destination){
 if(destination.warehouseId==='th'&&destination.ledgerKind==='linked')return true;
 if(destination.warehouseId&&destination.warehouseId!=='cn'||destination.ledgerKind==='linked')throw new FeishuError('BASE_WAREHOUSE_INVALID');
 return false;
}
/** Existing Base link fields accept record identifiers, never translated names or local item IDs. */
function fields(destination:Destination,kind:'inbound'|'outbound',r:Source,id:string,date:string,quantity:number,note:string,person:string){
 if(!r.sourceRecordId||!/^rec[A-Za-z0-9]{3,80}$/u.test(r.sourceRecordId))throw new FeishuError('BASE_ITEM_SOURCE_MISSING');
 const mapping=destination.fieldMapping?.[kind],time=Date.parse(date);
 if(!mapping||['key','date','item','quantity'].some(key=>typeof mapping[key]!=='string'||!mapping[key]||mapping[key].length>120)||new Set(['key','date','item','quantity'].map(key=>mapping[key])).size!==4)throw new FeishuError('BASE_MAPPING_INVALID');
 if(!Number.isFinite(time)||!Number.isSafeInteger(quantity)||quantity<1)throw new FeishuError('BASE_RECORD_INVALID');
 const values:Record<string,unknown>={[mapping.key]:id,[mapping.date]:time,[mapping.item]:[r.sourceRecordId],[mapping.quantity]:quantity};
 if(mapping.note)values[mapping.note]=note;
 if(mapping.person)values[mapping.person]=person;
 return {key:mapping.key,values};
}
export async function writeSupplyWarehouseLedger(record:SupplyRecord&Source,destination:Destination,config:FeishuConfig,guard?:FeishuMutationGuard):Promise<{recordId:string}>{
 if(!linked(destination))return writeSupplyLedger(record,destination,config,guard);
 const body=fields(destination,'outbound',record,record.id,record.createdAt,record.quantity,record.note,record.requesterName);
 return writeLedgerRecord(record.id,body.key,body.values,destination,config,guard);
}
export async function writeSupplyWarehouseInbound(record:InboundRecord&Source,destination:Destination,config:FeishuConfig,guard?:FeishuMutationGuard):Promise<{recordId:string}>{
 if(!linked(destination))return writeInboundLedger(record,destination,config,guard);
 const body=fields(destination,'inbound',record,record.id,record.occurredAt,record.quantity,record.note,record.operatorName);
 return writeLedgerRecord(record.id,body.key,body.values,destination,config,guard);
}
export type SupplyRegistrationItem={id:string;name:string;specification:string;unit:string};
export async function registerSupplyWarehouseItem(item:SupplyRegistrationItem,destination:Destination,config:FeishuConfig,guard?:FeishuMutationGuard):Promise<{recordId:string;sourceCode:string}>{
 if(!linked(destination)||!destination.inventoryTableId)throw new FeishuError('BASE_WAREHOUSE_INVALID');
 const mapping=destination.fieldMapping?.inventory,required=['key','code','name','stock'];
 if(!mapping||required.some(key=>typeof mapping[key]!=='string'||!mapping[key]||mapping[key].length>120)||new Set(required.map(key=>mapping[key])).size!==required.length)throw new FeishuError('BASE_MAPPING_INVALID');
 const sourceCode=`FORGE-${item.id}`,values:Record<string,unknown>={[mapping.key]:item.id,[mapping.code]:sourceCode,[mapping.name]:item.name,[mapping.stock]:0};
 if(mapping.unit)values[mapping.unit]=item.unit;
 if(mapping.specification)values[mapping.specification]=item.specification;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['supply-item-registration',item.id]))));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=[...bytes.slice(0,16)].map(value=>value.toString(16).padStart(2,'0')).join(''),token=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
 const result=await writeLedgerRecord(item.id,mapping.key,values,{...destination,base_table_id:destination.inventoryTableId},config,guard,token);
 return {...result,sourceCode};
}
