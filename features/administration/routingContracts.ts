export const itStockItemTypes=['laptop','monitor','memory','desktop'] as const;
export const supplyItemTypes=['office',...itStockItemTypes] as const;
export function isItStockItemType(value:unknown):value is typeof itStockItemTypes[number]{return itStockItemTypes.some(kind=>kind===value);}
export type SupplyItemType=typeof supplyItemTypes[number];
export type SupplyHandlerKind='office'|'it';
export function parseSupplyItemType(value:unknown):SupplyItemType{
 if(typeof value!=='string'||!(supplyItemTypes as readonly string[]).includes(value))throw new TypeError('请选择有效的物品类型。');
 return value as SupplyItemType;
}
export function supplyClaimHandlerKind(itemType:SupplyItemType|undefined,warehouseId:'cn'|'th'):SupplyHandlerKind{return warehouseId==='cn'&&(itemType==='laptop'||itemType==='monitor'||itemType==='memory')?'it':'office';}
export function supplyPurchaseHandlerKind(itemType:SupplyItemType|undefined,warehouseId:'cn'|'th'):SupplyHandlerKind{return warehouseId==='cn'&&itemType==='desktop'?'it':supplyClaimHandlerKind(itemType,warehouseId);}
export const supplyItemTypeLabels:Record<SupplyItemType,string>={office:'办公用品',laptop:'笔记本电脑',monitor:'显示器',memory:'内存条',desktop:'台式机'};
