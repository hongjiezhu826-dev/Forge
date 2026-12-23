import {env} from 'cloudflare:workers';
import {describeAuditEntry,estimateCost,parseAuditType,parseStatisticsMonth,parseStatisticsPrices,type SupplyAuditPage,type SupplyAuditRow,type SupplyStatistics} from '../features/administration/insightContracts';
import {readStatisticsReset} from './administrationStatisticsReset';
import {supplyAuditRowsForWarehouse} from './administrationAuditSource';
import {monthWindow} from '../features/administration/limitContracts';
import {supplyAccess,type AdministrationActor} from './administration';
import {warehouseSql,scopeWarehouse,translatedSupplyRow} from './administrationWarehouses';
import {effectiveQuantitySql} from './administrationQuantities';
import {readSupplyPreference} from './administrationPreferences';
const rejectedLine=`NOT EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id)`;
/** Beijing calendar month bounds for a `YYYY-MM` label. */
function bounds(month:string){
 const [year,monthPart]=month.split('-').map(Number);
 return {start:new Date(Date.UTC(year,monthPart-1,1)-8*3600000).toISOString(),end:new Date(Date.UTC(year,monthPart,1)-8*3600000).toISOString()};
}
/**
 * Quantities come from server aggregation only. Unit prices are optional read-time inputs,
 * because the supplies domain stores no price column and this batch adds no table for one.
 */
export async function supplyStatistics(actor:AdministrationActor,query:URLSearchParams,db=env.DB):Promise<SupplyStatistics>{
 const {scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,current=monthWindow();
 const month=parseStatisticsMonth(query.get('month')??undefined,current.month),prices=parseStatisticsPrices(query.get('prices')??undefined),window=bounds(month);
 const {sequence,reset}=await readStatisticsReset(db,group,scopeWarehouse(scope));
 const [items,departments,totals,months]=await Promise.all([
  db.prepare(`SELECT r.item_id itemId,max(r.translations_json) translations_json,max(r.item_name) itemName,max(r.unit) unit,sum(${effectiveQuantitySql}) quantity,count(*) records,count(DISTINCT r.requester_id) people
   FROM administration_requests r WHERE ${warehouseSql(scope,'r')} AND r.account_group_id=? AND r.rowid>? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}
   GROUP BY r.item_id ORDER BY quantity DESC,itemId ASC LIMIT 12`).bind(group,sequence,window.start,window.end).all<{itemId:string;itemName:string;unit:string;quantity:number;records:number;people:number}>(),
  db.prepare(`SELECT COALESCE(NULLIF(r.requester_department_id,''),e.department_id,'') departmentId,
   COALESCE(NULLIF(max(CASE WHEN r.requester_department_id<>'' THEN r.requester_department_name ELSE e.department_name END),''),'未归属部门') name,
   sum(${effectiveQuantitySql}) quantity,count(*) records,count(DISTINCT r.requester_id) people
   FROM administration_requests r LEFT JOIN (SELECT account_group_id,name,min(department_id) department_id,min(department_name) department_name,count(*) records
    FROM employee_records WHERE status='active' AND employment_status='active' AND deleted_at='' AND department_id<>'' GROUP BY account_group_id,name) e
   ON r.requester_directory_id='' AND r.requester_union_id='' AND e.account_group_id=r.account_group_id AND e.name=r.requester_name AND e.records=1
   WHERE ${warehouseSql(scope,'r')} AND r.account_group_id=? AND r.rowid>? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}
   GROUP BY departmentId ORDER BY quantity DESC,departmentId ASC LIMIT 12`).bind(group,sequence,window.start,window.end).all<{departmentId:string;name:string;quantity:number;records:number;people:number}>(),
  db.prepare(`SELECT COALESCE(sum(${effectiveQuantitySql}),0) quantity,count(*) records,count(DISTINCT r.requester_id) people FROM administration_requests r
   WHERE ${warehouseSql(scope,'r')} AND r.account_group_id=? AND r.rowid>? AND r.created_at>=? AND r.created_at<? AND ${rejectedLine}`).bind(group,sequence,window.start,window.end).first<{quantity:number;records:number;people:number}>(),
  db.prepare(`SELECT strftime('%Y-%m',r.created_at,'+8 hours') month,sum(${effectiveQuantitySql}) quantity,count(*) records FROM administration_requests r
   WHERE ${warehouseSql(scope,'r')} AND r.account_group_id=? AND r.rowid>? AND ${rejectedLine} GROUP BY month ORDER BY month DESC LIMIT 12`).bind(group,sequence).all<{month:string;quantity:number;records:number}>(),
 ]);
 await supplyAccess(actor,db,true);
 const priced=items.results.map(item=>{
  const unitPrice=prices?.[item.itemId]??null,cost=estimateCost(item.quantity,unitPrice);
  return {...translatedSupplyRow(item),unitPrice,cost};
 });
 const costs=priced.map(item=>item.cost).filter((cost):cost is number=>cost!==null);
 return {reset,month,monthStart:window.start,monthEnd:window.end,
  totals:{quantity:totals?.quantity??0,records:totals?.records??0,people:totals?.people??0,cost:costs.length?Math.round(costs.reduce((sum,cost)=>sum+cost,0)*100)/100:null,pricedItems:costs.length},
  items:priced,departments:departments.results,months:months.results,hasPrices:costs.length>0};
}
/** Read-only union of the four append-only administration histories. */
export async function supplyAudit(actor:AdministrationActor,query:URLSearchParams,db=env.DB):Promise<SupplyAuditPage>{
 const {scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,type=parseAuditType(query.get('type')??undefined),page=Number(query.get('page')??1);
 if(!Number.isSafeInteger(page)||page<1||page>100000)throw new TypeError('页码无效。');
 const union=supplyAuditRowsForWarehouse(scopeWarehouse(scope));
 const scopeBindings=[group,group,group,group];
 const [rows,total]=await Promise.all([
  db.prepare(`SELECT id,type,occurredAt,actorName,actorUsername,itemName,unit,action,quantity,note,requestId FROM (${union}) WHERE (?='all' OR type=?) ORDER BY occurredAt DESC,type DESC,id DESC LIMIT 25 OFFSET ?`).bind(...scopeBindings,type,type,(page-1)*25).all<SupplyAuditRow>(),
  db.prepare(`SELECT count(*) total FROM (${union}) WHERE (?='all' OR type=?)`).bind(...scopeBindings,type,type).first<{total:number}>(),
 ]);
 await supplyAccess(actor,db,true);
 const preference=await readSupplyPreference(db,group,scope.actorUserId);
 return {entries:rows.results.map(row=>describeAuditEntry(row,preference.locale)),total:total?.total??0,page,pageSize:25,type};
}
