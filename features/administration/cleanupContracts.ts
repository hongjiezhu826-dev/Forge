import {strictObject} from './batchContracts';
import {mutationUuid} from './stockContracts';

export type SupplyCleanupKind='trash'|'audit';
export type SupplyCleanupReceipt={id:string;kind:SupplyCleanupKind;count:number;affected:number;completed:boolean};
export function parseCleanupPreparation(input:unknown){
 const value=strictObject(input,['id','kind']);
 if(value.kind!=='trash'&&value.kind!=='audit')throw new TypeError('清理范围无效。');
 return {id:mutationUuid(value.id),kind:value.kind};
}
export function parseCleanupExecution(input:unknown){
 const value=strictObject(input,['id']);
 return {id:mutationUuid(value.id)};
}
