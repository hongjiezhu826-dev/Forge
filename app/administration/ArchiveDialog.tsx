'use client';
import {useAdministrationLocale,AdministrationDialog as Dialog} from './AdministrationLocale';
import {Button} from '../components/ui/Button';
import type {SupplyItem} from '../../features/administration/contracts';

/** Confirms archiving an item (never a physical delete). */
export function ArchiveDialog({item,busy,error,recoveryNotice,onClose,onConfirm,onReload}:{item:SupplyItem;busy:boolean;error:string;recoveryNotice:string;onClose:()=>void;onConfirm:()=>void;onReload:()=>void}){
 const {t,localizeItem,message}=useAdministrationLocale();
 
 return <Dialog open onClose={onClose} busy={busy} title={t("删除物品")}
  secondary={<Button disabled={busy} onClick={onClose}>{t("取消")}</Button>}
  primary={<Button loading={busy} variant="danger" onClick={onConfirm}>{t("确认删除")}</Button>}>
  <p>{t("确认删除“")}{localizeItem(item).name}{t("”？删除后无法继续领用。")}</p>
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={busy} onClick={onReload}>{t("重新加载清单")}</Button></div>}
  {recoveryNotice&&<p className="administration-hint" role="status">{message(recoveryNotice)}</p>}
 </Dialog>;
}
