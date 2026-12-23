'use client';
import { DateInput } from "../components/ui/DateInput";
import {localeTag} from '../../features/administration/locale';
import {useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {Plus} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {AdministrationPagination} from './AdministrationPagination';
import {Field} from '../components/ui/Field';

import {deliveryLabels,type SupplyItem} from '../../features/administration/contracts';
import {arrivalTime,parseStockIn,type StockHistory} from '../../features/administration/stockContracts';
export const shanghaiInputNow=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,16);
export function inputArrival(value:string){if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))throw new TypeError('请填写有效的入库时间。');return arrivalTime(new Date(value+':00+08:00').toISOString());}
export function StockHistoryDialog({item,initialStockIn=false,onClose,onSaved}:{item:SupplyItem;initialStockIn?:boolean;onClose:()=>void;onSaved:(quantity:number,updated:SupplyItem)=>Promise<void>}){
 const {t,locale,localizeItem,formatDate,message}=useAdministrationLocale();
 const formId=useId();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const displayTime=formatDate;
 const quantityInput=useRef<HTMLInputElement>(null);
 const [history,setHistory]=useState<StockHistory|null>(null),[page,setPage]=useState(1),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[form,setForm]=useState(initialStockIn),[quantity,setQuantity]=useState('1'),[time,setTime]=useState(shanghaiInputNow),[note,setNote]=useState(''),[locked,setLocked]=useState(false);
 const mutation=useRef(false),id=useRef(crypto.randomUUID()),generation=useRef(0),submitted=useRef<ReturnType<typeof parseStockIn>|null>(null);
 const load=useCallback(async(nextPage=1)=>{
  const current=++generation.current;setLoading(true);
  try{const next=await administrationGet<StockHistory>('/api/administration?itemId='+encodeURIComponent(item.id)+'&page='+nextPage);if(!Array.isArray(next.entries)||!next.item)throw new Error(t("明细加载失败，请重试。"));if(current===generation.current){setHistory(next);setPage(nextPage);setError('');}}
  catch(e){if(current===generation.current)setError(e instanceof Error?e.message:t("明细加载失败，请重试。"));}
  finally{if(current===generation.current)setLoading(false);}
 },[item.id,administrationGet,t]);
 useEffect(()=>{let active=true;const lifetime=generation;queueMicrotask(()=>{if(active)void load();});return()=>{active=false;lifetime.current++;};},[load]);
 useEffect(()=>{if(!history?.entries.some(r=>r.syncStatus==='pending'||r.syncStatus==='sending'))return;const timer=setInterval(()=>{void load(page);},6000);return()=>clearInterval(timer);},[history,page,load]);
 const current=history?.item??item;
 const openForm=()=>{if(submitted.current){setForm(true);return;}id.current=crypto.randomUUID();setQuantity('1');setTime(shanghaiInputNow());setNote('');setForm(true);setError('');};
 const submit=async(event:FormEvent)=>{
  event.preventDefault();if(mutation.current||!history)return;setError('');
  let input:ReturnType<typeof parseStockIn>;
  try{input=submitted.current??parseStockIn({id:id.current,itemId:current.id,itemVersion:current.version,stockVersion:current.stockVersion,quantity:/^[1-9]\d*$/.test(quantity)?Number(quantity):NaN,occurredAt:inputArrival(time),note});}catch(e){setError(e instanceof Error?e.message:t("请检查入库数量与时间。"));return;}
  mutation.current=true;setBusy(true);setLocked(true);submitted.current=input;
  try{
   const {item:updated}=await administrationPost<{item:SupplyItem}>('stock_in',input);
   submitted.current=null;setLocked(false);setForm(false);
   if(!initialStockIn)await load(1);
   try{await onSaved(input.quantity,updated);}catch{setError(t("入库已保存，清单刷新失败，请重新加载明细。"));}
  }catch(e){setError(e instanceof Error?e.message:t("入库未完成，请重试。"));}finally{mutation.current=false;setBusy(false);}
 };
 return <Dialog open initialFocusRef={initialStockIn?quantityInput:undefined} onClose={onClose} busy={busy} title={t(initialStockIn?"登记入库":"出入库明细")} closeLabel={t("关闭明细")} className={initialStockIn?"administration-stock-in-dialog":"administration-history-dialog"}
  secondary={<Button disabled={busy} onClick={()=>form&&!initialStockIn?setForm(false):onClose()}>{t(form?initialStockIn?"取消":"收起":"关闭")}</Button>}
  primary={form&&<Button type="submit" form={formId} loading={busy} disabled={loading||!history} variant="primary">{t("确认入库")}</Button>}>
  <div className="administration-history-heading"><div><strong>{localizeItem(current).name}</strong><p className="administration-hint">{localizeItem(current).specification||t("无规格")}{t(" · 剩余 ")}{(current.externalStockQuantity??0)<0?t("待核对（{0}）",{"0":current.externalStockQuantity!}):current.stockQuantity===null?t("待维护"):current.stockQuantity.toLocaleString(localeTag(locale))+' '+localizeItem(current).unit}</p></div>{!initialStockIn&&!form&&<Button size="small" icon={<Plus size={16}/>} onClick={openForm}>{t("登记入库")}</Button>}</div>
  {error&&<div role="alert" className="administration-error">{message(error)}<Button size="small" disabled={busy} onClick={()=>void load(page)}>{t("重新加载明细")}</Button></div>}
  {form&&<form id={formId} onSubmit={e=>void submit(e)} className="administration-stock-form">{!initialStockIn&&<h3>{t("登记入库")}</h3>}<div className="administration-form-row"><Field label={t("入库数量（{0}）", {"0":localizeItem(current).unit})} required><input ref={quantityInput} type="number" min={1} max={99999999} step={1} disabled={busy||locked} value={quantity} onChange={e=>setQuantity(e.target.value)}/></Field><Field label={t("入库时间")} required><DateInput type="datetime-local" min="2000-01-01T08:00" max={shanghaiInputNow()} disabled={busy||locked} value={time} onValueChange={setTime}/></Field></div><Field label={t("备注（选填）")}><textarea maxLength={300} rows={2} disabled={busy||locked} value={note} onChange={e=>setNote(e.target.value)}/></Field></form>}
  {loading&&<p role="status" className="administration-hint">{t("正在加载明细…")}</p>}
  {!initialStockIn&&!loading&&history?.entries.length===0&&<p className="administration-empty">{t("暂无出入库记录")}</p>}
  {!initialStockIn&&!!history?.entries.length&&<div className="administration-table-wrap">
   <table role="table">
    <thead><tr><th>{t("类型")}</th><th>{t("数量")}</th><th>{t("时间")}</th><th>{t("操作人")}</th><th>{t("领用人")}</th><th>{t("备注")}</th><th>{t("入库同步")}</th></tr></thead>
    <tbody role="rowgroup">{history.entries.map(row=><tr role="row" key={row.kind+row.id}>
     <td>{{inbound:t("入库"),outbound:t("领用出库"),adjustment:t("库存调整"),archive:t("已删除")}[row.kind]}</td>
     <td data-label={t("数量")}>{row.kind==='archive'?t("不变"):(row.kind==='inbound'?'+':row.kind==='outbound'?'-':'')+row.quantity+' '+localizeItem({...current,unit:row.unit}).unit}</td>
     <td data-label={t("时间")}>{displayTime(row.occurredAt)}</td>
     <td data-label={t("操作人")}>{row.operatorName}<span className="administration-hint">（{row.operatorUsername}）</span></td>
     <td data-label={t("领用人")}>{row.claimantName||'—'}</td>
     <td data-label={t("备注")}>{row.note||'—'}</td>
     <td data-label={t("入库同步")}>{row.syncStatus==='none'?'—':t(deliveryLabels[row.syncStatus])}</td>
    </tr>)}</tbody>
   </table>
  </div>}
  {!initialStockIn&&history&&history.total>history.pageSize&&<div className="administration-pagination"><AdministrationPagination total={history.total} page={page} pageCount={Math.ceil(history.total/history.pageSize)} disabled={loading||busy} onPageChange={load}/></div>}

 </Dialog>;
}

