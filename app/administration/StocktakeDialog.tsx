'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '../components/ui/Button';
import {Field} from '../components/ui/Field';
import {MAX_STOCKTAKE_COUNTS,type StocktakeView} from '../../features/administration/stocktakeContracts';
import {errorMessage,isAbortError,isKnownRejection} from './api';

const countText=(value:number|null)=>value===null?'':String(value);
const parseCount=(text:string)=>text.trim()===''?{valid:true,value:null}:/^\d+$/.test(text.trim())&&Number(text)<=99999999?{valid:true,value:Number(text)}:{valid:false,value:null};

/**
 * A stocktake snapshots the book quantity, records physical counts and submits the differences.
 * Only changed lines are sent, and the server writes one adjustment/inbound movement per counted
 * difference under a deterministic id, so a retried submit can never double-adjust stock.
 */
export function StocktakeDialog({onClose,onSubmitted}:{onClose:()=>void;onSubmitted:()=>Promise<void>}){
 const {t,locale,localizeRecord,formatDate,message}=useAdministrationLocale();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const displayTime=formatDate;
 const [stocktake,setStocktake]=useState<StocktakeView|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [draft,setDraft]=useState<Record<string,string>>({}),[note,setNote]=useState(''),[saving,setSaving]=useState(false),[submitting,setSubmitting]=useState(false),[confirm,setConfirm]=useState(false),[formError,setFormError]=useState('');
 const generation=useRef(0),mutation=useRef(false);
 const [cancelConfirm,setCancelConfirm]=useState(false),[pendingAction,setPendingAction]=useState<'submit'|'cancel'|null>(null);
 const cancelAttempt=useRef<{id:string;stocktakeId:string}|null>(null),submitAttempt=useRef<{id:string;stocktakeId:string}|null>(null);
 const apply=(next:StocktakeView|null)=>{setStocktake(next);setDraft(Object.fromEntries((next?.lines??[]).map(line=>[line.itemId,countText(line.countedQuantity)])));};
 const load=useCallback(async()=>{
  const token=++generation.current;setLoading(true);
  try{
   const result=await administrationGet<{stocktake:StocktakeView|null}>('/api/administration?view=stocktake');
   if(token===generation.current){apply(result.stocktake??null);setError('');}
  }catch(caught){if(token===generation.current&&!isAbortError(caught))setError(errorMessage(caught,t("盘点单加载失败，请重试。")));}
  finally{if(token===generation.current)setLoading(false);}
 },[administrationGet,t]);
 useEffect(()=>{let active=true;const lifetime=generation;void Promise.resolve().then(()=>{if(active)void load();});return()=>{active=false;lifetime.current++;};},[load]);
 const lines=stocktake?.lines??[];
 const preview=lines.map(line=>{const parsed=parseCount(draft[line.itemId]??'');const diff=stocktake?.status!=='counting'?line.difference:!parsed.valid||parsed.value===null?null:parsed.value-(line.currentQuantity??0);return {...line,diff};});
 const dirty=lines.filter(line=>{const parsed=parseCount(draft[line.itemId]??'');return parsed.valid&&parsed.value!==line.countedQuantity;});
 const invalid=lines.filter(line=>!parseCount(draft[line.itemId]??'').valid);
 const changed=preview.filter(line=>line.diff!==null&&line.diff!==0),differenceQuantity=changed.reduce((sum,line)=>sum+(line.diff??0),0);
 const recorded=preview.filter(line=>parseCount(draft[line.itemId]??'').value!==null).length;
 /** Pushes only the changed counts; large sheets are chunked under the request contract. */
 const persistCounts=async()=>{
  if(!stocktake||dirty.length===0)return;
  for(let index=0;index<dirty.length;index+=MAX_STOCKTAKE_COUNTS){
   const chunk=dirty.slice(index,index+MAX_STOCKTAKE_COUNTS).map(line=>({itemId:line.itemId,countedQuantity:parseCount(draft[line.itemId]??'').value,note:''}));
   const result=await administrationPost<{stocktake:StocktakeView|null}>('record_stocktake_counts',{id:crypto.randomUUID(),stocktakeId:stocktake.id,counts:chunk});
   if(index+MAX_STOCKTAKE_COUNTS>=dirty.length)apply(result.stocktake??stocktake);
  }
 };
 const createSheet=async()=>{
  if(mutation.current)return;
  mutation.current=true;setSaving(true);setError('');
  try{
   const result=await administrationPost<{stocktake:StocktakeView|null}>('create_stocktake',{id:crypto.randomUUID(),note});
   apply(result.stocktake??null);setConfirm(false);setCancelConfirm(false);setNote('');
  }catch(caught){setError(errorMessage(caught,t("盘点单创建失败，请重试。")));}
  finally{mutation.current=false;setSaving(false);}
 };
 const saveCounts=async()=>{
  if(mutation.current||!stocktake||stocktake.status!=='counting'||pendingAction)return;
  if(invalid.length){setFormError(t("实盘数须为 0 至 99999999 的整数，留空表示未盘点。"));return;}
  mutation.current=true;setSaving(true);setFormError('');setError('');
  try{await persistCounts();}
  catch(caught){setError(errorMessage(caught,t("实盘数保存失败，请重试。")));}
  finally{mutation.current=false;setSaving(false);}
 };
 const submit=async()=>{
  if(mutation.current||!stocktake)return;
  if(invalid.length){setFormError(t("实盘数须为 0 至 99999999 的整数，留空表示未盘点。"));setConfirm(false);return;}
  mutation.current=true;setSubmitting(true);setFormError('');setError('');
  try{
   if(!submitAttempt.current){await persistCounts();submitAttempt.current={id:crypto.randomUUID(),stocktakeId:stocktake.id};setPendingAction('submit');}
   await administrationPost('submit_stocktake',submitAttempt.current);
   submitAttempt.current=null;setPendingAction(null);
   setConfirm(false);
   await load();

   try{await onSubmitted();}catch{setError(t("盘点已提交，清单刷新失败，请重新加载清单。"));}
  }catch(caught){if(isKnownRejection(caught)){submitAttempt.current=null;setPendingAction(null);}setConfirm(false);setError(errorMessage(caught,t("盘点提交失败，请重试。")));}
  finally{mutation.current=false;setSubmitting(false);}
 };
 const cancel=async()=>{
  if(mutation.current||!stocktake)return;
  mutation.current=true;setSubmitting(true);setError('');
  cancelAttempt.current??={id:crypto.randomUUID(),stocktakeId:stocktake.id};setPendingAction('cancel');
  try{const result=await administrationPost<{stocktake:StocktakeView}>('cancel_stocktake',cancelAttempt.current);apply(result.stocktake);setCancelConfirm(false);cancelAttempt.current=null;setPendingAction(null);}
  catch(caught){if(isKnownRejection(caught)){cancelAttempt.current=null;setPendingAction(null);setCancelConfirm(false);}setError(errorMessage(caught,t("放弃盘点未完成，请重试。")));}
  finally{mutation.current=false;setSubmitting(false);}
 };
 const busy=saving||submitting,locked=busy||pendingAction!==null;
 const counting=stocktake?.status==='counting';
 return <Dialog open onClose={onClose} busy={busy} title={t("库存盘点")} closeLabel={t("关闭盘点")} className="administration-stocktake-dialog"
  danger={counting&&<Button variant="danger" disabled={locked} onClick={()=>{setConfirm(false);setCancelConfirm(true);}}>{t("放弃本次盘点")}</Button>}
  secondary={<Button disabled={busy} onClick={onClose}>{stocktake||loading?t("关闭"):t("取消")}</Button>}
  primary={counting?<Button variant="primary" loading={saving} disabled={locked||dirty.length===0||invalid.length>0} onClick={()=>void saveCounts()}>{t("保存实盘数")}</Button>
   :(!loading||stocktake)&&<Button variant="primary" loading={saving} disabled={busy} onClick={()=>void createSheet()}>{stocktake?t("新建盘点"):t("开始盘点")}</Button>}>
  {stocktake&&<p className="administration-hint">{{counting:t("进行中"),submitted:t("已提交"),canceled:t("已放弃")}[stocktake.status]} · {stocktake.actorName} · {displayTime(stocktake.createdAt)}{stocktake.submittedAt?t(" · 提交于 {0}", {"0":displayTime(stocktake.submittedAt)}):''}</p>}
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={locked} onClick={()=>void load()}>{t("重新加载盘点")}</Button></div>}
  {loading&&!stocktake?<p className="administration-hint" role="status">{t("正在加载盘点…")}</p>:!stocktake?<>
   <Field label={t("盘点说明（选填）")}><input value={note} maxLength={300} disabled={busy} onChange={event=>setNote(event.target.value)}/></Field>
  </>:<>
   <div className="administration-stocktake-summary"><span>{t("已录 ")}{recorded} / {lines.length}{t(" 项")}</span><span>{t("差异 ")}{stocktake.status!=='counting'?stocktake.differences:changed.length}{t(" 项")}</span><span data-state={differenceQuantity===0?'even':'difference'}>{t("合计差异 ")}{differenceQuantity>0?'+':''}{(stocktake.status!=='counting'?stocktake.differenceQuantity:differenceQuantity).toLocaleString(localeTag(locale))}</span></div>
   <div className="administration-table-wrap administration-stocktake-table"><table>
    <thead><tr><th>{t("物品")}</th><th>{t("规格")}</th><th className="administration-stock-cell">{t("账面数")}</th><th className="administration-stock-cell">{t("实盘数")}</th><th className="administration-stock-cell">{t("差异")}</th></tr></thead>
    <tbody>{preview.map(line=><tr key={line.itemId} data-changed={line.diff!==null&&line.diff!==0}>
     <td><strong>{localizeRecord(line).itemName}</strong>{line.currentVersion!==line.bookVersion&&<span className="administration-low-stock">{t("账面已变化")}</span>}</td>
     <td data-label={t("规格")}>{localizeRecord(line).specification||'—'}</td>
     <td className="administration-stock-cell" data-label={t("账面数")}>{line.currentQuantity===null?t("待维护"):`${line.currentQuantity.toLocaleString(localeTag(locale))} ${localizeRecord(line).unit}`}</td>
     <td className="administration-stock-cell" data-label={t("实盘数")}>{stocktake.status!=='counting'?<span>{line.countedQuantity===null?t("未盘点"):`${line.countedQuantity.toLocaleString(localeTag(locale))} ${localizeRecord(line).unit}`}</span>:<input aria-label={t("{0} 实盘数", {"0":localizeRecord(line).itemName})} type="number" min={0} max={99999999} step={1} disabled={locked} value={draft[line.itemId]??''} onChange={event=>setDraft(current=>({...current,[line.itemId]:event.target.value}))}/>}</td>
     <td className="administration-stock-cell" data-label={t("差异")} data-state={line.diff===null||line.diff===0?'even':'difference'}>{line.diff===null||line.diff===0?'—':`${line.diff>0?'+':''}${line.diff.toLocaleString(localeTag(locale))}`}</td>
    </tr>)}</tbody>
   </table></div>
   {counting?<div className="administration-stocktake-submit">
    <Button loading={submitting} disabled={busy||recorded===0||confirm||pendingAction==='cancel'} onClick={()=>{if(pendingAction==='submit')void submit();else{setFormError('');setConfirm(true);}}}>{pendingAction==='submit'?t("原样重试提交"):t("提交差异")}</Button>
   </div>:<p className="administration-hint">{stocktake.status==='canceled'?t("本次盘点已放弃。"):t("该盘点单已提交。")}</p>}
   {cancelConfirm&&<div className="administration-stocktake-confirm" role="alert"><p>{t("确认放弃本次盘点？")}</p><div><Button size="small" disabled={locked} onClick={()=>setCancelConfirm(false)}>{t("继续盘点")}</Button><Button size="small" variant="danger" loading={submitting} onClick={()=>void cancel()}>{t("确认放弃")}</Button></div></div>}
   {confirm&&<div className="administration-stocktake-confirm" role="alert">
    <p>{t("将按当前账面数量写入 ")}{changed.length}{t(" 条差异流水，差异合计 ")}{differenceQuantity>0?'+':''}{differenceQuantity.toLocaleString(localeTag(locale))}{t("。提交后不能再修改实盘数。")}</p>
    <div><Button size="small" disabled={submitting} onClick={()=>setConfirm(false)}>{t("取消")}</Button><Button size="small" variant="danger" loading={submitting} onClick={()=>void submit()}>{t("确认提交")}</Button></div>
   </div>}

   {formError&&<p className="administration-error" role="alert">{message(formError)}</p>}
  </>}
 </Dialog>;
}
