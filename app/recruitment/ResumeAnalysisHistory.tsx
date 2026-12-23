"use client";

import {useEffect, useState, type ReactNode} from "react";
import {RECRUITMENT_AI_RUN_SETTLED_EVENT} from "../ai/AiRunDockProvider";
import {fetchForgeJson} from "../ai/forgeApiClient";
import {Button} from "../components/ui/Button";
import {SectionHeader} from "../components/ui/SectionHeader";
import {analysisHasOutput} from "./applicationNextAction";
import type {RecruitmentAIAnalysis} from "./recruitmentTypes";

type Page = {items:RecruitmentAIAnalysis[]; nextCursor:string | null};
type Props = {
  title:string; emptyText:string; ownerType:"candidate" | "application"; ownerId:string; applicationId?:string; refresh?:string;
  hideWhenEmpty?:boolean;
  latestOnly?:boolean;
  action?: (hasHistory:boolean) => ReactNode;
  children: (items:RecruitmentAIAnalysis[])=>ReactNode;
};

export function hasSavedAnalysisReport(item: RecruitmentAIAnalysis) {
  if (!analysisHasOutput(item) && item.status !== "needs_review") return false;
  // Mail history has report fields but does not carry a native run's hasSavedOutput flag.
  return item.hasSavedOutput ?? Boolean(item.summary?.trim() || item.conclusion?.trim() || item.matchScore != null ||
    item.overallScore != null || item.matchRating || item.strengths?.length || item.gaps?.length || item.risks?.length ||
    item.projectHighlights?.length || item.criteria?.length || Object.values(item.swot ?? {}).some(lines => Array.isArray(lines) && lines.length));
}

export function latestSavedAnalysisReport(items: RecruitmentAIAnalysis[]) {
  return items.find(item => item.status !== "rejected" && hasSavedAnalysisReport(item));
}

export function ResumeAnalysisHistory({title,emptyText,ownerType,ownerId,applicationId,refresh,hideWhenEmpty,latestOnly,action,children}:Props) {
  const [cursors,setCursors] = useState([""]);
  const [revision,setRevision] = useState(0);
  const cursor = cursors[cursors.length-1];
  const [result,setResult] = useState<{cursor:string;page?:Page;error?:string}>();
  const page = result?.cursor===cursor ? result.page : undefined;
  const error = result?.cursor===cursor ? result.error : undefined;
  useEffect(() => {
    const refreshHistory = () => {
      setCursors(entries => entries.length > 1 ? entries.slice(0, 1) : entries);
      setRevision(revision => revision + 1);
    };
    window.addEventListener(RECRUITMENT_AI_RUN_SETTLED_EVENT, refreshHistory);
    return () => window.removeEventListener(RECRUITMENT_AI_RUN_SETTLED_EVENT, refreshHistory);
  }, []);

  useEffect(()=>{
    const controller = new AbortController();
    const readPage = async (before: string) => {
      const query = new URLSearchParams({ownerType,ownerId});
      if (before) query.set("cursor", before);
      if (applicationId) query.set("applicationId", applicationId);
      const {response,data} = await fetchForgeJson<Page & {error?:string}>("/api/recruitment/analysis-history?"+query,{signal:controller.signal});
      if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || "分析历史读取失败。");
      return data;
    };
    const readHistory = async () => {
      let page: Page = await readPage(cursor);
      if (latestOnly) {
        const newest = page.items.slice(0, 1);
        let saved = latestSavedAnalysisReport(page.items);
        while (!saved && page.nextCursor && !controller.signal.aborted) {
          page = await readPage(page.nextCursor);
          saved = latestSavedAnalysisReport(page.items);
        }
        page = {items: saved && newest[0]?.id !== saved.id ? [...newest, saved] : newest, nextCursor: null};
      }
      if (!controller.signal.aborted) setResult({cursor,page});
    };
    void readHistory().catch((cause:unknown)=>{
      if (!controller.signal.aborted) setResult({cursor,error:cause instanceof Error ? cause.message : "分析历史读取失败。"});
    });
    return ()=>controller.abort();
  },[ownerType,ownerId,applicationId,cursor,refresh,revision,latestOnly]);
  if (hideWhenEmpty && cursors.length === 1 && !error && !page?.items.length) return null;

  return <section aria-label={title}>
    <SectionHeader headingLevel={4} title={title} actions={action?.(Boolean(page?.items.length || cursor))}/>
    {error ? <div role="status">{error} <Button onClick={()=>setRevision(n=>n+1)}>重试读取</Button></div>
      : !page ? <p role="status">正在读取分析历史…</p>
      : !page.items.length ? <p>{emptyText}</p> : null}
    {children(page?.items ?? [])}
    {!latestOnly && (cursors.length>1 || page?.nextCursor) && <nav aria-label={title+"分页"}>
      <Button disabled={cursors.length===1} onClick={()=>setCursors(entries=>entries.slice(0,-1))}>上一页</Button>
      <span>第 {cursors.length} 页</span>
      <Button disabled={!page?.nextCursor} onClick={()=>{if(page?.nextCursor) setCursors(entries=>[...entries,page.nextCursor!]);}}>下一页</Button>
    </nav>}
  </section>;
}
