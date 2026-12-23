'use client';
import {localeTag,type SupplyLocale} from '../../features/administration/locale';
import {useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useRef,useState} from 'react';
import {Download,FileSpreadsheet,Upload} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {AdministrationRequestError} from './api';
import type {SupplyItem} from '../../features/administration/contracts';
import {ITEM_IMPORT_HEADERS,downloadItemFailures,downloadItemImportTemplate,downloadItemList,parseItemImportFile,type ItemImportFailure,type ItemImportPreview,type ItemImportRow} from './itemImport';
import './item-import.css';

/** Real Excel date cells carry a serial number; the preview shows the Shanghai wall time the server will store. */
function displayCell(row:ItemImportRow,index:number,locale:SupplyLocale){
 if(index!==5)return row.values[index];
 if(!row.input||!row.input.stockQuantity)return '';
 return new Date(row.input.occurredAt).toLocaleString(localeTag(locale),{timeZone:'Asia/Shanghai',hour12:false});
}

type Outcome={state:'saved'|'failed'|'skipped';message:string};
const outcomeLabels:Record<Outcome['state'],string>={saved:'已导入',failed:'导入失败',skipped:'未导入'};
type RowResult={ok:boolean;status:number;message:string};

/** Standalone bulk-item dialog: preview/import a workbook, export the current list or just its failed rows. */
export function ItemImportDialog({items,onClose,onComplete}:{items:SupplyItem[];onClose:()=>void;onComplete:()=>void|Promise<void>}){
 const {t,locale,message}=useAdministrationLocale();
 const {administrationPost}=useAdministrationApi();
 const submitRow=async(input:unknown):Promise<RowResult>=>{
  try{await administrationPost('import_item',input);return {ok:true,status:200,message:''};}
  catch(error){return {ok:false,status:error instanceof AdministrationRequestError?error.status:0,message:error instanceof Error?error.message:t('网络中断，可用同一编号重试。')};}
 };
 const [preview,setPreview]=useState<ItemImportPreview|null>(null),[fileName,setFileName]=useState(''),[parsing,setParsing]=useState(false),[running,setRunning]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[outcomes,setOutcomes]=useState<Record<number,Outcome>>({});
 const picker=useRef<HTMLInputElement>(null),active=useRef(false);
 const rows=preview?.rows??[],invalid=rows.filter(row=>!row.input||row.errors.length>0).length,valid=rows.length-invalid,pending=rows.filter(row=>outcomes[row.sourceRow]?.state!=='saved').length,finished=rows.length>0&&pending===0,ready=!!preview&&rows.length>0&&invalid===0&&pending>0&&!parsing&&!running;
 const failedRows:ItemImportFailure[]=rows.flatMap(row=>{
  const outcome=outcomes[row.sourceRow];
  if(row.input&&row.errors.length===0&&outcome?.state!=='failed')return [];
  const reason=[...row.errors,outcome?.state==='failed'?outcome.message:''].filter(Boolean).map(message).join('; ')||t("此行未通过校验。");
  return [{sourceRow:row.sourceRow,values:row.values,reason}];
 });
 const exportList=async()=>{
  try{await downloadItemList(items,new Date(),locale);}catch{setError(t("导出清单失败，请稍后重试。"));}
 };
 const exportFailures=async()=>{
  try{await downloadItemFailures(failedRows,new Date(),locale);}catch{setError(t("导出失败行失败，请稍后重试。"));}
 };

 const select=async(file:File|undefined)=>{
  if(!file)return;setParsing(true);setError('');setNotice('');setOutcomes({});
  try{setPreview(await parseItemImportFile(file,items));setFileName(file.name);}
  catch(e){setPreview(null);setFileName('');setError(e instanceof Error?e.message:t("文件解析失败，请使用导入模板。"));}
  finally{setParsing(false);}
 };
 const run=async()=>{
  if(!preview||!ready||active.current)return;
  active.current=true;setRunning(true);setError('');setNotice('');
  const results:Record<number,Outcome>={...outcomes};let saved=0,failed=0,stopped=false;
  try{
   for(const row of preview.rows){
    if(results[row.sourceRow]?.state==='saved'){saved++;continue;}
    if(!row.input){results[row.sourceRow]={state:'failed',message:t("此行未通过校验。")};failed++;setOutcomes({...results});continue;}
    const result=await submitRow(row.input);
    if(result.ok){results[row.sourceRow]={state:'saved',message:''};saved++;}
    else if(result.status===401||result.status===403){results[row.sourceRow]={state:'skipped',message:result.message||t("登录状态已失效，请重新登录后重试。")};stopped=true;setOutcomes({...results});break;}
    else{results[row.sourceRow]={state:'failed',message:result.message||t("导入未完成，可用同一编号重试。")};failed++;}
    setOutcomes({...results});
   }
  }finally{active.current=false;setRunning(false);}
  if(stopped)for(const row of preview.rows)if(!results[row.sourceRow])results[row.sourceRow]={state:'skipped',message:t("未尝试")};
  setOutcomes({...results});
  if(saved||failed)setNotice(t("本次已导入 {0} 条{1}{2}。", {"0":saved,"1":failed?t('，失败 {0} 条',{0:failed}):'',"2":stopped?t('，其余行未尝试'):''}));
  if(saved)try{await onComplete();}catch{setError(t("已导入 {0} 条，但物品清单刷新失败，请手动刷新页面。", {"0":saved}));}
 };

 return <Dialog open onClose={onClose} busy={running} title={t("批量导入物品")} closeLabel={t("关闭批量导入")} className="item-import-dialog"
  secondary={<Button disabled={running} onClick={onClose}>{t("关闭")}</Button>}
  primary={<Button variant="primary" disabled={!ready} loading={running} onClick={()=>void run()}>{finished?t("已全部导入"):t("确认导入 {0} 条", {"0":pending})}</Button>}>
  <div className="item-import-actions">
   <input ref={picker} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label={t("选择 .xlsx 导入文件")} hidden tabIndex={-1} disabled={running} onChange={event=>{const file=event.target.files?.[0];event.target.value='';void select(file);}}/>
   <Button icon={<Upload size={16}/>} disabled={running||parsing} onClick={()=>picker.current?.click()}>{preview?t("重新选择文件"):t("选择文件")}</Button>
   <Button icon={<Download size={16}/>} disabled={running} onClick={()=>void downloadItemImportTemplate(locale).catch(()=>setError(t('导出清单失败，请稍后重试。')))}>{t("下载模板")}</Button>
   <Button icon={<Download size={16}/>} aria-label={t("导出当前物品清单为 xlsx")} disabled={running} onClick={()=>void exportList()}>{t("导出当前清单")}</Button>
   {fileName&&<span className="item-import-filename"><FileSpreadsheet size={16} aria-hidden="true"/>{fileName}</span>}
  </div>
  {parsing&&<p role="status" className="item-import-hint">{t("正在解析并校验文件…")}</p>}
  {error&&<p role="alert" className="item-import-error">{message(error)}</p>}
  {notice&&<p role="status" className="administration-hint">{message(notice)}</p>}
  {preview&&<>
   <div className="item-import-result">
    <p className="item-import-summary" aria-live="polite">{t("共 ")}{rows.length}{t(" 行 · 可导入 ")}<strong>{valid}</strong>{t(" 行 · 需修正 ")}<strong>{invalid}</strong>{t(" 行 · 空白 ")}{preview.blankCount}{t(" 行")}</p>
    {failedRows.length>0&&<Button size="small" icon={<Download size={15}/>} disabled={running} title={t("下载未通过校验或导入失败的行（{0} 行），格式为 .xlsx", {"0":failedRows.length})} onClick={()=>void exportFailures()}>{t("下载失败行")}</Button>}
   </div>
   <div className="administration-table-wrap item-import-table-wrap">
    <table><caption className="item-import-caption">{t("待导入物品预览")}</caption>
     <thead><tr><th scope="col">{t("行")}</th>{ITEM_IMPORT_HEADERS.map(header=><th key={header} scope="col">{t(header)}</th>)}<th scope="col">{t("状态")}</th></tr></thead>
     <tbody>{rows.map(row=>{const outcome=outcomes[row.sourceRow],bad=!row.input||row.errors.length>0;return <tr key={row.sourceRow} data-state={outcome?.state??(bad?'invalid':'ready')}>
      <th scope="row">{row.sourceRow}</th>
      {row.values.map((value,index)=>{const shown=displayCell(row,index,locale);return <td key={index} data-label={t(ITEM_IMPORT_HEADERS[index])} data-empty={shown?'false':'true'}>{shown||'—'}</td>;})}
      <td className="item-import-status" data-label={t("状态")}>{outcome?<>{t(outcomeLabels[outcome.state])}{outcome.message&&<span className="item-import-hint"> · {message(outcome.message)}</span>}</>:bad?row.errors.map(message).join('; '):t("待导入")}</td>
     </tr>;})}</tbody></table>
   </div>
  </>}
 </Dialog>;
}
