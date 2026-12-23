'use client';
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import {useAdministrationSwitchLock,useAdministrationLocale,useAdministrationApi,AdministrationLocaleProvider,AdministrationLanguageControl,AdministrationWarehouseState,AdministrationPageShell} from './AdministrationLocale';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Box,ClipboardCheck,ClipboardList,Search,Settings2,Gauge,History,BarChart3,Upload,Plus,ShoppingCart} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {Tabs,TabLink} from '../components/ui/Tabs';
import {StockHistoryDialog} from './StockHistoryDialog';
import {ItStockInDialog} from './ItStockInDialog';
import {ItemImportDialog} from './ItemImportDialog';
import {CatalogPanel} from './CatalogPanel';
import {ManagementPanel} from './ManagementPanel';
import {RecordsPanel,type RecordListLocation} from './RecordsPanel';
import {PurchasesPanel} from './PurchasesPanel';
import {ClaimCartDialog} from './ClaimCartDialog';
import {ItemEditorDialog,type ItemEditorPayload} from './ItemEditorDialog';
import {SafetyStockDialog,type SafetyStockPayload} from './SafetyStockDialog';
import {ArchiveDialog} from './ArchiveDialog';
import {MonthlyLimitsDialog} from './MonthlyLimitsDialog';
import {StocktakeDialog} from './StocktakeDialog';
import {StatisticsPanel} from './StatisticsPanel';
import {AuditPanel} from './AuditPanel';
import {MAX_CART_LINES} from './claimCart';
import {useClaimCart} from './useClaimCart';
import {useClaimSubmission} from './useClaimSubmission';
import {errorMessage,isAbortError,isAuthorizationError} from './api';
import type {SupplyItem,SupplySnapshot} from '../../features/administration/contracts';
import type {SupplyBatchClaim} from '../../features/administration/batchContracts';

type TabValue='catalog'|'records'|'purchases'|'manage'|'statistics'|'audit';
type ItemFilters = {query: string; category: string};
const emptyFilters: ItemFilters = {query: '', category: ''};

function AdministrationWorkspaceContent({initialData,initialTab}:{initialData:SupplySnapshot;initialTab?:string}){
 const {t,locale,localizeItem,message,data:currentData,setData,warehouseId,loadingWarehouse,loadError}=useAdministrationLocale();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const data=currentData??initialData;
 const [selectedTab,setTab]=useState<TabValue>(((initialData.canProcess??initialData.canManage)&&(initialTab==='records'||initialTab==='purchases')||initialData.canManage&&(initialTab==='manage'||initialTab==='statistics'||initialTab==='audit'))?initialTab:'catalog');
 const [filters,setFilters]=useState<Partial<Record<'catalog'|'manage', ItemFilters>>>({});
 const [recordLocation,setRecordLocation]=useState<RecordListLocation>();
 const [filterWarehouse,setFilterWarehouse]=useState(warehouseId);
 if (filterWarehouse !== warehouseId) {
  setFilterWarehouse(warehouseId);
  setFilters({});
  setRecordLocation(undefined);
 }
 const [error,setError]=useState(''),[recoveryNotice,setRecoveryNotice]=useState('');
 const [pendingStatisticsReset,setPendingStatisticsReset]=useState<{id:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const [editorOpen,setEditorOpen]=useState(false),[importOpen,setImportOpen]=useState(false),[limitsOpen,setLimitsOpen]=useState(false),[stocktakeOpen,setStocktakeOpen]=useState(false);
 const [editingItem,setEditingItem]=useState<SupplyItem|null>(null);
 const [itStockOpen,setItStockOpen]=useState(false);
 const [history,setHistory]=useState<{item:SupplyItem;stockIn:boolean}|null>(null);
 const [archive,setArchive]=useState<{item:SupplyItem;id:string}|null>(null),[safety,setSafety]=useState<SupplyItem|null>(null);
 const [cartHint,setCartHint]=useState('');
 const workspace=useRef<HTMLDivElement>(null);
 const canProcess=data.canProcess??data.canManage;
 const tab:TabValue=data.canManage||canProcess&&(selectedTab==='records'||selectedTab==='purchases')?selectedTab:'catalog';
 function switchTab(value:TabValue){
  setTab(value);
  setCartHint('');
  const url=new URL(window.location.href);
  if(url.pathname!=='/administration')return;
  if(value==='catalog')url.searchParams.delete('tab');else url.searchParams.set('tab',value);
  window.history.replaceState(window.history.state,'',url);
 }
 const filterTab = tab === 'manage' ? 'manage' : 'catalog';
 const {query,category}=filters[filterTab] ?? emptyFilters;
 const firstSearchMounted=useRef(false);
 const captureInitialSearch=useCallback((input:HTMLInputElement|null)=>{
  if (!input || firstSearchMounted.current) return;
  firstSearchMounted.current=true;
  // The server-rendered input can receive text before React installs its change handler.
  const typed=input.value;
  if (typed) setFilters(current=>({...current,[filterTab]:{...emptyFilters,...current[filterTab],query:typed}}));
 },[filterTab]);
 function updateFilter(change: Partial<ItemFilters>) {
  setFilters(current => ({...current, [filterTab]: {...emptyFilters, ...current[filterTab], ...change}}));
 }
 const generation=useRef(0),abort=useRef<AbortController|null>(null),mutation=useRef(false);
 const cart=useClaimCart(data.items,warehouseId??'unselected');
 const refresh=useCallback(async(page=1)=>{
  const token=++generation.current;
  abort.current?.abort();
  const controller=new AbortController();
  abort.current=controller;
  try{
   const next=await administrationGet<SupplySnapshot>(`/api/administration?page=${page}`,{signal:controller.signal});
   if(token===generation.current)setData(next);
  }finally{if(token===generation.current)abort.current=null;}
 },[administrationGet,setData]);
 const submission=useClaimSubmission({items:data.items,onCommitted:itemIds=>cart.clear(itemIds),onReload:async()=>{await refresh(1);}});
 useAdministrationSwitchLock(busy||!!pendingStatisticsReset||editorOpen||importOpen||limitsOpen||stocktakeOpen||!!history||!!safety||!!archive||cart.open||submission.attempt?.phase==='submitting'||submission.attempt?.phase==='uncertain');
 useEffect(()=>{let active=true;generation.current++;abort.current?.abort();void Promise.resolve().then(()=>{if(active){setError('');setRecoveryNotice('');}});return()=>{active=false;};},[warehouseId]);
 useEffect(()=>()=>{
  generation.current++;abort.current?.abort();
 },[]);
 useEffect(()=>{
  const root=workspace.current;
  if(!root)return;
  let navigation:Element|null=null;
  const update=()=>root.style.setProperty('--administration-sticky-top',`${navigation?.getBoundingClientRect().height??0}px`);
  const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update);
  const observe=()=>{
   const next=document.querySelector('.global-app-mobile-bar');
   if(next!==navigation){resize?.disconnect();navigation=next;if(next)resize?.observe(next);}
   update();
  };
  const changes=new MutationObserver(observe);
  changes.observe(document.querySelector('.tone-app-workspace')??document.body,{childList:true});
  observe();
  return()=>{resize?.disconnect();changes.disconnect();root.style.removeProperty('--administration-sticky-top');};
 },[]);
 const reloadCatalog=async():Promise<boolean>=>{
  if(mutation.current)return false;
  mutation.current=true;setBusy(true);setRecoveryNotice('');
  try{
   await refresh(data.page);setError('');
   setRecoveryNotice(t("已加载最新清单。若物品已更新，请取消本次操作后重新选择。"));
   return true;
  }catch(caught){
   if(!isAbortError(caught))setError(errorMessage(caught,t("清单加载失败，请重试。")));
   return false;
  }finally{mutation.current=false;setBusy(false);}
 };
 const runItemMutation=async(action:string,input:unknown,onSuccess?:()=>void)=>{
  if(mutation.current)return;
  mutation.current=true;setBusy(true);setError('');setRecoveryNotice('');
  try{
   await administrationPost(action,input);
   onSuccess?.();
   try{await refresh(data.page);}
   catch(caught){if(!isAbortError(caught))setError(t("操作已保存，列表加载失败。请点击“重新加载清单”查看。"));}
  }catch(caught){
   if(!isAbortError(caught))setError(errorMessage(caught));
   if(isAuthorizationError(caught))void refresh(data.page).catch(()=>{});
  }finally{mutation.current=false;setBusy(false);}
 };
 const addToCart=(item:SupplyItem)=>{
  const status=cart.add(item);
  if(status==='limit')setCartHint(t("一次最多选择 {0} 种物品，请先提交或移除已有物品。", {"0":MAX_CART_LINES}));
  else if(status==='unavailable')setCartHint(t("该物品当前剩余量不足，暂不可领用。"));
  else setCartHint('');
 };
 const removeFromCart=(itemId:string)=>{cart.remove(itemId);setCartHint('');};
 const submitBatch=(payload:SupplyBatchClaim)=>{void submission.submit(payload);};
 const closeCart=()=>{cart.setOpen(false);submission.dismiss();};
 const submitItem=(payload:ItemEditorPayload)=>{void runItemMutation('save_item',payload,()=>{setEditorOpen(false);setEditingItem(null);});};
 const submitSafety=(payload:SafetyStockPayload)=>{void runItemMutation('set_safety_stock',payload,()=>setSafety(null));};
 const submitArchive=()=>{
  if(!archive)return;
  void runItemMutation('archive_item',{id:archive.id,itemId:archive.item.id,itemVersion:archive.item.version,stockVersion:archive.item.stockVersion},()=>setArchive(null));
 };
 const onAuthorizationLost=useCallback(()=>{
  setTab('catalog');
  setRecordLocation(undefined);
  setItStockOpen(false);
  setData(current=>({...current,canManage:false,canProcess:false,canConfigure:false,canReceiveItStock:false}));
  setError(t("管理权限已变更，已停止显示管理数据。请重新加载后确认最新权限。"));
  void refresh(1).catch(()=>{});
 },[refresh,setData,t]);
 const visibleItems=data.items.filter(item=>(tab==='manage'||item.enabled)&&(!category||item.category===category)&&(!query||item.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())||localizeItem(item).name.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
 const categories=[...new Set(data.items.filter(item=>tab==='manage'||item.enabled).map(item=>item.category).filter(Boolean))];
 const filtered=Boolean(query||category);

 return <div className="administration-workspace" ref={workspace} lang={locale}>
  <AdministrationLanguageControl/>
  <AdministrationWarehouseState/>
  <div className="administration-business" hidden={!warehouseId||loadingWarehouse||!!loadError}>
  <Tabs className="administration-tabs ui-tabs--underline" label={t("行政功能")} value={tab} onValueChange={value=>switchTab(value as TabValue)}>
   <TabLink localActivation href="/administration" value="catalog" controls="administration-panel" icon={<Box size={18}/>}>{t("物品领用")}</TabLink>
   {canProcess&&<TabLink localActivation href="/administration?tab=records" value="records" controls="administration-panel" icon={<ClipboardList size={18}/>}>{t("领用记录")}</TabLink>}
   {canProcess&&<TabLink localActivation href="/administration?tab=purchases" value="purchases" controls="administration-panel" icon={<ShoppingCart size={18}/>}>{t("采购需求")}</TabLink>}
   {data.canManage&&<TabLink localActivation href="/administration?tab=manage" value="manage" controls="administration-panel" icon={<Settings2 size={18}/>}>{t("清单管理")}</TabLink>}
   {data.canManage&&<TabLink localActivation href="/administration?tab=statistics" value="statistics" controls="administration-panel" icon={<BarChart3 size={18}/>}>{t("统计")}</TabLink>}
   {data.canManage&&<TabLink localActivation href="/administration?tab=audit" value="audit" controls="administration-panel" icon={<History size={18}/>}>{t("审计")}</TabLink>}
  </Tabs>
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={busy} onClick={()=>void reloadCatalog()}>{t("重新加载清单")}</Button><Button variant="quiet" size="small" onClick={()=>setError('')}>{t("关闭提示")}</Button></div>}
  <section id="administration-panel" role="tabpanel" aria-label={tab==='records'?t("领用记录"):tab==='purchases'?t("采购需求"):tab==='manage'?t("清单管理"):tab==='statistics'?t("统计"):tab==='audit'?t("审计"):t("物品领用")}>
   {(tab==='catalog'||tab==='manage')&&<div className="administration-toolbar administration-toolbar--sticky">
    <div className="administration-toolbar-filters">
    <div className="administration-search ui-search-field"><Search size={18} aria-hidden="true"/><input key={`${warehouseId}:${filterTab}`} ref={captureInitialSearch} aria-label={t("搜索物品")} placeholder={t("搜索物品名称")} defaultValue={query} onChange={event=>updateFilter({query:event.target.value})}/></div>
    <ChoiceSelect className="administration-category" aria-label={t("物品分类")} placeholder={t("全部分类")} value={category} onValueChange={category=>updateFilter({category})}
      options={[{value:"",label:t("全部分类")}, ...categories.map(value => ({value, label:localizeItem(data.items.find(item => item.category === value)!).category}))]} />
    <span className="administration-count">{visibleItems.length}{t(" 种物品")}</span>
    {cartHint&&<p className="administration-hint administration-cart-hint" role="status">{message(cartHint)}</p>}
    </div>
    {tab==='catalog'&&warehouseId==='cn'&&data.canReceiveItStock&&<div className="administration-toolbar-actions">
     <Button size="medium" icon={<Plus size={16}/>} onClick={()=>{setCartHint('');setItStockOpen(true);}}>{t('IT 物品入库')}</Button>
    </div>}
    {tab==='manage'&&<div className="administration-toolbar-actions">
     <Button size="medium" variant="quiet" icon={<Gauge size={16}/>} disabled={busy||!data.canManage} onClick={()=>{setError('');setRecoveryNotice('');setLimitsOpen(true);}}>{t("领用限额")}</Button>
     <Button size="medium" icon={<ClipboardCheck size={16}/>} disabled={busy||!data.canManage} onClick={()=>{setError('');setRecoveryNotice('');setStocktakeOpen(true);}}>{t("盘点")}</Button>
     <Button size="medium" icon={<Upload size={16}/>} disabled={busy||!data.canManage} onClick={()=>{setError('');setRecoveryNotice('');setImportOpen(true);}}>{t("Excel 导入")}</Button>
     <Button size="medium" variant="primary" icon={<Plus size={16}/>} disabled={busy||!data.canManage} onClick={()=>{setError('');setRecoveryNotice('');setEditingItem(null);setEditorOpen(true);}}>{t("新增物品")}</Button>
    </div>}
   </div>}
   {tab==='catalog'&&<CatalogPanel visible={visibleItems} filtered={filtered} canClaim={data.canClaim} canManage={data.canManage} hasItem={cart.has} cartFull={cart.full} cartCount={cart.lines.length} cartTotal={cart.totalQuantity} onAdd={addToCart} onRemove={removeFromCart} onOpenCart={()=>cart.setOpen(true)} onManage={()=>switchTab('manage')} pendingClaim={submission.attempt?.phase==='uncertain'} onResumeClaim={()=>cart.setOpen(true)}/>}
   {tab==='records'&&canProcess&&warehouseId&&!loadingWarehouse&&!loadError&&<RecordsPanel key={warehouseId} canManage={data.canManage} baseUrl={data.baseUrl} onAuthorizationLost={onAuthorizationLost} initialLocation={recordLocation?.warehouseId===warehouseId ? recordLocation : undefined} onLocationChange={setRecordLocation}/>}
   {tab==='purchases'&&canProcess&&warehouseId&&!loadingWarehouse&&!loadError&&<PurchasesPanel key={warehouseId} onAuthorizationLost={onAuthorizationLost}/>}
   {tab==='manage'&&<ManagementPanel visible={visibleItems} filtered={filtered} busy={busy} onEdit={item=>{setError('');setRecoveryNotice('');setEditingItem(item);setEditorOpen(true);}} onHistory={(item,stockIn)=>setHistory({item,stockIn})} onSafety={item=>setSafety(item)} onArchive={item=>{setError('');setRecoveryNotice('');setArchive({item,id:crypto.randomUUID()});}}/>}
   {tab==='statistics'&&data.canManage&&warehouseId&&!loadingWarehouse&&!loadError&&<StatisticsPanel key={warehouseId} onAuthorizationLost={onAuthorizationLost} pendingOperation={pendingStatisticsReset} onPendingOperationChange={setPendingStatisticsReset}/>}
   {tab==='audit'&&data.canManage&&warehouseId&&!loadingWarehouse&&!loadError&&<AuditPanel key={warehouseId} onAuthorizationLost={onAuthorizationLost}/>}
  </section>
  {itStockOpen&&warehouseId==='cn'&&data.canReceiveItStock&&<ItStockInDialog items={data.items} onClose={()=>setItStockOpen(false)} onReload={()=>refresh(data.page)} onAuthorizationLost={onAuthorizationLost}
   onSaved={(quantity,stock,unit)=>{setItStockOpen(false);setCartHint(t('已入库 {0} {1}，当前库存 {2} {1}。',{'0':quantity,'1':unit,'2':stock}));void refresh(data.page).catch(()=>setError(t('操作已保存，列表加载失败。请点击“重新加载清单”查看。')));}}/>}
  {history&&data.canManage&&<StockHistoryDialog key={history.item.id} item={history.item} initialStockIn={history.stockIn} onClose={()=>setHistory(null)} onSaved={async(quantity,updated)=>{
    if(!history.stockIn) { await refresh(data.page); return; }
    setHistory(null);
    setCartHint(t('已入库 {0} {1}，当前库存 {2} {1}。',{'0':quantity,'1':localizeItem(updated).unit,'2':updated.stockQuantity??0}));
    try { await refresh(data.page); }
    catch { setError(t('操作已保存，列表加载失败。请点击“重新加载清单”查看。')); }
  }}/>}
  {editorOpen&&data.canManage&&<ItemEditorDialog key={editingItem?.id??'new'} item={editingItem} busy={busy} error={message(error)} recoveryNotice={message(recoveryNotice)} onClose={()=>{if(!busy)setEditorOpen(false);}} onSubmit={submitItem} onReload={()=>void reloadCatalog()}/>}
  {safety&&data.canManage&&<SafetyStockDialog item={safety} busy={busy} error={message(error)} recoveryNotice={message(recoveryNotice)} onClose={()=>{if(!busy)setSafety(null);}} onSubmit={submitSafety} onReload={()=>void reloadCatalog()}/>}
  {archive&&data.canManage&&<ArchiveDialog item={archive.item} busy={busy} error={message(error)} recoveryNotice={message(recoveryNotice)} onClose={()=>{if(!busy)setArchive(null);}} onConfirm={submitArchive} onReload={()=>void reloadCatalog()}/>}
  {limitsOpen&&data.canManage&&<MonthlyLimitsDialog onClose={()=>setLimitsOpen(false)}/>}
  {stocktakeOpen&&data.canManage&&<StocktakeDialog onClose={()=>setStocktakeOpen(false)} onSubmitted={()=>refresh(data.page)}/>}
  {importOpen&&data.canManage&&<ItemImportDialog items={data.items} onClose={()=>setImportOpen(false)} onComplete={async()=>{await refresh(data.page);}}/>}
  {cart.open&&<ClaimCartDialog note={cart.note} onNoteChange={cart.setNote} lines={cart.lines} items={data.items} attempt={submission.attempt} recipientName={data.recipientName} onClose={closeCart} onSubmit={submitBatch} onRetry={submission.retry} onReloadCatalog={async()=>{if(submission.attempt?.phase==='success')await submission.reloadAfterSuccess();else await reloadCatalog();}} onUpdateQuantity={cart.setQuantity} onRemove={cart.remove}/>}
  </div>
 </div>;
}

export function AdministrationWorkspace({initialData,initialTab,withPageShell=false}:{initialData:SupplySnapshot;initialTab?:string;withPageShell?:boolean}){
 const content=<AdministrationWorkspaceContent initialData={initialData} initialTab={initialTab}/>;
 return <AdministrationLocaleProvider initialData={initialData}>{withPageShell?<AdministrationPageShell>{content}</AdministrationPageShell>:content}</AdministrationLocaleProvider>;
}


