'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,Check,Download,RefreshCw,Save,Trash2} from 'lucide-react';
import {tenantFetch} from '../../../lib/client/tenantFetch';
import {downloadAssessmentPrompt} from '../../../lib/client/assessmentPromptDownload';
import {ASSESSMENT_ACTIVITY_EVENT,notifyAssessmentActivity} from '../../../lib/client/assessmentActivity';
import {answeredTopic,hasInterview,requiresInterview,isRandomForm,PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,PREVIOUS_ASSESSMENT_VERSION,PREVIOUS_FULL_ASSESSMENT_VERSION,PREVIOUS_WORDING_ASSESSMENT_VERSION,LEGACY_ASSESSMENT_VERSION,currentAnswers,answerBehaviorQuestion,emptyAnswers,questionsFor,narrativeQuestionsFor,maxFollowUpsFor,parseAnswers,type AssessmentAnswers,type AssessmentRecord,type AssessmentSummary} from '../../../lib/assessment/contracts';
import {AssessmentIntroduction} from './AssessmentIntroduction';
import {orderedBehaviorOptions} from '../../../lib/assessment/behaviorQuestions';
import {Button} from '../../components/ui/Button';
import {Field} from '../../components/ui/Field';
import {SectionHeader} from '../../components/ui/SectionHeader';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {Pagination} from '../../components/ui/Pagination';
import {Tab,Tabs} from '../../components/ui/Tabs';
import {useSiteMotion} from '../../components/ui/Motion';
import {transitionContent} from '../../../lib/client/contentTransitions';
import {ConfirmDialog} from '../../components/ConfirmDialog';
import {AssessmentReport} from './AssessmentReport';
import {AssessmentInterview} from './AssessmentInterview';
import {Checkbox,RadioGroup} from '../../components/ui/SelectionControls';

const endpoint='/api/personal-assessment';
const steps=['准备','行为一','行为二','行为三','开放访谈','核对提交'];
const statusLabels={draft:'草稿',analyzing:'分析中',completed:'报告已生成',failed:'分析未完成'};
async function request<T>(path:string,body?:unknown,signal?:AbortSignal):Promise<T>{
  const response=await tenantFetch(path,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal});
  const result=await response.json() as {error?:string};if(!response.ok)throw new Error(result.error||'操作暂未完成，请重试。');return result as T;
}
const date=(value:string)=>new Date(value).toLocaleString('zh-CN',{hour12:false});
type InterviewRequest={parentId:string;kind:'main'|'followup'};
function nextGap(answers:AssessmentAnswers){
  const questions=questionsFor(answers);
  const gap=questions.findIndex(q=>answers.ratings[q.id]===undefined);
  if(gap>=0)return {step:1+Math.floor(gap/(questions.length/3)),question:gap+1};
  return {step:4,question:0};
}
const interviewConsentText='DeepSeek Flash 将根据你的作答生成访谈题和报告。本企业所有者可查看和导出已完成的答卷和报告。请勿填写他人姓名或敏感业务信息。';
type History={items:AssessmentSummary[];total:number;activeId:string|null};

export function PersonalAssessment(){
  const motion=useSiteMotion(),formRef=useRef<HTMLFieldSetElement>(null),workspaceRef=useRef<HTMLDivElement>(null);
  const [history,setHistory]=useState<History>({items:[],total:0,activeId:null}),[current,setCurrent]=useState<AssessmentRecord|null>(null);
  const [answers,setAnswers]=useState<AssessmentAnswers>(emptyAnswers),[step,setStep]=useState(0),[page,setPage]=useState(1);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[consent,setConsent]=useState(false);
  const [deleteTarget,setDeleteTarget]=useState<AssessmentSummary|null>(null),[deleteError,setDeleteError]=useState('');
  const [cancelTarget,setCancelTarget]=useState<AssessmentRecord|null>(null),[cancelError,setCancelError]=useState('');
  const [savedSnapshot,setSavedSnapshot]=useState('');
  const [pendingQuestion,setPendingQuestion]=useState<InterviewRequest|null>(null);
  const [confirmRestart,setConfirmRestart]=useState(false),[restartError,setRestartError]=useState('');
  const [interviewRound,setInterviewRound]=useState(0);
  const interviewConsent=useRef(''),resumeTarget=useRef(0);
  const [failedQuestion,setFailedQuestion]=useState<{parentId:string;kind:'main'|'followup'}|null>(null);
  const currentRef=useRef(current),answersRef=useRef(answers),saved=useRef(''),pending=useRef<Promise<AssessmentRecord>|null>(null),heading=useRef<HTMLDivElement>(null);
  useEffect(()=>{currentRef.current=current;answersRef.current=answers;},[current,answers]);
  const receive=useCallback((item:AssessmentRecord)=>{currentRef.current=item;answersRef.current=item.answers;saved.current=JSON.stringify(item.answers);setSavedSnapshot(saved.current);setCurrent(item);setAnswers(item.answers);setConsent(false);},[]);
  const resume=useCallback((item:AssessmentRecord)=>{
    receive(item);
    interviewConsent.current='';setFailedQuestion(null);
    const gap=nextGap(item.answers);
    const untouched=Object.keys(item.answers.ratings).length===0&&!item.answers.context;
    let target=gap.step;
    if(item.status==='failed')target=5;
    else if(item.status!=='draft'||untouched)target=0;
    else if(!gap.question){
      target=narrativeQuestionsFor(item.answers).every(q=>answeredTopic(item.answers,q.id))?5:4;
    }
    resumeTarget.current=target===gap.step?gap.question:0;
    setStep(target);
  },[receive]);
  useEffect(()=>{
    if(loading||!resumeTarget.current)return;
    const question=formRef.current?.querySelector<HTMLElement>('[data-number="'+resumeTarget.current+'"]');
    if(question){
      question.focus({preventScroll:true});
      question.scrollIntoView?.({block:'center'});
      resumeTarget.current=0;
    }
  },[loading,step,current?.id]);
  const readHistory=useCallback(async(pageNumber:number)=>{const value=await request<History>(`${endpoint}?offset=${(pageNumber-1)*20}`);setHistory(value);return value;},[]);
  const open=useCallback(async(id:string)=>{const result=await request<{item:AssessmentRecord}>(`${endpoint}?id=${encodeURIComponent(id)}`);resume(result.item);},[resume]);
  const load=useCallback(async()=>{
    setLoading(true);setError('');try{const list=await readHistory(1);const selected=new URLSearchParams(window.location.search).get('id')||list.activeId;if(selected)await open(selected);}
    catch(caught){setError(caught instanceof Error?caught.message:'测评暂时无法加载。');}finally{setLoading(false);}
  },[readHistory,open]);
  useEffect(()=>{const timer=setTimeout(()=>void load(),0);return()=>clearTimeout(timer);},[load]);
  const persist=useCallback(async():Promise<AssessmentRecord>=>{
    if(pending.current)await pending.current;
    const item=currentRef.current;if(!item)throw new Error('请先开始测评。');
    const snapshot=JSON.stringify(answersRef.current);
    if(saved.current===snapshot||!['draft','failed'].includes(item.status))return item;
    setSaving(true);
    const work=request<{item:AssessmentRecord}>(endpoint,{action:'save',id:item.id,expectedVersion:item.version,answers:JSON.parse(snapshot)}).then(({item:updated})=>{
      if(currentRef.current?.id===updated.id){currentRef.current=updated;saved.current=snapshot;setSavedSnapshot(snapshot);setCurrent(updated);setNotice('作答已保存');}
      return updated;
    });
    pending.current=work;
    try{return await work;}finally{if(pending.current===work)pending.current=null;setSaving(false);}
  },[]);
  useEffect(()=>{
    if(!current||!['draft','failed'].includes(current.status)||saved.current===JSON.stringify(answers))return;
    const timer=setTimeout(()=>{void persist().catch(caught=>setError(caught instanceof Error?caught.message:'自动保存未完成，请重试保存。'));},1000);
    return()=>clearTimeout(timer);
  },[answers,current,persist]);
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{if(currentRef.current&&saved.current!==JSON.stringify(answersRef.current)){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);
  const activeId=current?.id,activeStatus=current?.status;
  useEffect(()=>{
    if(!activeId||activeStatus!=='analyzing')return;
    let stopped=false;const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{try{const value=await request<{item:AssessmentRecord}>(`${endpoint}?id=${encodeURIComponent(activeId)}`,undefined,controller.signal);if(!stopped){receive(value.item);if(value.item.status!=='analyzing'){notifyAssessmentActivity();return;}}}catch(caught){if(!stopped)setError(caught instanceof Error?caught.message:'状态暂时无法刷新，分析可能仍在继续。');}if(!stopped)timer=setTimeout(poll,2500);};
    timer=setTimeout(poll,1500);const wake=()=>{clearTimeout(timer);void poll();};window.addEventListener(ASSESSMENT_ACTIVITY_EVENT,wake);
    return()=>{stopped=true;controller.abort();clearTimeout(timer);window.removeEventListener(ASSESSMENT_ACTIVITY_EVENT,wake);};
  },[activeId,activeStatus,receive]);
  const act=async(operation:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setNotice('');try{await operation();}catch(caught){setError(caught instanceof Error?caught.message:'操作暂未完成。');}finally{setBusy(false);}};
  const begin=()=>act(async()=>{const value=await request<{item:AssessmentRecord}>(endpoint,{action:'save',id:crypto.randomUUID(),expectedVersion:0,answers:emptyAnswers()});receive(value.item);setStep(0);setHistory(h=>({...h,activeId:value.item.id}));});
  const supplement=()=>act(async()=>{
    if(currentRef.current?.status!=='completed')return;
    const refreshReport=!!currentRef.current.report&&currentRef.current.report.profile?.analysisVersion!==3;
    const source=currentRef.current.answers,list=await readHistory(1);
    if(list.activeId){await open(list.activeId);setNotice('你已有未完成的测评，已为你打开。');return;}
    const value=await request<{item:AssessmentRecord}>(endpoint,{action:'save',id:crypto.randomUUID(),expectedVersion:0,answers:currentAnswers(source)});
    const completeChoiceVersion=requiresInterview(source.instrumentVersion)||[PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,PREVIOUS_FULL_ASSESSMENT_VERSION,PREVIOUS_WORDING_ASSESSMENT_VERSION].includes(source.instrumentVersion);
    receive(value.item);setStep(completeChoiceVersion?(refreshReport?5:4):1);setHistory(h=>({...h,activeId:value.item.id}));setNotice(source.instrumentVersion===PREVIOUS_ASSESSMENT_VERSION?'已保留原来的 24 道选择及全部访谈作答，请补答新增的 12 题。原报告仍保留。':completeChoiceVersion?'已保留全部作答，可以继续补充或核对后生成报告。原报告仍保留。':'已保留旧版选择与访谈作答，请完成新版行为题。原报告仍保留在测评记录中。');
  });
  const goStep=(index:number,animate=true)=>{if(index===step)return;const update=()=>{setStep(index);heading.current?.focus();};if(!animate){update();return;}transitionContent({kind:'tab',direction:index>=step?1:-1,update,region:()=>formRef.current,enabled:motion.enabled&&motion.getInputMode()==='pointer',reducedMotion:motion.reducedMotion});};
  const openFromHistory=(id:string,source:HTMLElement)=>{const animate=motion.enabled&&motion.getInputMode()==='pointer';return act(async()=>{const result=await request<{item:AssessmentRecord}>(`${endpoint}?id=${encodeURIComponent(id)}`);transitionContent({kind:'detail',direction:1,source,title:source.querySelector('strong'),region:()=>workspaceRef.current,targetTitle:()=>workspaceRef.current?.querySelector('h2')??null,enabled:animate,reducedMotion:motion.reducedMotion,update:()=>{resume(result.item);}});});};
  const goHistory=()=>{const animate=motion.enabled&&motion.getInputMode()==='pointer';return act(async()=>{await persist();transitionContent({kind:'detail',direction:-1,region:()=>workspaceRef.current,enabled:animate,reducedMotion:motion.reducedMotion,update:()=>{setCurrent(null);currentRef.current=null;}});await readHistory(1);setPage(1);window.history.replaceState(null,'','/profile/assessment');});};
  const analyze=()=>act(async()=>{parseAnswers(answersRef.current,true);const item=await persist();const result=await request<{item:AssessmentRecord}>(endpoint,{action:'analyze',consent,id:item.id,expectedVersion:item.version});receive(result.item);notifyAssessmentActivity();});
  const exportPrompt=()=>act(async()=>{const item=await persist();await downloadAssessmentPrompt(item.id);setNotice('作答与分析提示词已导出，可将文件上传给其他 AI。');});
  async function cancel() {
    if (!cancelTarget || busy) return;
    setBusy(true); setCancelError('');
    try {
      const latest = currentRef.current?.id === cancelTarget.id ? currentRef.current : cancelTarget;
      const {item} = await request<{item:AssessmentRecord}>(endpoint,{action:'cancel',id:latest.id,expectedVersion:latest.version});
      receive(item); setStep(5); setNotice('分析已取消，作答已保留。'); setCancelTarget(null); notifyAssessmentActivity();
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : '取消分析未完成。');
    } finally { setBusy(false); }
  }
  const sendQuestion=(parentId:string,kind:'main'|'followup')=>act(async()=>{setFailedQuestion(null);const item=await persist();try{const result=await request<{item:AssessmentRecord}>(endpoint,{action:kind==='main'?'question':'followup',consent:interviewConsent.current===item.id,parentId,id:item.id,expectedVersion:item.version});receive(result.item);}catch(error){setFailedQuestion({parentId,kind});throw error;}});
  const askQuestion=async(parentId:string,kind:'main'|'followup')=>{
    if(interviewConsent.current!==current?.id){setPendingQuestion({parentId,kind});return;}
    await sendQuestion(parentId,kind);
  };
  async function restartInterview(){
    if(busy)return;
    setBusy(true);setRestartError('');setError('');setFailedQuestion(null);
    try{
      const savedItem=await persist();
      const {item}=await request<{item:AssessmentRecord}>(endpoint,{action:'regenerate',id:savedItem.id,expectedVersion:savedItem.version,consent:true});
      receive(item);
      interviewConsent.current=item.id;
      setInterviewRound(item.version);
      setStep(4);
      setConfirmRestart(false);
      setNotice('已按最新选择生成第一题，请重新作答。');
    }catch(cause){
      setRestartError(cause instanceof Error?cause.message:'重新生成未完成，请稍后重试。');
    }finally{setBusy(false);}
  }
  const upgrade=()=>act(async()=>{const item=await persist();const result=await request<{item:AssessmentRecord}>(endpoint,{action:'upgrade',id:item.id,expectedVersion:item.version});receive(result.item);setStep(1);setNotice('已切换新版行为题。旧版选择与开放访谈作答均已保留。');});
  const remove=async()=>{if(!deleteTarget||busy)return;setBusy(true);setDeleteError('');try{await request(endpoint,{action:'delete',id:deleteTarget.id,expectedVersion:deleteTarget.version});if(current?.id===deleteTarget.id){setCurrent(null);currentRef.current=null;}setDeleteTarget(null);await readHistory(1);setPage(1);notifyAssessmentActivity();}catch(caught){setDeleteError(caught instanceof Error?caught.message:'删除失败。');}finally{setBusy(false);}};
  const questions=questionsFor(answers),topics=narrativeQuestionsFor(answers),legacy=!requiresInterview(answers.instrumentVersion);
  const randomForm=isRandomForm(answers.instrumentVersion);
  const interviewComplete=topics.every(q=>answeredTopic(answers,q.id));
  const min=20;
  const questionsPerStep=questions.length/3;
  const answered=questions.filter(q=>answers.ratings[q.id]!==undefined).length;
  const stepComplete=(index:number)=>{
    if(index===0)return answered>0;
    if(index===4)return interviewComplete;
    if(index===5)return false;
    return questions.slice((index-1)*questionsPerStep,index*questionsPerStep).every(q=>answers.ratings[q.id]!==undefined);
  };
  const dirty=current&&savedSnapshot!==JSON.stringify(answers);
  const updateContext=(value:string)=>{setAnswers(a=>({...a,context:value}));setError('');};
  let incomplete='';if(step===5){try{parseAnswers(answers,true);}catch(caught){incomplete=caught instanceof Error?caught.message:'请完成作答。';}}

  const gap=nextGap(answers);
  const locateGap=()=>{resumeTarget.current=gap.question;goStep(gap.step,false);};
  const gapLink=<Button onClick={locateGap}>{gap.question?'补答第 '+gap.question+' 题':'回到未完成的访谈'}</Button>;
  return <div className="assessment-workspace" ref={workspaceRef} data-motion-scope="assessment" data-motion-region="detail">
    {loading?<p role="status">正在读取你的测评…</p>:<>
      {error&&<InlineNotice tone="error" title="操作未完成">{error}{!current&&<Button onClick={()=>void load()}>重新加载</Button>}{failedQuestion?<Button disabled={busy||saving} onClick={()=>void askQuestion(failedQuestion.parentId,failedQuestion.kind)}>重试提问</Button>:current&&dirty&&['draft','failed'].includes(current.status)&&<Button disabled={busy||saving} onClick={()=>void act(async()=>{await persist();})}>重试保存</Button>}</InlineNotice>}
      {!current?<>
        <section className="assessment-records">
          <header>
            <h2>我的测评记录</h2>
            {!history.activeId
              ? <Button disabled={busy} variant="primary" onClick={begin}>开始测评</Button>
              : !history.items.some(item=>item.id===history.activeId)&&
                <Button disabled={busy} variant="primary" onClick={()=>void act(()=>open(history.activeId!))}>继续测评</Button>}
          </header>
          <div data-motion-region="page">
            {!history.items.length?<p>暂无测评记录。</p>:<div className="assessment-history">
              {history.items.map(item=><article key={item.id}>
                <div>
                  <strong>{statusLabels[item.status]}</strong>
                  <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
                </div>
                <div className="assessment-actions">
                  <Button size="small" variant={item.id===history.activeId?'primary':'secondary'} disabled={busy} onClick={event=>void openFromHistory(item.id,event.currentTarget.closest('article')??event.currentTarget)}>
                    {item.status==='completed'?'查看报告':item.status==='analyzing'?'查看进度':'继续测评'}
                  </Button>
                  <Button variant="quiet" size="small" disabled={busy||item.status==='analyzing'} icon={<Trash2 size={16}/>} onClick={()=>{setDeleteTarget(item);setDeleteError('');}}>删除</Button>
                </div>
              </article>)}
            </div>}
          </div>
          {history.total>20&&<Pagination label="测评历史分页" summary={<>共 {history.total} 份</>} total={history.total} page={page} pageCount={Math.ceil(history.total/20)} disabled={busy} onPageChange={next=>act(async()=>{if(next===page)return;await readHistory(next);setPage(next);})}/>}
        </section>
      </>:<>
        <div className="assessment-toolbar"><Button variant="quiet" disabled={busy||saving} icon={<ArrowLeft size={16}/>} onClick={goHistory}>测评记录</Button><span role="status">{saving?'正在保存…':dirty?'有未保存的作答':notice||`最近保存：${date(current.updatedAt)}`}</span><Button title="导出作答与分析提示词" aria-label="导出作答与分析提示词" disabled={busy||saving} icon={<Download size={16}/>} onClick={exportPrompt}><span>导出作答<span className="assessment-export-detail">与分析提示词</span></span></Button>{['draft','failed'].includes(current.status)&&<Button variant="primary" disabled={busy||saving} icon={<Save size={16}/>} onClick={()=>void act(async()=>{await persist();})}>保存作答</Button>}{current.status==='completed'&&<Button className="assessment-supplement" disabled={busy} onClick={supplement}>{current.report&&current.report.profile?.analysisVersion!==3?'用原作答生成新版报告':'补充作答再分析'}</Button>}</div>
        {current.status==='completed'?<AssessmentReport item={current}/>:current.status==='analyzing'?<section className="assessment-running"><SectionHeader title="正在撰写你的个人测评报告" description="报告生成可能需要十几分钟。"/><Button disabled={busy} variant="danger" onClick={()=>{setCancelError('');setCancelTarget(current);}}>取消分析</Button></section>:<>
          {current.error&&<InlineNotice tone="warning">{current.error}</InlineNotice>}
          {legacy&&answers.instrumentVersion!==PREVIOUS_INTERVIEW_ASSESSMENT_VERSION&&<InlineNotice tone="info" title="题目有更新"><Button disabled={busy||saving} onClick={upgrade}>{answers.instrumentVersion===PREVIOUS_ASSESSMENT_VERSION?'补充 12 题':[PREVIOUS_FULL_ASSESSMENT_VERSION,PREVIOUS_WORDING_ASSESSMENT_VERSION].includes(answers.instrumentVersion)?'换用新版题目':'改用新版行为题'}</Button></InlineNotice>}
          <Tabs className="assessment-steps" label="测评步骤" value={String(step)} onValueChange={value=>goStep(Number(value),false)}>
            {steps.map((label,index)=>{
              const done=index!==step&&stepComplete(index);
              return <Tab key={label} value={String(index)} aria-label={`第${index+1}步 ${label}${done?' 已完成':''}`}>
                <span className="assessment-step-number" aria-hidden="true">{done?<Check size={14}/>:index+1}</span>
                {label}
              </Tab>;
            })}
          </Tabs>
          <div tabIndex={-1} ref={heading} className="assessment-step-heading">
            <div className="assessment-step-copy">
              <h2>{steps[step]}</h2>
              <p>行为题已答 {answered}/{questions.length}</p>
            </div>
            {step>=4&&answered===questions.length&&hasInterview(answers)&&
              <Button disabled={busy} icon={<RefreshCw size={16}/>} onClick={()=>{setRestartError('');setConfirmRestart(true);}}>重新生成访谈题</Button>}
          </div>
          <fieldset ref={formRef} className="assessment-form" data-motion-region="tab" disabled={busy}>
            {step===0&&<><AssessmentIntroduction randomForm={randomForm}/><Field label="你目前的工作或希望探索的方向" helper="选填，也可以写下你希望这份测评帮你弄清的问题。"><textarea maxLength={500} rows={4} value={answers.context} onChange={event=>updateContext(event.target.value)}/></Field></>}
            {step>=1&&step<=3&&<><p id="assessment-behavior-guide">{(!legacy||answers.instrumentVersion===PREVIOUS_INTERVIEW_ASSESSMENT_VERSION)?questions[(step-1)*questionsPerStep]?.instruction:answers.instrumentVersion===LEGACY_ASSESSMENT_VERSION?'请根据近三个月的实际情况作答。':step===3?'每题只看近三个月里最近三次类似经历，选择实际发生的次数。':'回想近三个月里最近一次类似经历，选最接近当时做法的一项。'}</p>{questions.slice((step-1)*questionsPerStep,step*questionsPerStep).map((q,index)=><fieldset className="assessment-question" tabIndex={-1} data-number={(step-1)*questionsPerStep+index+1} key={q.id} aria-describedby="assessment-behavior-guide"><legend>{(step-1)*questionsPerStep+index+1}. {q.text}</legend><div className="assessment-options" data-kind={q.kind}><RadioGroup name={q.id} aria-label={q.text} variant="cards" value={String(answers.ratings[q.id] ?? "")} options={orderedBehaviorOptions(q,current.id).map(option=>({value:String(option.value),label:option.label}))} onValueChange={value=>{setAnswers(a=>answerBehaviorQuestion(a,q.id,Number(value)));setError('');}}/></div></fieldset>)}</>}
            {step===4&&randomForm&&answered<questions.length?<p>请先答完本次 36 道情境题。已答 {answered} 道，答完后会根据你的选择开始访谈。{gapLink}</p>:step===4&&<AssessmentInterview key={interviewRound} answers={answers} busy={busy} onQuestion={askQuestion} onChange={value=>{setAnswers(value);setError('');}}/>}
            {step===5&&<><p>行为题 {answered}/{questions.length}；开放主题 {topics.filter(q=>answers[q.id].trim().length>=min||(legacy&&answers[q.id]==='暂不回答')).length}/{topics.length}；追问已答 {answers.followUps.filter(q=>q.answer.trim().length>=min||(legacy&&q.answer==='暂不回答')).length}{legacy?`/${answers.followUps.length}`:`/${maxFollowUpsFor(answers)}`}。</p>{incomplete&&<InlineNotice tone="warning">{incomplete}{gapLink}</InlineNotice>}<Checkbox className="assessment-consent" checked={consent} onCheckedChange={setConsent} label="我已核对作答，同意将本次完整问答发送给 DeepSeek Flash 模型生成个人测评报告。"/></>}
          </fieldset>
          <div className="assessment-actions assessment-step-actions"><Button variant="quiet" disabled={busy||step===0} onClick={()=>goStep(step-1)}>上一步</Button>{step<5?<Button disabled={busy||(step===4&&!legacy&&!interviewComplete)} variant="primary" onClick={()=>void act(async()=>{await persist();goStep(step+1);})}>保存并继续</Button>:<Button disabled={busy||!!incomplete||!consent} loading={busy} variant="primary" onClick={analyze}>生成个人测评报告</Button>}</div>
        </>}
      </>}
    </>}
    <ConfirmDialog open={confirmRestart} busy={busy} tone="info" title="重新生成全部访谈题？"
      description="行为题作答会保留。DeepSeek Flash 将根据最新选择和已填背景生成第一题。生成成功后，原访谈问答会归档，不再用于本次报告。你需要从第一个主题重新作答，后续问题会根据新回答逐题生成。"
      error={restartError} confirmLabel={busy?'生成中…':'重新生成'} onCancel={()=>setConfirmRestart(false)} onConfirm={()=>void restartInterview()}/>
    <ConfirmDialog open={!!pendingQuestion} tone="info" title="开始 AI 访谈？" description={interviewConsentText}
      confirmLabel="同意并继续" onCancel={()=>setPendingQuestion(null)} onConfirm={()=>{
        if(!pendingQuestion||!current)return;
        interviewConsent.current=current.id;setPendingQuestion(null);
        void sendQuestion(pendingQuestion.parentId,pendingQuestion.kind);
      }}/>
    <ConfirmDialog open={!!deleteTarget} busy={busy} title="删除这份测评？" description="将删除这份测评的作答和报告，无法恢复。" error={deleteError} onCancel={()=>setDeleteTarget(null)} onConfirm={()=>void remove()}/>
    <ConfirmDialog open={!!cancelTarget} busy={busy} title="取消本次报告分析？" description="本次分析将停止。"
      error={cancelError} confirmLabel="确认取消分析" onCancel={()=>setCancelTarget(null)} onConfirm={()=>void cancel()}/>
  </div>;
}
