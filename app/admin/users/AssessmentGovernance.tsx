"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Download, Search } from "lucide-react";
import { useHydrated } from "../../../lib/client/useHydrated";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import { assessmentAnswerRows } from "../../../lib/assessment/answerRows";
import { overallScore, scoreFormulaFor } from "../../../lib/assessment/profile";
import type { AssessmentResultExport, AssessmentResultSummary } from "../../../lib/assessment/resultExport";
import { useDialogs } from "../../components/DialogProvider";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { DataTable, type DataTableColumn } from "../../components/ui/DataTable";
import { DialogPresence, Drawer, OverlayBody, OverlayHeader } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";
import { InlineNotice } from "../../components/ui/InlineNotice";
import { Pagination } from "../../components/ui/Pagination";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { ToneTabs, ToneTabPanel } from "../../../vendor/tone/ui/tabs";
import { TonePageTransition } from "../../../vendor/tone/ui/page-transition";
import { AssessmentScoreFigure } from "../../profile/assessment/AssessmentScoreFigure";
import { downloadAssessmentAnswers, downloadAssessmentHtml, ExportAssessmentHtml } from "../../profile/assessment/ExportAssessmentHtml";
import { AssessmentBrief } from "../../profile/assessment/AssessmentBrief";
import { Prose } from "../../profile/assessment/AssessmentReport";
import { AssessmentOwnerExport } from "./AssessmentOwnerExport";
import { CeilingGovernanceList, CombinedGovernanceList, TeamCrossDiagnosisPanel } from "./CeilingGovernance";
import "./assessment-governance.css";

const pageSize = 20;
type ListResult = {items: AssessmentResultSummary[]; total: number};
type View = "answers" | "report";
const rowTime = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});

// List and detail requests belong to one mounted query. Changing filters or
// switching records unmounts the old view, including its sensitive contents.
async function readAssessments<T>(query:string,signal?:AbortSignal):Promise<T> {
  const response=await tenantFetch("/api/admin/assessments?"+query,{signal,cache:"no-store"});
  if (!response.ok) {
    const body=await response.json() as {error:string};
    throw new Error(body.error||"未能读取测评记录。");
  }
  return response.json();
}

function useAssessments<T>(query: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const body = await readAssessments<T>(query,controller.signal);
        if (!controller.signal.aborted) setData(body);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "未能读取测评记录。");
      }
    }
    void read();
    return () => controller.abort();
  }, [query]);
  return {data, error};
}

function AnswerSheet({item}: {item: AssessmentResultExport}) {
  if (!item.answers) return <InlineNotice>这份历史答卷无法读取，仍可查看得分与报告。</InlineNotice>;
  const rows = assessmentAnswerRows(item.answers,item.id);
  return <>
    {item.answers.context && <p className="review-summary">作答背景　{item.answers.context}</p>}
    <ol className="review-answers">
    {rows.filter(row => row.kind !== "背景").map((row, index) => <li key={index}>
      <div className="review-question-meta">{String(index + 1).padStart(2, "0")}　{row.kind}</div>
      <h3>{row.text}</h3>
      {row.instruction && <p>{row.instruction}</p>}
      {row.options ? <ul>{row.options.map(option => <li key={option.value} data-chosen={row.selected === option.value}>
        {row.selected === option.value && <Check size={18} aria-label="已选" />}
        <span>{option.label}</span>
      </li>)}</ul> : <p className="review-written">{row.answer || "未填写"}</p>}
      {row.options && row.selected === undefined && <p>未填写</p>}
    </li>)}
    </ol>
  </>;
}

function Result({item}: {item: AssessmentResultExport}) {
  const {profile, narrative, snapshot} = item.report;
  const overall=profile?overallScore(profile):null;
  return <div className="review-report">
    <div className="review-overall">
      {profile&&<div className="review-total">{overall===null?<p>历史维度分数不全，无法计算综合分。</p>:<>
        <strong>综合分 {overall} / 5</strong><p>{scoreFormulaFor(profile)}</p>
      </>}</div>}
      <ExportAssessmentHtml report={item.report} completedAt={item.completedAt} ownerRecord={item}/>
    </div>
    {item.deviation&&<section className="review-deviation" aria-label="答案偏离度">
      <strong>答案偏离度　{item.deviation.score===null?'可比回答不足':item.deviation.score+' / 100'}</strong>
      <p>方向一致 {item.deviation.consistent} 组，部分偏离 {item.deviation.partial} 组，方向相反 {item.deviation.opposite} 组。</p>
      <p>只对照条件相近的回答。相反计 1，部分偏离计 0.5，一致计 0，取平均后乘 100。少于 3 组不计算。仅供核对，不计入能力分。</p>
    </section>}
    {profile ? <>
      <SectionHeader headingLevel={3} title="八维潜力图" description="每一颗星代表 1 分，满分 5 分。"/>
      <AssessmentScoreFigure profile={profile}/>
    </> : <InlineNotice>本次未给出维度得分。</InlineNotice>}
    {(profile?.summary || snapshot) && <p className="review-summary">{profile?.summary || snapshot}</p>}
    {profile && <><p>{profile.nextStep}</p><AssessmentBrief profile={profile}/></>}
    <Prose text={narrative} profile={profile} />
  </div>;
}

const reviewTabs = [{value: "answers", label: "原始答卷"}, {value: "report", label: "得分与报告"}] as const;

function AssessmentDrawer({row, initial, close, open, onExitComplete, onExport, exporting, exportError}: {
  onExport: () => void;
  exporting: boolean;
  exportError: string;
  row: AssessmentResultSummary; initial: View; close: () => void; open: boolean; onExitComplete?: () => void;
}) {
  const [view, setView] = useState<View>(initial);
  const {data, error} = useAssessments<{item: AssessmentResultExport}>("id=" + encodeURIComponent(row.id));
  return <Drawer open={open} motion="smooth" onExitComplete={onExitComplete} size="wide" className="assessment-review" onClose={close} ariaLabel={row.displayName + "的测评"}>
    <OverlayHeader title={row.displayName} onClose={close}
      description={<span className="review-identity">
        <span className="review-username" title={"@"+row.username}>@{row.username}</span>
        <time dateTime={row.completedAt}>{rowTime.format(new Date(row.completedAt))}</time>
      </span>} />
    <ToneTabs<View> items={reviewTabs} value={view} onChange={setView} ariaLabel="查看测评" size="md"
      className="review-tabs" rootClassName="review-views">
      <TonePageTransition transitionKey={view} className="review-page">
        {reviewTabs.map(({value}) => <ToneTabPanel value={value} key={value} keepMounted className="review-panel">
          {view === value && <OverlayBody>
            {error ? <InlineNotice tone="error">{error}</InlineNotice> : !data ? <p role="status">正在读取测评…</p>
              : view === "answers" ? <>
                {data.item.answers && <div className="review-export-answer">
                  <Button variant="secondary" icon={<Download size={16} />} loading={exporting} onClick={onExport}>导出答卷</Button>
                </div>}
                {exportError && <InlineNotice tone="error">{exportError}</InlineNotice>}
                <AnswerSheet item={data.item}/>
              </> : <Result item={data.item}/>}
          </OverlayBody>}
        </ToneTabPanel>)}
      </TonePageTransition>
    </ToneTabs>
  </Drawer>;
}

function Results({query, page, onPageChange, onDeleted}: {query: string; page: number; onPageChange: (page:number) => void; onDeleted:(page:number)=>void}) {
  const {data, error} = useAssessments<ListResult>(query);
  const [selection, setSelection] = useState<{row: AssessmentResultSummary; initial: View}>();
  const [target,setTarget] = useState<AssessmentResultSummary>();
  const [deleting,setDeleting] = useState(false);
  const [failure,setFailure] = useState("");
  const dialogs = useDialogs();
  const [exporting,setExporting] = useState<{id:string; view:View}>();
  const [exportError,setExportError] = useState("");
  async function exportRecord(row:AssessmentResultSummary,view:View) {
    if (exporting) return;
    if (view === "answers" && !await dialogs.confirm({
      title: "导出这份原始答卷？",
      description: row.displayName + "（@" + row.username + "）\n" + rowTime.format(new Date(row.completedAt)) + " 完成\n答卷包含个人自述，请妥善保存。",
      confirmLabel: "继续导出",
    })) return;
    setExporting({id:row.id,view});
    setExportError("");
    try {
      const {item}=await readAssessments<{item:AssessmentResultExport}>("id="+encodeURIComponent(row.id));
      if (view === "answers") await downloadAssessmentAnswers(item);
      else await downloadAssessmentHtml({report:item.report,completedAt:item.completedAt,ownerRecord:item});
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : "导出失败，请重试。");
    } finally {
      setExporting(undefined);
    }
  }
  async function remove(row: AssessmentResultSummary, total: number) {
    if(deleting)return;
    setDeleting(true);
    setFailure("");
    try {
      const response=await tenantFetch("/api/admin/assessments",{
        method:"DELETE",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:row.id,completedAt:row.completedAt,confirm:true}),
      });
      const result=await response.json() as {deleted?:boolean;error?:string};
      if(!response.ok||!result.deleted)throw new Error(result.error||"删除未完成，请刷新后核对。");
      onDeleted(Math.min(page,Math.max(1,Math.ceil((total-1)/pageSize))));
    }catch(reason){
      setFailure(reason instanceof Error?reason.message:"删除未完成，请刷新后核对。");
      setDeleting(false);
    }
  }
  if (error) return <InlineNotice tone="error">{error}</InlineNotice>;
  if (!data) return <p role="status">正在读取测评记录…</p>;
  const columns: DataTableColumn<AssessmentResultSummary>[] = [
    {key:"employee", header:"员工", render:row => <strong className="review-employee" title={row.displayName}>{row.displayName}</strong>},
    {key:"username", header:"账号", render:row => <span className="review-account" title={"@"+row.username}>@{row.username}</span>},
    {key:"date", header:"完成时间", render:row => <time dateTime={row.completedAt}>{rowTime.format(new Date(row.completedAt))}</time>},
    {key:"actions", header:"操作", align:"right", render:row => <div className="review-actions">
      <Button size="small" onClick={() => { setExportError(""); setSelection({row, initial:"answers"}); }}>查看答卷</Button>
      <Button size="small" variant="secondary" onClick={() => { setExportError(""); setSelection({row, initial:"report"}); }}>查看结果</Button>
      <Button size="small" title="导出这份 HTML 答卷" loading={exporting?.id===row.id && exporting.view==="answers"} disabled={Boolean(exporting)} onClick={()=>void exportRecord(row,"answers")}>导出答卷</Button>
      <Button size="small" title="导出这份 HTML 报告" loading={exporting?.id===row.id && exporting.view==="report"} disabled={Boolean(exporting)} onClick={()=>void exportRecord(row,"report")}>导出报告</Button>
      <Button className="review-delete" size="small" variant="danger" disabled={Boolean(exporting)} onClick={()=>{setFailure("");setTarget(row);}}>删除</Button>
    </div>},
  ];
  return <>
    {exportError&&<InlineNotice tone="error">{exportError}</InlineNotice>}
    <DataTable className="review-records" mobileLayout="card-stack" caption="已完成的潜能发挥度测评" columns={columns} getRowKey={row => row.id}
      rows={data.items} emptyMessage={query.includes("&q=") ? "没有匹配的测评记录。" : "当前企业暂无已完成的测评。"}/>
    {data.total > 0 && <Pagination label="测评记录分页" onPageChange={onPageChange} page={page}
      pageCount={Math.ceil(data.total / pageSize)} total={data.total}/>}
    <DialogPresence>{target&&<ConfirmDialog key={target.id} open busy={deleting} title="永久删除这份测评？" confirmLabel="确认永久删除"
      description={`${target.displayName}（@${target.username}）\n${rowTime.format(new Date(target.completedAt))}\n本次答卷和报告将永久删除，无法恢复。其他测评不受影响。`}
      error={failure} onCancel={()=>{if(!deleting)setTarget(undefined);}} onConfirm={()=>void remove(target,data.total)}/>}</DialogPresence>
    <DialogPresence>{selection && <AssessmentDrawer key={selection.row.id + selection.initial} open {...selection}
      onExport={() => void exportRecord(selection.row, "answers")} exporting={Boolean(exporting)} exportError={exportError}
      close={() => setSelection(undefined)}/>}</DialogPresence>
  </>;
}

type GovernanceTab = "fulfillment" | "ceiling" | "cross" | "combined";
const governanceTabs = [
  { value: "fulfillment", label: "潜能发挥度测评" },
  { value: "ceiling", label: "潜能上限与方向测评" },
  { value: "cross", label: "双测交叉诊断" },
  { value: "combined", label: "双测综合报告" },
] as const;

export function AssessmentGovernance() {
  const ready = useHydrated();
  const [tab, setTab] = useState<GovernanceTab>("fulfillment");
  const [deleted,setDeleted] = useState(false);
  const [text,setText] = useState("");
  const [filter,setFilter] = useState({q:"", page:1, search:0});
  const list = useRef<HTMLDivElement>(null);
  const query = new URLSearchParams({offset:String((filter.page - 1) * pageSize)});
  if (filter.q) query.set("q",filter.q);
  return <section className="assessment-governance">
    <SectionHeader title="员工测评记录与双测交叉诊断" className="account-section-heading"/>
    <ToneTabs<GovernanceTab> items={governanceTabs} value={tab} onChange={setTab} ariaLabel="测评治理模块切换" size="md" className="governance-module-tabs">
      <ToneTabPanel value="fulfillment" keepMounted={false}>
        {tab === "fulfillment" && <>
          <fieldset className="review-tools" disabled={!ready} aria-label="测评查询与导出">
          <form role="search" aria-label="查找测评" onSubmit={event => {
            event.preventDefault();setDeleted(false);
            setFilter({q:text.trim(),page:1,search:filter.search+1});
          }}>
            <Field label="查找员工" className="review-search"><input type="search" aria-label="员工姓名或账号" placeholder="姓名或账号" value={text}
              onChange={event => {setDeleted(false);setText(event.target.value); if (!event.target.value) setFilter({...filter,q:"",page:1});}}/></Field>
            <Button type="submit" variant="primary" icon={<Search size={16}/>}>查询</Button>
          </form>
          <AssessmentOwnerExport/>
          </fieldset>
          {deleted&&<p role="status">该次测评的答卷和报告已永久删除。</p>}
          <div className="review-list" tabIndex={-1} ref={list}>
            <Results key={filter.search + query.toString()} query={query.toString()} page={filter.page} onDeleted={page=>{
              setDeleted(true);
              setFilter({...filter,page,search:filter.search+1});
              list.current?.focus();
            }} onPageChange={page => {
              setDeleted(false);
              setFilter({...filter,page});
              list.current?.focus();
              list.current?.scrollIntoView?.({block:"start"});
            }}/>
          </div>
        </>}
      </ToneTabPanel>
      <ToneTabPanel value="ceiling" keepMounted={false}>
        {tab === "ceiling" && <CeilingGovernanceList/>}
      </ToneTabPanel>
      <ToneTabPanel value="cross" keepMounted={false}>
        {tab === "cross" && <TeamCrossDiagnosisPanel/>}
      </ToneTabPanel>
      <ToneTabPanel value="combined" keepMounted={false}>
        {tab === "combined" && <CombinedGovernanceList/>}
      </ToneTabPanel>
    </ToneTabs>
  </section>;
}
