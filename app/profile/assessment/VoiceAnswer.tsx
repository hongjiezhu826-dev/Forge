'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic} from 'lucide-react';
import {Button} from '../../components/ui/Button';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {ModalShell} from '../../components/ui/Dialog';

type Recognition={
  lang:string;continuous:boolean;interimResults:boolean;
  onresult:(event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void;
  onerror:(event:{error:string})=>void;
  onend:()=>void;
  start:()=>void;stop:()=>void;abort:()=>void;
};
type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
type Props={value:string;limit:number;onApply:(text:string)=>void};

export function VoiceAnswer(props:Props){
  const [open,setOpen]=useState(false);
  return <>
    <Button size="small" variant="quiet" icon={<Mic size={16}/>} onClick={()=>setOpen(true)}>语音输入</Button>
    {open&&<VoiceEditor {...props} close={()=>setOpen(false)}/>}
  </>;
}

function VoiceEditor({value,limit,onApply,close}:Props&{close:()=>void}){
  const browser=window as SpeechWindow;
  const Speech=browser.SpeechRecognition??browser.webkitSpeechRecognition;
  const active=useRef<Recognition|null>(null);
  const [stage,setStage]=useState<'idle'|'listening'|'stopping'|'review'>('idle');
  const [text,setText]=useState(''),[error,setError]=useState('');
  const combined=[value.trimEnd(),text.trim()].filter(Boolean).join('\n');
  useEffect(()=>()=>{const speech=active.current;active.current=null;speech?.abort();},[]);
  function start(){
    if(!Speech||active.current)return;
    setError('');
    const speech=new Speech();
    speech.lang='zh-CN';speech.continuous=true;speech.interimResults=false;
    const prefix=text;
    let spoken='';
    active.current=speech;
    speech.onresult=({results})=>{
      if(active.current!==speech)return;
      spoken=Array.from(results,r=>r[0].transcript).join('');
      setText(prefix+spoken);
    };
    speech.onerror=event=>{
      if(active.current!==speech)return;
      active.current=null;
      setError(event.error==='not-allowed'||event.error==='service-not-allowed'?'未获麦克风或语音服务权限。请检查浏览器设置，或返回文字作答。':'本次语音识别未完成，可以重试或返回文字作答。');
      setStage('review');
    };
    speech.onend=()=>{
      if(active.current!==speech)return;
      active.current=null;
      if(!spoken.trim())setError('没有听清，请重试或返回文字作答。');
      setStage('review');
    };
    try{speech.start();setStage('listening');}
    catch(reason){active.current=null;setError(reason instanceof Error?reason.message:'语音输入无法启动，请使用文字作答。');}
  }
  const listening=stage==='listening'||stage==='stopping';
  return <ModalShell open size="md" title="语音输入" className="assessment-dictation" onClose={close}
    secondary={<Button onClick={close}>{Speech?'放弃并返回':'返回文字作答'}</Button>}
    primary={Speech&&<Button variant="primary" disabled={listening||!text.trim()||combined.length>limit}
      onClick={()=>{onApply(combined);close();}}>确认追加到回答</Button>}>
    {Speech?<><p>点击开始后，浏览器的语音服务可能会在线处理声音。Forge 不接收录音，只有确认后的文字会写入当前回答。</p>
      {listening?<Button disabled={stage==='stopping'} onClick={()=>{setStage('stopping');active.current!.stop();}}>{stage==='stopping'?'正在结束…':'停止录音'}</Button>:
        <Button onClick={start}>{text?'继续口述':'开始录音'}</Button>}
      <p role="status">{listening?'正在听，请用普通话讲述。':'确认前可修改转写内容。'}</p>
      <Field label="转写内容" helper={'追加后 '+combined.length+' / '+limit+' 字'} error={combined.length>limit?'超过本题字数上限，请精简后再确认。':undefined}>
        <textarea rows={5} value={text} readOnly={listening} onChange={e=>setText(e.target.value)}/>
      </Field>
      {error&&<InlineNotice tone="error">{error}</InlineNotice>}</>:
      <p>当前浏览器不支持语音识别。可使用系统输入法的语音键，在回答框内输入文字。</p>}
  </ModalShell>;
}
