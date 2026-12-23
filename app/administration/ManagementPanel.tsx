'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationLocale} from './AdministrationLocale';
import {ClipboardList,MoreHorizontal} from 'lucide-react';
import {Menu,MenuItem} from '../components/ui/Menu';
import {Button} from '../components/ui/Button';
import {UpdatedValue} from '../components/ui/UpdatedValue';
import type {SupplyItem} from '../../features/administration/contracts';

type ManagementPanelProps={
 visible:SupplyItem[];
 filtered:boolean;
 busy:boolean;
 onEdit:(item:SupplyItem)=>void;
 onHistory:(item:SupplyItem,stockIn:boolean)=>void;
 onSafety:(item:SupplyItem)=>void;
 onArchive:(item:SupplyItem)=>void;
};

const safetyValue=(item:SupplyItem)=>typeof item.safetyStock==='number'?item.safetyStock:0;

export function ManagementPanel({visible,filtered,busy,onEdit,onHistory,onSafety,onArchive}:ManagementPanelProps){
 const {t,locale,localizeItem}=useAdministrationLocale();
 
 return <>
  {visible.length===0?<div className="administration-empty"><ClipboardList size={32}/><h2>{filtered?t("没有找到相符物品"):t("暂无物品")}</h2></div>:<div className="administration-table-wrap administration-manage-table"><table>
   <thead><tr><th>{t("物品名称")}</th><th>{t("规格")}</th><th>{t("分类")}</th><th>{t("单位")}</th><th className="administration-stock-cell">{t("剩余量")}</th><th className="administration-stock-cell">{t("安全库存")}</th><th className="administration-stock-cell">{t("近15天领用")}</th><th className="administration-stock-cell">{t("近15天入库")}</th><th>{t("状态")}</th><th className="administration-action-cell">{t("操作")}</th></tr></thead>
   <tbody>{visible.map(item=>{
    const threshold=safetyValue(item),configured=threshold>0;
    return <tr key={item.id} className="administration-item-row" tabIndex={0} onClick={()=>onHistory(item,false)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();onHistory(item,false);}}}>
     <td className="administration-item-title"><button type="button" className="administration-item-name" onClick={event=>{event.stopPropagation();onHistory(item,false);}}>{localizeItem(item).name}</button></td>
     <td data-label={t("规格")}>{localizeItem(item).specification||'—'}</td>
     <td data-label={t("分类")}>{localizeItem(item).category||t("未分类")}</td>
     <td data-label={t("单位")}>{localizeItem(item).unit}</td>
     <td className="administration-stock-cell" data-label={t("剩余量")}><UpdatedValue value={item.stockQuantity} className="administration-stock" data-empty={item.stockQuantity===0} data-unset={item.stockQuantity===null}>{(item.externalStockQuantity??0)<0?t("待核对（{0}）",{"0":item.externalStockQuantity!}):item.stockQuantity===null?t("待维护"):item.stockQuantity.toLocaleString(localeTag(locale))}</UpdatedValue></td>
     <td className="administration-stock-cell administration-safety-cell" data-label={t("安全库存")}>{configured?<><span className="administration-stock">{threshold.toLocaleString(localeTag(locale))}</span>{item.lowStock&&<span className="administration-low-stock" data-state="low">{t("低库存")}</span>}</>:<span className="administration-stock" data-unset={true}>{t("未设置")}</span>}</td>
     <td className="administration-stock-cell" data-label={t("近15天领用")}>{(item.recentClaimQuantity??0).toLocaleString(localeTag(locale))} {localizeItem(item).unit}</td>
     <td className="administration-stock-cell" data-label={t("近15天入库")}>{(item.recentInboundQuantity??0).toLocaleString(localeTag(locale))} {localizeItem(item).unit}</td>
     <td data-label={t("状态")}><span className="administration-status" data-state={item.enabled?'active':'disabled'}>{item.enabled?t("可领用"):t("已停用")}</span></td>
     <td className="administration-action-cell" onClick={event=>event.stopPropagation()} onKeyDown={event=>event.stopPropagation()}><div className="administration-row-actions">
      <Button size="small" variant="quiet" disabled={busy} aria-haspopup="dialog" onClick={()=>onHistory(item,true)}>{t("入库")}</Button>
      <Menu label={t("更多操作")} triggerContent={<MoreHorizontal size={18}/>} portal>
      <MenuItem disabled={busy} onSelect={()=>onEdit(item)}>{t("编辑")}</MenuItem>
      <MenuItem disabled={busy} onSelect={()=>onSafety(item)}>{t("安全库存")}</MenuItem>
      <MenuItem disabled={busy} tone="danger" onSelect={()=>onArchive(item)}>{t("删除")}</MenuItem>
     </Menu></div></td>
    </tr>;
   })}</tbody>
  </table></div>}

 </>;
}
