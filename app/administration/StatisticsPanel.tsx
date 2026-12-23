'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationSwitchLock,useAdministrationLocale,useAdministrationApi} from './AdministrationLocale';
import {useCallback,useEffect,useRef,useState} from 'react';
import {BarChart3,RefreshCw,RotateCcw} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {monthWindow} from '../../features/administration/limitContracts';
import {type SupplyStatistics,type SupplyStatisticsReset} from '../../features/administration/insightContracts';
import {errorMessage,isAbortError,isAuthorizationError,isKnownRejection} from './api';


/**
 * Month/department/item aggregation comes from the server. Unit prices are optional read-time
 * inputs and are never stored, so items without a price keep showing quantities only.
 */
export function StatisticsPanel({onAuthorizationLost,pendingOperation=null,onPendingOperationChange}:{onAuthorizationLost:()=>void;pendingOperation?:{id:string}|null;onPendingOperationChange?:(operation:{id:string}|null)=>void}){
 const {t,locale,localizeRecord,formatNumber,message}=useAdministrationLocale();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const monthLabel=(value:string)=>t("{0} 年 {1} 月",{0:value.slice(0,4),1:Number(value.slice(5,7))});
 const money=(value:number)=>formatNumber(value,{minimumFractionDigits:2,maximumFractionDigits:2});
 const [month,setMonth]=useState(monthWindow().month),[data,setData]=useState<SupplyStatistics|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [confirmReset,setConfirmReset]=useState(!!pendingOperation),[resetting,setResetting]=useState(false),[resetPending,setResetPending]=useState(!!pendingOperation),[resetError,setResetError]=useState('');
 const resetAttempt=useRef<{id:string}|null>(pendingOperation),mutation=useRef(false);
 useAdministrationSwitchLock(resetPending||resetting);
 const [prices,setPrices]=useState<Record<string,string>>({});
 const generation=useRef(0),pricesRef=useRef(prices);
 useEffect(()=>{pricesRef.current=prices;},[prices]);
 const load=useCallback(async(nextMonth:string,nextPrices:Record<string,string>)=>{
  const token=++generation.current;setLoading(true);
  try{
   const parsed:Record<string,number>={};
   for(const [itemId,value] of Object.entries(nextPrices))if(/^\d+(?:\.\d{1,2})?$/.test(value.trim()))parsed[itemId]=Number(value);
   const query=new URLSearchParams({view:'statistics',month:nextMonth});
   if(Object.keys(parsed).length)query.set('prices',JSON.stringify(parsed));
   const result=await administrationGet<SupplyStatistics>(`/api/administration?${query.toString()}`);
   if(token===generation.current){setData(result);setError('');}
  }catch(caught){
   if(token!==generation.current||isAbortError(caught))return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   setError(errorMessage(caught,t("统计加载失败，请重试。")));
  }finally{if(token===generation.current)setLoading(false);}
 },[onAuthorizationLost,administrationGet,t]);
 useEffect(()=>{let active=true;const lifetime=generation;void Promise.resolve().then(()=>{if(active)void load(month,pricesRef.current);});return()=>{active=false;lifetime.current++;};},[month,load]);
 const resetStatistics=async()=>{
  if(mutation.current)return;
  const input=resetAttempt.current??{id:crypto.randomUUID()};resetAttempt.current=input;onPendingOperationChange?.(input);
  mutation.current=true;setResetting(true);setResetPending(true);setResetError('');setLoading(false);
  const token=++generation.current;
  try{
   const receipt=await administrationPost<SupplyStatisticsReset>('reset_statistics',input);
   if(receipt.id!==input.id)throw new Error(t("未能确认归零结果，请重试。"));
   if(token!==generation.current)return;
   resetAttempt.current=null;onPendingOperationChange?.(null);setResetPending(false);setConfirmReset(false);setData(null);
   await load(month,pricesRef.current);
  }catch(caught){
   if(token!==generation.current)return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   if(isKnownRejection(caught)){resetAttempt.current=null;onPendingOperationChange?.(null);setResetPending(false);}
   setResetError(errorMessage(caught,t("统计归零未完成，请重试。")));
  }finally{mutation.current=false;setResetting(false);}
 };
 const months=data?.months??[],current=data?.month??month;
 const totals=data?.totals??{quantity:0,records:0,people:0,cost:null,pricedItems:0};
 return <div className="administration-statistics">
  <div className="administration-toolbar">

   <div className="administration-spacer"/>
   <ChoiceSelect compact disabled={resetPending} aria-label={t("统计月份")} value={month} onValueChange={setMonth} options={[...(months.length===0?[{value:month,label:monthLabel(month)}]:[]),...months.map(row=>({value:row.month,label:`${monthLabel(row.month)} · ${row.quantity.toLocaleString(localeTag(locale))}`})),...(months.length>0&&!months.some(row=>row.month===month)?[{value:month,label:monthLabel(month)}]:[])]} />




   <Button size="small" icon={<RefreshCw size={15}/>} loading={loading} disabled={resetPending} onClick={()=>void load(month,pricesRef.current)}>{t("刷新统计")}</Button>
   <Button size="small" icon={<RotateCcw size={15}/>} disabled={loading||confirmReset} onClick={()=>{setResetError('');setConfirmReset(true);}}>{t("统计归零")}</Button>
  </div>
  {confirmReset&&<section className="administration-statistics-confirm" aria-label={t("统计归零确认")}>
   <p>{t("确认后，所有月份的统计将从此刻重新累计。")}</p>
   {resetError&&<p className="administration-error" role="alert">{message(resetError)}</p>}

   <div><Button size="small" disabled={resetPending} onClick={()=>setConfirmReset(false)}>{t("取消")}</Button><Button size="small" variant="danger" loading={resetting} onClick={()=>void resetStatistics()}>{resetPending?t("重试归零"):t("确认归零")}</Button></div>
  </section>}
  {data?.reset&&<p className="administration-hint">{t("统计起点：")}{new Date(data.reset.createdAt).toLocaleString(localeTag(locale),{timeZone:'Asia/Shanghai',hour12:false})} · {data.reset.actorName}</p>}
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={loading||resetPending} onClick={()=>void load(month,pricesRef.current)}>{t("重新加载统计")}</Button></div>}
  {!data&&loading?<p className="administration-hint" role="status">{t("正在加载统计…")}</p>:data&&<>
   <div className="administration-stat-cards">
    <article><span>{t("领用总量")}</span><strong>{totals.quantity.toLocaleString(localeTag(locale))}</strong><p>{current} · {totals.records}{t(" 条记录 · ")}{totals.people}{t(" 人")}</p></article>
    <article><span>{t("Top 物品")}</span><strong>{data.items[0]?localizeRecord(data.items[0]).itemName:'—'}</strong><p>{data.items[0]?`${data.items[0].quantity.toLocaleString(localeTag(locale))} ${localizeRecord(data.items[0]).unit}`:t("本月暂无领用")}</p></article>
    <article data-empty={!data.hasPrices}><span>{t("成本估算")}</span><strong>{totals.cost===null?t("未填写单价"):`¥ ${money(totals.cost)}`}</strong><p>{totals.cost===null?t("仅按数量统计 · 已填 {0} 种物品", {"0":totals.pricedItems}):t("按 {0} 种物品单价估算", {"0":totals.pricedItems})}</p></article>
   </div>
   <div className="administration-stat-grid">
    <section className="administration-table-wrap"><table>
     <thead><tr><th>{t("物品")}</th><th className="administration-stock-cell">{t("数量")}</th><th className="administration-stock-cell">{t("记录")}</th><th className="administration-stock-cell">{t("单价（选填）")}</th><th className="administration-stock-cell">{t("成本估算")}</th></tr></thead>
     <tbody>{data.items.map(item=><tr key={item.itemId}>
      <td><strong>{localizeRecord(item).itemName}</strong><span className="administration-hint">{localizeRecord(item).unit}</span></td>
      <td className="administration-stock-cell" data-label={t("数量")}>{item.quantity.toLocaleString(localeTag(locale))} {localizeRecord(item).unit}</td>
      <td className="administration-stock-cell" data-label={t("记录")}>{item.records}</td>
      <td className="administration-stock-cell" data-label={t("单价（选填）")}><input aria-label={t("{0} 单价", {"0":localizeRecord(item).itemName})} disabled={resetPending} type="number" min={0} step="0.01" value={prices[item.itemId]??''} onChange={event=>{const next={...pricesRef.current,[item.itemId]:event.target.value};setPrices(next);pricesRef.current=next;}} onBlur={()=>{if(!mutation.current)void load(month,pricesRef.current);}}/></td>
      <td className="administration-stock-cell" data-label={t("成本估算")}>{item.cost===null?'—':`¥ ${money(item.cost)}`}</td>
     </tr>)}</tbody>
    </table></section>
    <section className="administration-table-wrap"><table>
     <thead><tr><th>{t("部门")}</th><th className="administration-stock-cell">{t("数量")}</th><th className="administration-stock-cell">{t("记录")}</th><th className="administration-stock-cell">{t("人数")}</th></tr></thead>
     <tbody>{data.departments.length===0?<tr><td colSpan={4}>{t("本月暂无部门用量。")}</td></tr>:data.departments.map(row=><tr key={row.departmentId||row.name}>
      <td><strong>{row.name}</strong></td>
      <td className="administration-stock-cell" data-label={t("数量")}>{row.quantity.toLocaleString(localeTag(locale))}</td>
      <td className="administration-stock-cell" data-label={t("记录")}>{row.records}</td>
      <td className="administration-stock-cell" data-label={t("人数")}>{row.people}</td>
     </tr>)}</tbody>
    </table></section>
   </div>

   {months.length>1&&<div className="administration-stat-months" aria-label={t("近月领用趋势")}>{months.slice().reverse().map(row=><span key={row.month} data-active={row.month===current}>{monthLabel(row.month)}<strong>{row.quantity.toLocaleString(localeTag(locale))}</strong></span>)}</div>}
   {!loading&&data.items.length===0&&<div className="administration-empty"><BarChart3 size={32}/><h2>{t("本月暂无领用")}</h2></div>}
  </>}
 </div>;
}
