'use client';
import {Fragment,useEffect,useState} from 'react';
import {dismissAiRequest} from '../../../lib/client/aiRequestActivity';
import {narrativeQuestionsFor,LEGACY_QUESTIONS,answeredQuestionsFor,RATING_OPTIONS,type AssessmentRecord} from '../../../lib/assessment/contracts';
import {Button} from '../../components/ui/Button';
import {SectionHeader} from '../../components/ui/SectionHeader';
import {AssessmentBrief} from './AssessmentBrief';
import {overallScore,scoreFormulaFor} from '../../../lib/assessment/profile';
import {AssessmentOverview} from './AssessmentOverview';
import {ReportInlineText} from './ReportInlineText';
import {assessmentReportText} from '../../../lib/assessment/reportExport';
import {chapterLeadIds,reportBlocks,reportContents} from '../../../lib/assessment/reportPresentation';
import {ExportAssessmentHtml} from './ExportAssessmentHtml';
import type {AssessmentProfile} from '../../../lib/assessment/profile';
import {reportVisualInserts} from '../../../lib/assessment/reportReadingVisuals';
import {AssessmentReadingVisual} from './AssessmentReadingVisual';
import './assessment-contents.css';

// Render structured text only. Model output never becomes executable markup.
export function Prose({text,profile}:{text:string;profile?:AssessmentProfile}){
  const blocks=reportBlocks(text),headings=blocks.filter(b=>b.kind==='heading'),leads=chapterLeadIds(blocks);
  const sections=reportContents(blocks);
  const visuals=new Map(reportVisualInserts(blocks,profile).map(entry=>[entry.afterId,entry.visual]));
  const jump=(id:string)=>{
    requestAnimationFrame(()=>{const target=document.getElementById(id);target?.focus({preventScroll:true});target?.scrollIntoView({block:'start',behavior:'instant'});});
  };
  return <div className="assessment-reading">
    {headings.length>0&&<>
      <SectionHeader headingLevel={3} title="全文目录"/>
                <nav id="assessment-contents" className="assessment-contents" aria-label="全文目录"><ol>{sections.map(({heading,number,children})=><li key={heading.id}>
            <a href={`#${heading.id}`} onClick={event=>{event.preventDefault();jump(heading.id);}}><span className="assessment-contents-number">{number}</span>{' '}<span>{heading.text}</span></a>
            {children.length>0&&<ol>{children.map(child=><li key={child.heading.id}><a href={`#${child.heading.id}`} onClick={event=>{event.preventDefault();jump(child.heading.id);}}><span className="assessment-contents-number">{child.number}</span>{' '}<span>{child.heading.text}</span></a></li>)}</ol>}
          </li>)}</ol></nav>
    </>}
    <div className="assessment-prose editorial-prose">{blocks.map(block=><Fragment key={block.id}>{block.kind==='heading'
      ?block.level===2?<h3 id={block.id} key={block.id} tabIndex={-1}>{block.text}</h3>:<h4 id={block.id} key={block.id} tabIndex={-1}>{block.text}</h4>
      :block.kind==='table'?<div className="assessment-reading-table"><table><thead><tr>{block.headers.map((cell,index)=><th scope="col" key={index}><ReportInlineText parts={cell}/></th>)}</tr></thead><tbody>{block.rows.map((row,index)=><tr key={index}>{row.map((cell,i)=><td key={i}><ReportInlineText parts={cell}/></td>)}</tr>)}</tbody></table></div>
      :block.kind==='takeaway'?<aside className="assessment-takeaway" aria-label="本节重点"><ReportInlineText parts={block.inlines}/></aside>
      :block.kind==='list'?<ul><li><ReportInlineText parts={block.inlines}/></li></ul>:<p className={leads.has(block.id)?'assessment-chapter-lead':undefined}><ReportInlineText parts={block.inlines}/></p>}
      {visuals.has(block.id)&&<AssessmentReadingVisual visual={visuals.get(block.id)!}/>}
    </Fragment>)}</div>
  </div>;
}
export function AssessmentReport({item}:{item:AssessmentRecord}){
  const [showAnswers,setShowAnswers]=useState(false);
  useEffect(()=>{
    if(item.report)dismissAiRequest(`assessment:${item.id}:${item.startedAt}`);
  },[item.id,item.report,item.startedAt]);
  const report=item.report;if(!report)return null;
  const overall=report.profile?overallScore(report.profile):null;
  const exportFull=()=>{
    const text=assessmentReportText(report,item.updatedAt);
    const url=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=`个人测评报告-${item.createdAt.slice(0,10)}.txt`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <article className="assessment-report" data-assessment-report={item.id} data-motion-scope="assessment-report">
    <SectionHeader title="个人测评报告" description={<>正文 {report.characterCount.toLocaleString('zh-CN')} 字{overall!==null&&<> · {scoreFormulaFor(report.profile)}</>}</>}
      actions={overall!==null&&<div className="assessment-total" aria-label="综合分">
        <span>综合分</span><strong>{overall}</strong><span> / 5</span>
      </div>}/>
    {report.profile&&overall===null&&<p className="assessment-formula">这份历史报告缺少部分维度分数，无法计算八维平均分。</p>}
    <div className="assessment-actions"><ExportAssessmentHtml report={report} completedAt={item.updatedAt}/><Button onClick={exportFull}>导出文字全文</Button></div>
    {report.profile&&<AssessmentOverview profile={report.profile}/>}
    {report.profile?<AssessmentBrief profile={report.profile}/>:report.snapshot&&<section>
      <SectionHeader headingLevel={3} title="历史摘要"/>
      <p className="assessment-summary">{report.snapshot}</p>
    </section>}
    <Prose text={report.narrative} profile={report.profile}/>
    <section className="assessment-raw-answers"><Button aria-expanded={showAnswers} aria-controls="assessment-original-answers" onClick={()=>setShowAnswers(v=>!v)}>{showAnswers?'收起原始作答':'查看原始作答'}</Button>
      {showAnswers&&<div id="assessment-original-answers"><p>{item.answers.context}</p>
        {answeredQuestionsFor(item.answers).map(q=><div className="assessment-evidence" key={q.id}><h3>{q.text}</h3>{q.instruction&&<p>{q.instruction}</p>}<p>{q.options.find(o=>o.value===item.answers.ratings[q.id])?.label??'未填写'}</p></div>)}
        {item.answers.legacyRatings&&<section><h3>保留的旧版行为作答</h3>{LEGACY_QUESTIONS.filter(q=>item.answers.legacyRatings?.[q.id]!==undefined).map(q=><div className="assessment-evidence" key={q.id}><h3>{q.text}</h3><p>{RATING_OPTIONS.find(o=>o.value===item.answers.legacyRatings?.[q.id])?.label}</p></div>)}</section>}
        {narrativeQuestionsFor(item.answers).map(q=><div className="assessment-evidence" key={q.id}><h3>{item.answers.questionTexts[q.id]??q.text}</h3><p>{item.answers[q.id]}</p>{item.answers.followUps.filter(f=>f.parentId===q.id).map(f=><div key={f.id}><h3>{f.question}</h3><p>{f.answer}</p></div>)}</div>)}
      </div>}
    </section>
  </article>;
}
