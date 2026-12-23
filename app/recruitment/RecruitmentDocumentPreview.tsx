"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Maximize2, Minus, Plus } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist/types/src/display/api";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import type { RecruitmentDocument } from "./recruitmentTypes";

type Preview =
  | {kind:"loading"}
  | {kind:"unavailable";message:string}
  | {kind:"pdf";document:PDFDocumentProxy}
  | {kind:"image";url:string}
  | {kind:"text";text:string};

function PdfPage({document:pdf,fileName,page,onPage}:{document:PDFDocumentProxy;fileName:string;page:number;onPage:(page:number)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [errorPage,setErrorPage]=useState(0);
  useEffect(()=>{
    let active=true, render:RenderTask | undefined;
    async function draw() {
      try {
        const current=await pdf.getPage(page);
        const target=canvas.current;
        if(!active || !target)return;
        const natural=current.getViewport({scale:1});
        const viewport=current.getViewport({scale:Math.min(2,1200/Math.max(1,natural.width),1800/Math.max(1,natural.height))});
        target.width=Math.ceil(viewport.width);
        target.height=Math.ceil(viewport.height);
        render=current.render({canvas:target,viewport});
        await render.promise;
        if(active)target.dataset.rendered="true";
      } catch {if(active)setErrorPage(page);}
    }
    void draw();
    return ()=>{active=false;render?.cancel();};
  },[pdf,page]);
  return <>
    <div className="ros-source-canvas">
      {errorPage===page ? <p role="status">这页暂时无法显示，可打开原件或下载查看。</p>
        : <canvas ref={canvas} key={page} role="img" aria-label={fileName+"，第 "+page+" 页"}/>}
    </div>
    <div className="ros-source-pages">
      {pdf.numPages>1 && <IconButton label="上一页原件" disabled={page===1} onClick={()=>onPage(page-1)}><ChevronLeft size={16}/></IconButton>}
      <span aria-live="polite">第 {page} 页，共 {pdf.numPages} 页</span>
      {pdf.numPages>1 && <IconButton label="下一页原件" disabled={page===pdf.numPages} onClick={()=>onPage(page+1)}><ChevronRight size={16}/></IconButton>}
    </div>
  </>;
}

export function RecruitmentDocumentPreview({item,sameLayer}:{item:RecruitmentDocument;sameLayer?:{expanded:boolean;setExpanded:(value:boolean)=>void}}) {
  const fileUrl="/api/recruitment-os/files?id="+encodeURIComponent(item.id);
  const previewUrl=fileUrl+"&preview=1";
  const supported=/\.(pdf|png|jpe?g|webp|txt|md|csv|log)$/i.test(item.fileName);
  const [preview,setPreview]=useState<Preview>({kind:"loading"});
  const [modalLarge,setModalLarge]=useState(false),[page,setPage]=useState(1),[retry,setRetry]=useState(0);
  const large=sameLayer?.expanded ?? modalLarge, setLarge=sameLayer?.setExpanded ?? setModalLarge;
  const inline=Boolean(sameLayer);
  const expandButton=useRef<HTMLButtonElement>(null),backButton=useRef<HTMLButtonElement>(null),wasExpanded=useRef(false);
  useEffect(()=>{
    if(!inline)return;
    if(large)backButton.current?.focus();
    else if(wasExpanded.current)expandButton.current?.focus();
    wasExpanded.current=large;
  },[large,inline]);
  const [zoom,setZoom]=useState(1);
  useEffect(()=>{
    if(!supported)return;
    const controller=new AbortController();
    let imageUrl="", task:PDFDocumentLoadingTask | undefined;
    async function load() {
      try {
        const response=await tenantFetch(previewUrl,{cache:"no-store",signal:controller.signal});
        if(!response.ok)throw new Error([401,403,404].includes(response.status) ? "原件不存在或当前账号无权查看。" : "原件暂时无法读取，可下载后查看。");
        if(!response.headers.get("Content-Disposition")?.startsWith("inline;"))throw new Error("该文件须下载后查看。");
        const type=(response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        let result:Preview;
        if(type==="application/pdf"){
          const [pdfjs,worker,data]=await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"),import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url"),response.arrayBuffer()]);
          if(controller.signal.aborted)return;
          pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
          task=pdfjs.getDocument({data:new Uint8Array(data),isEvalSupported:false,enableXfa:false,useWasm:false});
          result={kind:"pdf",document:await task.promise};
        } else if(["image/png","image/jpeg","image/webp"].includes(type)){
          const bytes=await response.blob();
          if(controller.signal.aborted)return;
          imageUrl=URL.createObjectURL(bytes);
          result={kind:"image",url:imageUrl};
        } else if(["text/plain","text/markdown","text/csv"].includes(type)){
          result={kind:"text",text:await response.text()};
        } else throw new Error("该文件须下载后查看。");
        if(!controller.signal.aborted)setPreview(result);
      } catch(cause) {
        if(!controller.signal.aborted)setPreview({kind:"unavailable",message:cause instanceof Error && /^[\u3400-\u9fff]/u.test(cause.message) ? cause.message : "此文件无法预览，可下载后查看。"});
      }
    }
    void load();
    return ()=>{controller.abort();if(task)void task.destroy().catch(()=>{});if(imageUrl)URL.revokeObjectURL(imageUrl);};
  },[previewUrl,supported,retry]);
  const ready=supported && ["pdf","image","text"].includes(preview.kind);
  function content() {
    if(!supported || preview.kind==="unavailable")return <div className="ros-source-empty"><FileText size={28} aria-hidden="true"/><p role="status">{supported && preview.kind==="unavailable" ? preview.message : "该文件须下载后查看。"}</p>{supported && <Button size="small" variant="quiet" onClick={()=>{setPreview({kind:"loading"});setRetry(n=>n+1);}}>重新读取原件</Button>}</div>;
    if(preview.kind==="pdf")return <PdfPage document={preview.document} fileName={item.fileName} page={page} onPage={setPage}/>;
    // The object URL contains the authenticated bytes already returned by the file endpoint.
    // eslint-disable-next-line @next/next/no-img-element
    if(preview.kind==="image")return <div className="ros-source-canvas"><img src={preview.url} alt={item.fileName}/></div>;
    if(preview.kind==="text")return <pre className="ros-source-plain">{preview.text || "原件无文字内容。"}</pre>;
    return <div className="ros-source-empty" role="status">正在读取原件…</div>;
  }
  const enlarged=large && <>
    <div className="ros-source-zoom" role="group" aria-label="原件缩放">
      <IconButton label="缩小原件" disabled={zoom<=1} onClick={()=>setZoom(n=>n-.25)}><Minus size={16}/></IconButton><output>{Math.round(zoom*100)}%</output>
      <IconButton label="放大原件" disabled={zoom>=2} onClick={()=>setZoom(n=>n+.25)}><Plus size={16}/></IconButton>
    </div>
    <div style={{"--ros-preview-zoom":zoom} as CSSProperties}>{content()}</div>
  </>;
  const fileActions = <>
    <ButtonLink href={previewUrl} target="_blank" rel="noopener noreferrer" variant="quiet" icon={<ExternalLink size={15}/>}>在新窗口打开原件</ButtonLink>
    <ButtonLink href={fileUrl} download={item.fileName} variant="quiet" icon={<Download size={15}/>}>下载附件</ButtonLink>
  </>;
  if(large && sameLayer)return <section className="ros-source-dialog ros-source-inline" aria-label="放大原件预览"><header><h2>{item.fileName}</h2><Button ref={backButton} variant="quiet" icon={<ChevronLeft size={16}/>} onClick={()=>setLarge(false)}>返回附件核对</Button></header>{enlarged}<footer>{fileActions}</footer></section>;
  return <><section className="ros-source-panel" aria-label="附件原件">
    <header><h3><FileText aria-hidden="true" size={18}/>原件预览</h3><div>
      {ready && <Button ref={expandButton} variant="quiet" size="small" onClick={()=>setLarge(true)} icon={<Maximize2 size={15}/>}>放大预览</Button>}
      <ButtonLink variant="quiet" size="small" href={fileUrl} download={item.fileName} icon={<Download size={15}/>}>下载附件</ButtonLink>
    </div></header>
    {content()}
  </section><DialogPresence>{large && <ModalShell open ariaLabel="放大原件预览" title={item.fileName} className="ros-source-dialog" onClose={()=>setLarge(false)} footer={fileActions}>{enlarged}</ModalShell>}</DialogPresence></>;
}
