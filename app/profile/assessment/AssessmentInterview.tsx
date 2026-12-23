'use client';
import {VoiceAnswer} from './VoiceAnswer';
import {useState} from 'react';
import {answeredTopic,requiresInterview,isRandomForm,maxTopicFollowUpsFor,maxAnswerCharactersFor,narrativeQuestionsFor,maxFollowUpsFor,REFLECTIONS,type AssessmentAnswers} from '../../../lib/assessment/contracts';
import {Button} from '../../components/ui/Button';
import {Field} from '../../components/ui/Field';

export function AssessmentInterview({answers,busy,onChange,onQuestion}:{answers:AssessmentAnswers;busy:boolean;onChange:(answers:AssessmentAnswers)=>void;onQuestion:(id:string,kind:'main'|'followup')=>Promise<void>}){
  const topics=narrativeQuestionsFor(answers),required=requiresInterview(answers.instrumentVersion),topicLimit=maxTopicFollowUpsFor(answers),answerLimit=maxAnswerCharactersFor(answers);
  const min=20;
  const [index,setIndex]=useState(()=>Math.max(0,topics.findIndex(q=>!answeredTopic(answers,q.id))));
  const topic=topics[index],followUps=answers.followUps.filter(q=>q.parentId===topic.id);
  const updateMain=(value:string)=>onChange({...answers,[topic.id]:value});
  const updateFollowUp=(id:string,value:string)=>onChange({...answers,followUps:answers.followUps.map(f=>f.id===id?{...f,answer:value}:f)});
  const question=answers.questionTexts[topic.id]||(answers[topic.id]?topic.text:'');
  const answered=(value:string)=>value.trim().length>=min||(!required&&value==='暂不回答');
  const ready=answered(answers[topic.id])&&followUps.every(q=>answered(q.answer));
  const capped=followUps.length>=topicLimit||answers.followUps.length>=maxFollowUpsFor(answers);
  const complete=answeredTopic(answers,topic.id);
  const next=async()=>{const target=topics[index+1];if(!target||!complete)return;setIndex(index+1);if(!answers.questionTexts[target.id]&&!answers[target.id])await onQuestion(target.id,'main');};
  return <section className="assessment-interview" aria-label="开放访谈">
    <header className="assessment-topic">
      <span className="assessment-topic-count">主题 {index+1}/{topics.length}</span>
      <h3 className="assessment-interview-title">{topic.title}</h3>
      <span className="assessment-topic-progress">追问已答 {followUps.filter(q=>answered(q.answer)).length}/{topicLimit}</span>
    </header>
    {!question?<div className="assessment-actions"><Button disabled={busy} loading={busy} onClick={()=>void onQuestion(topic.id,'main')}>开始这个主题</Button>{!isRandomForm(answers.instrumentVersion)&&<Button disabled={busy} onClick={()=>onChange({...answers,questionTexts:{...answers.questionTexts,[topic.id]:topic.text}})}>使用基础问题</Button>}</div>:<>
      <Field required={required} label={question} helper={<div className="assessment-answer-tools"><span>20 至 {answerLimit} 字</span><VoiceAnswer key={topic.id} value={answers[topic.id]} limit={answerLimit} onApply={updateMain}/></div>}><textarea rows={7} minLength={required?min:undefined} maxLength={answerLimit} value={answers[topic.id]} onChange={e=>updateMain(e.target.value)}/></Field>
      {!required&&REFLECTIONS.some(q=>q.id===topic.id)&&<div className="assessment-actions"><Button disabled={busy} onClick={()=>onChange({...answers,[topic.id]:'暂不回答'})}>这个主题暂不回答</Button></div>}
      {followUps.map((q,i)=><div className="assessment-followup" key={q.id}><Field required={required} label={`追问 ${i+1}：${q.question}`} helper={<div className="assessment-answer-tools"><span>{required?`20 至 ${answerLimit} 字`:'可暂不展开'}</span><VoiceAnswer value={q.answer} limit={answerLimit} onApply={text=>updateFollowUp(q.id,text)}/></div>}><textarea rows={5} minLength={required?min:undefined} maxLength={answerLimit} value={q.answer} onChange={e=>updateFollowUp(q.id,e.target.value)}/></Field>
        {!required&&<Button disabled={busy} onClick={()=>onChange({...answers,followUps:answers.followUps.map(f=>f.id===q.id?{...f,answer:'暂不回答'}:f)})}>这次追问暂不回答</Button>}</div>)}
      {capped&&<p role="status">{complete?(index<topics.length-1?'本主题已完成，可以进入下一个主题。':'本主题已完成，可以核对全部作答并生成报告。'):`本主题已生成 ${topicLimit} 个追问，请答完后继续。`}</p>}
    </>}
    <div className="assessment-actions assessment-topic-actions">
      <Button variant="quiet" disabled={busy||index===0} onClick={()=>setIndex(index-1)}>上一主题</Button>
      {question&&<Button variant={capped?"secondary":"primary"} disabled={busy||!ready||capped||answers[topic.id]==='暂不回答'} loading={busy} onClick={()=>void onQuestion(topic.id,'followup')}>围绕回答继续追问</Button>}
      {index<topics.length-1&&<Button disabled={busy||!complete} variant={complete?"primary":"secondary"} onClick={()=>void next()}>下一主题</Button>}
    </div>
  </section>;
}
