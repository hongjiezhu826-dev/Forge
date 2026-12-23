import {strictObject} from './batchContracts';
import {mutationUuid} from './stockContracts';
import type {SupplyItemTranslations} from './locale';

export type PurchaseDecision='pending'|'accepted'|'rejected';
export type PurchaseReview={id:string;kind:'new_item'|'out_of_stock';requesterName:string;requesterUsername:string;name:string;specification:string;unit:string;translations?:SupplyItemTranslations;quantity:number;note:string;createdAt:string;decision:PurchaseDecision;reason:string;decidedAt:string;decidedBy:string;notificationStatus:''|'pending'|'sending'|'sent'|'failed'};
export type PurchaseReviews={requests:PurchaseReview[];total:number;page:number;pageSize:25};
export type PurchaseDecisionInput={id:string;requestId:string;decision:'accepted'|'rejected';reason:string};
export function parsePurchaseDecision(value:unknown):PurchaseDecisionInput{
 const row=strictObject(value,['id','requestId','decision','reason']);
 const id=mutationUuid(row.id),requestId=mutationUuid(row.requestId);
 if(row.decision!=='accepted'&&row.decision!=='rejected')throw new TypeError('请选择接受或拒绝。');
 if(typeof row.reason!=='string'||!row.reason.trim()||row.reason.trim().length>300||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(row.reason))throw new TypeError('请填写处理原因，最多 300 个字符。');
 return {id,requestId,decision:row.decision,reason:row.reason.trim()};
}
