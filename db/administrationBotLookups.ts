import type {SupplyLookupKind} from '../features/administration/botContracts';
import {localizeSupplyRecordItem, type SupplyItemTranslations, type SupplyLocale} from '../features/administration/locale';
import {supplyClaimHandlerKind, supplyPurchaseHandlerKind, type SupplyHandlerKind, type SupplyItemType} from '../features/administration/routingContracts';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {readSupplySettings, recipientAvailable, supplyRecipientIdentityGuard, visibleRecordSql} from './administration';
import type {SupplyWarehouseId} from './administrationPreferences';
import {issuedQuantitySql} from './administrationQuantities';
import {processingAnchorSql} from './administrationRouting';
import {unarchivedItemSql} from './administrationStock';
import {supplySettingsGuard} from './administrationWarehouses';
import {tenantTransactionCheck} from './tenantTransactions';
import {supplyBotEmployeeEligibility} from './administrationBotEmployees';

const pageSize=5;
const typeTerms:Record<SupplyItemType,string[]>={
 office:['办公用品','office','อุปกรณ์สำนักงาน','văn phòng phẩm'],
 laptop:['笔记本电脑','笔记本','笔电','laptop','notebook','โน้ตบุ๊ก','máy tính xách tay'],
 desktop:['台式电脑','台式机','desktop','คอมพิวเตอร์ตั้งโต๊ะ','máy tính để bàn'],
 monitor:['显示器','显示屏','monitor','จอภาพ','màn hình'],
 memory:['内存条','内存','memory','ram','แรม'],
};
const computerTerms=['电脑','计算机','computer','คอมพิวเตอร์','máy tính'];
const legacyDeviceNames=new Set(['电脑','计算机','笔记本电脑','笔电','台式电脑','台式机','显示器','内存条']);
function itemTypesFor(query:string):SupplyItemType[]{
 if(computerTerms.includes(query))return ['laptop','desktop'];
 return (Object.keys(typeTerms) as SupplyItemType[]).filter(type=>typeTerms[type].includes(query));
}

// These are the product names accepted by the HR bot's supplies_cart.catalog_matches.
const paperNames=['打印纸','复印纸','打印用纸','复印用纸','copypaper','printerpaper'];
const nameGroups:{names:string[];accessories?:string[]}[]=[
 {names:['鼠标','滑鼠','mouse'],accessories:['鼠标垫','滑鼠墊','滑鼠垫','mousepad','mousemat']},
 {names:['键盘','鍵盤','keyboard'],accessories:['键盘','鍵盤'].flatMap(name=>['清洁','清潔','膜','罩'].map(s=>name+s)).concat('keyboardclean','keyboardcover')},
 {names:['纸巾','抽纸','面巾纸'],accessories:['纸巾','抽纸','面巾纸'].flatMap(name=>[name+'盒',name+'架'])},
 {names:['显示器','显示屏','monitor'],accessories:['显示器','显示屏'].flatMap(name=>['支架','挂架','连接线'].map(s=>name+s)).concat('monitorstand','monitormount','monitorcable')},
 {names:['订书机','订书器']},{names:['回形针','曲别针']},{names:paperNames},
];
const nameVariants="SELECT itemName AS label UNION ALL SELECT atom FROM json_tree(translations_json) WHERE key='name' AND type='text'";
const specVariants="SELECT specification AS label UNION ALL SELECT atom FROM json_tree(translations_json) WHERE key='specification' AND type='text'";
const quantityWithUnit='(?:[1-9][0-9]{0,3}|[一二两三四五六七八九十百千][零〇一二两三四五六七八九十百千]{0,7})[个台件套块根批包提盒箱支本把袋瓶张卷只条片对副枚组双捆桶]';
const itemQuantity=new RegExp(`^${quantityWithUnit}|${quantityWithUnit}$`,'u');
function catalogNameFilter(query:string){
 const normalized=query.normalize('NFKC').toLowerCase().replace(/\s+/gu,'').replace(itemQuantity,'');
 const paper=/^(?:(a[0-9])(?:打印纸|复印纸|纸|paper)|(?:打印纸|复印纸)(a[0-9]))$/u.exec(normalized);
 const size=paper?.[1]||paper?.[2],group=nameGroups.find(row=>row.names.includes(normalized));
 if(!size&&!group)return;
 const digit=size?.[1],wide=digit?String.fromCharCode(digit.charCodeAt(0)+0xfee0):'';
 const aliases=size?[...paperNames,size+'纸',size+'paper']:group!.names;
 const bindings=[JSON.stringify(aliases)];
 let name="lower(replace(replace(replace(replace(replace(replace(label,' ',''),'　',''),char(9),''),char(10),''),char(13),''),char(160),''))";
 if(group?.names[0]==='纸巾')name=`replace(${name},'盒装','装')`;
 for(const accessory of group?.accessories??[]){name=`replace(${name},?,'')`;bindings.push(accessory);}
 if(digit){
  name=`replace(replace(replace(${name},'Ａ','a'),'ａ','a'),?,?)`;
  bindings.push(wide,digit);
 }
 let sql=`EXISTS(SELECT 1 FROM (${nameVariants}) AS names CROSS JOIN json_each(?) AS term WHERE instr(${name},term.value)>0)`;
 if(digit){
  // Keep spaces here: the 8 following "A4 " belongs to the paper weight in "A4 80g".
  sql+=` AND EXISTS(SELECT 1 FROM (${nameVariants} UNION ALL ${specVariants}) AS fields WHERE (label||' ') GLOB ?)`;
  bindings.push(`*[aAａＡ][${digit}${wide}][^0-9０-９]*`);
 }
 return {sql:'('+sql+')',bindings};
}

/** The same literal item search applies to scoped catalog items and immutable request snapshots. */
function itemFilter(query:string,includeReceipts=false){
 const term=query.trim().toLowerCase();
 if(!term)return {sql:'1=1',bindings:[]};
 const types=itemTypesFor(term),nameFilter=catalogNameFilter(term);
 if(types.length){
  // Older forms kept only a name, sometimes followed by " · specification" in the notice.
  const names=[...new Set([...(types.length===2?computerTerms:[]),...types.flatMap(type=>typeTerms[type])])];
  const endings=names.filter(name=>legacyDeviceNames.has(name));
  const typeSql=`(itemType IN (SELECT value FROM json_each(?)) OR lower(trim(itemName)) IN (SELECT value FROM json_each(?))
   OR ((itemType IS NULL OR itemType='office') AND EXISTS(SELECT 1 FROM json_each(?) n
    WHERE substr(itemName,-length(n.value))=n.value OR instr(itemName,n.value||' · ')>0)))`;
  const bindings=[JSON.stringify(types),JSON.stringify(names),JSON.stringify(endings)];
  return nameFilter?{sql:`(${typeSql} OR ${nameFilter.sql})`,bindings:[...bindings,...nameFilter.bindings]}:{sql:typeSql,bindings};
 }
 if(nameFilter)return nameFilter;
 const clauses=['instr(lower(itemName),?)>0','instr(lower(specification),?)>0',
  "EXISTS(SELECT 1 FROM json_tree(translations_json) t WHERE t.key IN ('name','specification') AND t.type='text' AND instr(lower(t.atom),?)>0)"];
 const bindings=[term,term,term];
 if(includeReceipts){clauses.push('lower(id)=?','lower(applicationId)=?');bindings.push(term,term);}
 return {sql:'('+clauses.join(' OR ')+')',bindings};
}

type HistoryRow={
 kind:SupplyLookupKind;handlerKind:SupplyHandlerKind;id:string;applicationId:string;itemName:string;specification:string;unit:string;quantity:number;
 status:'pending'|'fulfilled'|'accepted'|'rejected';createdAt:string;updatedAt:string;acknowledgedAt:string|null;
 issuedQuantity:number|null;translations_json:string;
};

const claimHistory=`SELECT 'claim' AS kind,r.handler_kind AS handlerKind,r.id,COALESCE(l.batch_id,r.id) AS applicationId,
 r.item_name AS itemName,r.specification,r.unit,r.quantity,r.translations_json,i.item_type AS itemType,
 CASE WHEN x.request_id IS NOT NULL THEN 'rejected' ELSE r.status END AS status,r.created_at AS createdAt,
 COALESCE(NULLIF(j.confirmed_at,''),NULLIF(r.fulfilled_at,''),NULLIF(a.confirmed_at,''),r.created_at) AS updatedAt,
 a.confirmed_at AS acknowledgedAt,${issuedQuantitySql} AS issuedQuantity
 FROM administration_requests r
 JOIN administration_items i ON i.account_group_id=r.account_group_id AND i.warehouse_id=r.warehouse_id AND i.id=r.item_id
 LEFT JOIN administration_request_batch_lines l ON l.account_group_id=r.account_group_id AND l.request_id=r.id
 LEFT JOIN administration_rejection_lines x ON x.account_group_id=r.account_group_id AND x.request_id=r.id
 LEFT JOIN administration_rejections j ON j.account_group_id=x.account_group_id AND j.id=x.rejection_id
 LEFT JOIN administration_acknowledgments a ON a.account_group_id=r.account_group_id AND a.request_id=${processingAnchorSql()}
 WHERE r.account_group_id=? AND r.warehouse_id=? AND r.requester_id=? AND ${visibleRecordSql}`;

/** Purchase requests predating item snapshots recorded the original item and unit in their notice. */
function oldPurchaseNoticeLine(label:'物品'|'需求数量'){
 const prefix=`char(10)||'${label}：'`;
 const tail=`substr(p.notice_text,instr(p.notice_text,${prefix})+length(${prefix}))`;
 return `CASE WHEN instr(p.notice_text,${prefix})>0 THEN substr(${tail},1,instr(${tail}||char(10),char(10))-1) END`;
}
const purchaseHistory=`SELECT 'purchase' AS kind,p.handler_kind AS handlerKind,p.id,p.id AS applicationId,
 COALESCE(json_extract(p.request_json,'$.name'),json_extract(p.destination_json,'$.itemSnapshot.name'),${oldPurchaseNoticeLine('物品')},i.name,'缺货物品') AS itemName,
 COALESCE(json_extract(p.request_json,'$.specification'),json_extract(p.destination_json,'$.itemSnapshot.specification'),'') AS specification,
 COALESCE(json_extract(p.request_json,'$.unit'),json_extract(p.destination_json,'$.itemSnapshot.unit'),
  trim(substr(${oldPurchaseNoticeLine('需求数量')},length(json_extract(p.request_json,'$.quantity'))+1)),i.unit,'') AS unit,
 json_extract(p.request_json,'$.quantity') AS quantity,
 COALESCE(json_extract(p.destination_json,'$.itemSnapshot.translations'),'{}') AS translations_json,
 COALESCE(json_extract(p.request_json,'$.itemType'),i.item_type) AS itemType,
 COALESCE(d.decision,'pending') AS status,p.created_at AS createdAt,COALESCE(d.decided_at,p.created_at) AS updatedAt,
 NULL AS acknowledgedAt,NULL AS issuedQuantity
 FROM administration_purchase_requests p
 LEFT JOIN administration_purchase_decisions d ON d.account_group_id=p.account_group_id AND d.request_id=p.id
 LEFT JOIN administration_items i ON i.account_group_id=p.account_group_id AND i.warehouse_id=p.warehouse_id AND i.id=json_extract(p.request_json,'$.itemId')
 WHERE p.account_group_id=? AND p.warehouse_id=? AND p.actor_id=?
 AND COALESCE(json_extract(p.destination_json,'$.requester.employeeId'),?)=?`;

function historyRecord(row:HistoryRow,locale:SupplyLocale){
 const translations=JSON.parse(row.translations_json) as SupplyItemTranslations;
 // Chinese receipts retain the recorded unit unless the snapshot supplied an explicit translation.
 const zh={name:row.itemName,specification:row.specification,unit:row.unit,...translations?.zh};
 const {itemName,specification,unit}=localizeSupplyRecordItem({itemName:row.itemName,specification:row.specification,unit:row.unit,translations:{...translations,zh}},locale);
 const common={kind:row.kind,id:row.id,applicationId:row.applicationId,itemName,specification,unit,quantity:row.quantity,status:row.status,createdAt:row.createdAt,updatedAt:row.updatedAt};
 if(row.kind==='purchase')return common;
 const issued=row.issuedQuantity??0;
 return {...common,issuedQuantity:issued,returnedQuantity:row.status==='pending'?0:row.quantity-issued,...(row.acknowledgedAt?{acknowledgedAt:row.acknowledgedAt}:{})};
}

const legacyClaim = "r.requester_directory_id='' AND r.requester_union_id=''";
const legacyOwner = `EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=r.account_group_id AND e.id=? AND e.id<>'' AND ${supplyBotEmployeeEligibility}
 AND (e.id=r.requester_username OR (e.employee_no<>'' AND e.employee_no=r.requester_username))
 AND NOT EXISTS(SELECT 1 FROM employee_records other WHERE other.account_group_id=e.account_group_id AND other.id<>e.id
  AND (other.id=r.requester_username OR (other.employee_no<>'' AND other.employee_no=r.requester_username))))`;
const migratedClaimOwner = `EXISTS(SELECT 1 FROM administration_supply_identities a WHERE a.account_group_id=r.account_group_id
 AND a.requester_id=r.requester_id AND a.legacy_verified=1 AND a.person_id=? AND a.union_id=?)`;

export async function personalSupplyHistory(db:D1Database,group:string,warehouse:SupplyWarehouseId,principalId:string,employeeId:string,locale:SupplyLocale,query:string,kind?:SupplyLookupKind,directory?:{personId:string;unionId:string},pendingPage?:number,contact?:{recordId:string;config:FeishuConfig|null;checks:D1PreparedStatement[]}){
 const scope=[group,warehouse,principalId],selects:string[]=[],bindings:string[]=[];
 if(kind!=='purchase'){
  bindings.push(...scope);
  if(directory){
   selects.push(claimHistory+` AND ((r.requester_directory_id<>'' AND r.requester_union_id<>'' AND r.requester_directory_id=? AND r.requester_union_id=?) OR (${legacyClaim} AND (${legacyOwner} OR ${migratedClaimOwner})))`);
   bindings.push(directory.personId,directory.unionId,employeeId,directory.personId,directory.unionId);
  }else selects.push(claimHistory+' AND '+legacyClaim);
 }
 if(kind!=='claim'&&employeeId){selects.push(purchaseHistory);bindings.push(...scope,employeeId,employeeId);}
 if(!selects.length)return {records:[],hasMore:false};
 if(contact){
  const row=await db.prepare(`SELECT * FROM (${selects.join(' UNION ALL ')}) AS history WHERE id=?`).bind(...bindings,contact.recordId).first<HistoryRow>();
  if(!row)return {records:[],hasMore:false};
  const handler=await currentContact(db,group,warehouse,row.handlerKind,contact.config,contact.checks);
  return {records:[historyRecord(row,locale)],hasMore:false,handler};
 }
 const filter=itemFilter(query,true);
 const source=`SELECT * FROM (${selects.join(' UNION ALL ')}) AS history WHERE ${filter.sql}`;
 const parameters=[...bindings,...filter.bindings];
 const recent=db.prepare(`${source} ORDER BY createdAt DESC,id DESC,kind LIMIT ?`).bind(...parameters,pageSize+1);
 const page=(rows:HistoryRow[])=>({records:rows.slice(0,pageSize).map(row=>historyRecord(row,locale)),hasMore:rows.length>pageSize});
 if(pendingPage===undefined)return page((await recent.all<HistoryRow>()).results);
 // Apply the same visibility, warehouse and identity filters to both result sets before paging.
 const pending=db.prepare(`${source} AND status='pending' ORDER BY createdAt,id,kind LIMIT ? OFFSET ?`)
  .bind(...parameters,pageSize+1,(pendingPage-1)*pageSize);
 const [latest,open]=await db.batch<HistoryRow>([recent,pending]);
 return {...page(latest.results),pending:{page:pendingPage,...page(open.results)}};
}

async function currentContact(db:D1Database,group:string,warehouse:SupplyWarehouseId,handlerKind:SupplyHandlerKind,config:FeishuConfig|null,checks:D1PreparedStatement[]){
 const settings=await readSupplySettings(db,group,warehouse,handlerKind);
 const available=settings&&await recipientAvailable(db,settings,config);
 if(available){
  for(const guard of [supplySettingsGuard(settings),supplyRecipientIdentityGuard(settings)])checks.push(tenantTransactionCheck(db,guard.sql,...guard.bindings));
 }
 return {handlerKind,recipientName:available?settings.recipient_name:''};
}

export async function currentSupplyHandlers(db:D1Database,group:string,warehouse:SupplyWarehouseId,query:string,kind:SupplyLookupKind,config:FeishuConfig|null){
 let types=itemTypesFor(query.trim().toLowerCase());
 if(query&&!types.length){
  const filter=itemFilter(query);
  const rows=await db.prepare(`SELECT DISTINCT itemType FROM (SELECT item_type AS itemType,name AS itemName,specification,translations_json
   FROM administration_items WHERE account_group_id=? AND warehouse_id=? AND enabled=1 AND ${unarchivedItemSql})
   WHERE ${filter.sql} ORDER BY itemType`).bind(group,warehouse,...filter.bindings).all<{itemType:SupplyItemType}>();
  types=rows.results.map(row=>row.itemType);
 }
 const route=kind==='purchase'?supplyPurchaseHandlerKind:supplyClaimHandlerKind;
 const kinds=[...new Set(types.map(type=>route(type,warehouse)))];
 const handlers:{handlerKind:SupplyHandlerKind;itemTypes:SupplyItemType[];recipientName:string}[]=[],checks:D1PreparedStatement[]=[];
 for(const handlerKind of kinds){
  const contact=await currentContact(db,group,warehouse,handlerKind,config,checks);
  handlers.push({...contact,itemTypes:types.filter(type=>route(type,warehouse)===handlerKind)});
 }
 return {handlers,checks};
}
