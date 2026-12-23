import {POTENTIAL_DIMENSIONS,type AssessmentProfile} from '../assessment/profile';
import {DomainError} from './httpErrors';

export type DimensionAnswerSource={id:string;question:string;answer:string;kind:string};

const groundedWriting=`你是资深人才发展顾问。请用第二人称“你”为受测者撰写《个人测评报告》的八项能力评语。分数、证据性质（basis）与核对依据已经确定，不得重新打分或篡改事实。

【核心要求：句句对得上本人真实作答】
1. 每项必须对照输入里的「原稿」与「已核对依据（含原题、本人作答、摘要）」撰写，把判断和发展建议落在受测者真实展现的做法和取舍上，不要写脱离本人答卷的空泛套话。
2. 【强制反事实自检（红线）】动笔和定稿前逐句核对「本人作答」：凡受测者已经明确选择或实际做过的做法（例如：已选“把想到的新点子单独记下”、已选“先减少非核心投入保留重点”、已在访谈中写过主动找业务核对或梳理流程），严禁说成“你没有这样做”“容易只留在印象中”“容易继续加大投入”，更严禁建议对方去补做他已经选过或做过的事！应先如实肯定其已有做法的意图和价值，再指出下一阶段真正值得延伸或验证的进阶动作。
3. 允许用自然简洁的话点出本人实际展现的具体做法特征（例如“面对容易忘收尾的任务会先把新点子记下留待后续”“遇到消耗时会先收缩非核心投入”），但不背题号、不照抄原话长句、不用“你提到／你曾说／在回答中”等机械引述开头，也不列审计式依据清单。
4. 严格区分 basis：
   - action：依据真实行动，说明该维度的长处如何发挥、适用条件及进一步跃升的关键做法；
   - proposal：客观肯定清晰思路的价值，点明需要在真实任务中试跑检验的环节，不把设想写成已落地成果，也不无故贬低已有思路；
   - preference：仅依据「本人作答」中实际选中的做法说明其优先倾向与适用场景，指出还需在真实任务中验证的部分；严禁因偏好参考分较低就推断能力不足，更严禁编造与所选做法相反的毛病。
5. 语言专业、平和、有洞察，每项写一个完整自然段（约 120—240 字），八项各有侧重、避免套用相同句式；不出现维度英文名、题号、分值、内部标签、“不是……而是……”刻意对照句式，也不要堆砌“前置、闭环、抓手、赋能、拉齐”等生硬黑话。

仅返回 JSON 对象 {"dimensions":[{"id":"输入编号","judgment":"该项完整自然段评语"}]}，按输入顺序写齐八项。`;

type Generate=(instruction:string,input:string)=>Promise<{content:string;complete:boolean}>;
function invalid():never{
  throw new DomainError({code:'ASSESSMENT_PROFILE_INVALID',status:502,reasonCode:'assessment_profile_invalid',publicMessage:'八维评语未完整生成，作答已保留。请重新生成，无需重新答题。'});
}

/** Single grounded writing pass: keeps scores/evidence server-owned while passing verified answer context to prevent hallucinations and contradictions. */
export async function writeDimensionComments(
  profile:AssessmentProfile,
  generate:Generate,
  sources?:readonly DimensionAnswerSource[],
):Promise<AssessmentProfile>{
  const {dimensions}=profile;
  const sourceMap=new Map((sources??[]).map(s=>[s.id,s] as const));
  const labels=dimensions.map(d=>POTENTIAL_DIMENSIONS.find(x=>x.id===d.id)!.label);
  const payload={
    dimensions:dimensions.map(({id,score,judgment,development,evidence,basis},i)=>({
      id,
      label:labels[i],
      score,
      basis:basis??'action',
      原稿:development?`${judgment}\n${development}`:judgment,
      已核对依据:evidence.map(e=>{
        const src=sourceMap.get(e.answerId);
        return src
          ?{摘要:e.observation,原题:src.question,本人作答:src.answer}
          :{摘要:e.observation};
      }),
    })),
  };
  const reply=await generate(groundedWriting,JSON.stringify(payload));
  if(!reply.complete)invalid();
  let parsed:unknown;
  try{parsed=JSON.parse(reply.content.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{invalid();}
  if(!parsed||typeof parsed!=='object'||!('dimensions' in parsed)||!Array.isArray(parsed.dimensions)
    ||parsed.dimensions.length!==dimensions.length)invalid();
  const written=parsed.dimensions.map((row,index)=>{
    if(!row||typeof row!=='object'||Array.isArray(row))invalid();
    const record=row as Record<string,unknown>;
    if(record.id!==dimensions[index].id||Object.keys(record).length!==2)invalid();
    if(typeof record.judgment!=='string'||!record.judgment.trim()||record.judgment.length>1800)invalid();
    return record.judgment.trim();
  });
  return {...profile,dimensions:dimensions.map(({id,score,evidence,basis},i)=>({
    id,score,evidence,...(basis!==undefined?{basis}:{}),judgment:written[i],
  }))};
}
