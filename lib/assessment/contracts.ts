import {reportNarrative} from './reportPresentation';
import { DEEPSEEK_MODEL } from "../ai/longContext.mjs";
import {BEHAVIOR_QUESTIONS,BEHAVIOR_QUESTIONS_V2,BEHAVIOR_QUESTIONS_V3,BEHAVIOR_QUESTIONS_V4,type BehaviorQuestion} from './behaviorQuestions';
import {drawScenarioIds,drawnScenarios,drawnScenariosV7,drawnScenariosV8,parseScenarioIds} from './scenarioPool';
import {excessiveEnglish,validateAssessmentProfile,type AssessmentProfile} from './profile';
export const LEGACY_ASSESSMENT_VERSION = 'personal-talent/v1';
export const PREVIOUS_ASSESSMENT_VERSION = 'personal-talent/v2';
export const PREVIOUS_FULL_ASSESSMENT_VERSION = 'personal-talent/v3';
export const PREVIOUS_WORDING_ASSESSMENT_VERSION = 'personal-talent/v4';
export const PREVIOUS_INTERVIEW_ASSESSMENT_VERSION = 'personal-talent/v5';
export const FIXED_FORM_VERSION = 'personal-talent/v6';
const PREVIOUS_RANDOM_FORM_VERSION = 'personal-talent/v7';
export const PREVIOUS_V8_FORM_VERSION = 'personal-talent/v8';
export const ASSESSMENT_VERSION = 'personal-talent/v9';
export const isRandomForm=(version:string)=>version===PREVIOUS_RANDOM_FORM_VERSION||version===PREVIOUS_V8_FORM_VERSION||version===ASSESSMENT_VERSION;
export const requiresInterview=(version:string)=>version===FIXED_FORM_VERSION||isRandomForm(version);
const BEHAVIOR_VERSIONS:readonly string[]=[PREVIOUS_ASSESSMENT_VERSION,PREVIOUS_FULL_ASSESSMENT_VERSION,PREVIOUS_WORDING_ASSESSMENT_VERSION,PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,FIXED_FORM_VERSION,PREVIOUS_RANDOM_FORM_VERSION,PREVIOUS_V8_FORM_VERSION,ASSESSMENT_VERSION];
export const ASSESSMENT_MODEL = DEEPSEEK_MODEL;
export const DIMENSIONS = [
  {id: 'exploration', label: '认知探索', description: '拆解陌生问题，主动寻找不同解释。'},
  {id: 'reflection', label: '反馈与自我认知', description: '理解自己的局限，并用反馈修正判断。'},
  {id: 'transfer', label: '学习迁移', description: '从经验提炼方法，在新情境中检验。'},
  {id: 'adaptation', label: '变革适应', description: '面对不确定性，调整路径并控制试验风险。'},
  {id: 'collaboration', label: '协作学习', description: '理解不同视角，借助他人经验共同解决问题。'},
  {id: 'persistence', label: '持续投入', description: '持续练习、复盘和推进，同时识别停止条件。'},
] as const;
export type DimensionId = typeof DIMENSIONS[number]['id'];
export type LegacyQuestion = {id: string; dimension: DimensionId; text: string; reverse?: boolean};
export const LEGACY_QUESTIONS: readonly LegacyQuestion[] = [
  {id:'q01',dimension:'exploration',text:'遇到陌生问题时，我先区分已知事实、假设和需要验证的信息。'},
  {id:'q02',dimension:'exploration',text:'对一个看似合理的解释，我会主动找一个可能推翻它的例子。'},
  {id:'q03',dimension:'exploration',text:'我会把其他领域的方法与当前问题联系起来，并检查两者的差异。'},
  {id:'q04',dimension:'exploration',text:'只要找到第一个说得通的解释，我通常就不再比较其他解释。',reverse:true},
  {id:'q05',dimension:'reflection',text:'我会向了解具体情况的人询问自己的做法有哪些不足。'},
  {id:'q06',dimension:'reflection',text:'收到与预期不同的反馈后，我会用事实核对，并调整具体行为。'},
  {id:'q07',dimension:'reflection',text:'复盘时，我能区分自己的贡献、他人的帮助和环境带来的影响。'},
  {id:'q08',dimension:'reflection',text:'听到负面反馈时，我通常先解释原因，很少追问对方看到的事实。',reverse:true},
  {id:'q09',dimension:'transfer',text:'完成一项陌生任务后，我会总结哪些做法有效，以及适用条件。'},
  {id:'q10',dimension:'transfer',text:'把经验用到新任务之前，我会检查前提是否仍然成立。'},
  {id:'q11',dimension:'transfer',text:'学习新方法后，我会安排实际尝试，并根据结果修正用法。'},
  {id:'q12',dimension:'transfer',text:'过去奏效的方法，我通常会直接用于新问题，不再验证适用条件。',reverse:true},
  {id:'q13',dimension:'adaptation',text:'当目标或条件发生变化时，我会重新安排优先级和下一步行动。'},
  {id:'q14',dimension:'adaptation',text:'信息不足时，我会设计小范围、可回退的尝试来减少不确定性。'},
  {id:'q15',dimension:'adaptation',text:'尝试新做法前，我会明确风险边界和停止条件。'},
  {id:'q16',dimension:'adaptation',text:'面对变化，我常等到信息完全清楚后才采取任何行动。',reverse:true},
  {id:'q17',dimension:'collaboration',text:'与人意见不同时，我会先确认对方的目标、约束和依据。'},
  {id:'q18',dimension:'collaboration',text:'我会向经历过类似问题的人请教，并核对经验是否适合当前情境。'},
  {id:'q19',dimension:'collaboration',text:'合作后，我会了解自己的沟通方式对他人推进工作有什么影响。'},
  {id:'q20',dimension:'collaboration',text:'遇到不同意见时，我往往先认定对方不了解情况。',reverse:true},
  {id:'q21',dimension:'persistence',text:'对需要长期学习的事情，我会安排可持续的练习并记录变化。'},
  {id:'q22',dimension:'persistence',text:'遇到挫折时，我会先分析障碍，再决定调整方法、求助或暂停。'},
  {id:'q23',dimension:'persistence',text:'即使短期看不到成果，我也会按约定节点检查进展和投入是否值得。'},
  {id:'q24',dimension:'persistence',text:'开始一件新事后，只要短期没有明显进步，我通常就不再投入。',reverse:true},
];
export const RATING_OPTIONS = [
  {value:1,label:'几乎没有'}, {value:2,label:'偶尔如此'}, {value:3,label:'有时如此'},
  {value:4,label:'经常如此'}, {value:5,label:'一贯如此'}, {value:0,label:'暂无相关经历'},
] as const;
export const QUESTIONS=BEHAVIOR_QUESTIONS;
export function questionsFor(answers:Pick<AssessmentAnswers,'instrumentVersion'|'scenarioIds'>):readonly BehaviorQuestion[]{
 if(answers.instrumentVersion===ASSESSMENT_VERSION)return drawnScenarios(answers.scenarioIds!);
 if(answers.instrumentVersion===PREVIOUS_V8_FORM_VERSION)return drawnScenariosV8(answers.scenarioIds!);
 if(answers.instrumentVersion===PREVIOUS_RANDOM_FORM_VERSION)return drawnScenariosV7(answers.scenarioIds!);
 if(answers.instrumentVersion===FIXED_FORM_VERSION||answers.instrumentVersion===PREVIOUS_INTERVIEW_ASSESSMENT_VERSION)return QUESTIONS;
 if(answers.instrumentVersion===PREVIOUS_WORDING_ASSESSMENT_VERSION)return BEHAVIOR_QUESTIONS_V4;
 if(answers.instrumentVersion===PREVIOUS_FULL_ASSESSMENT_VERSION)return BEHAVIOR_QUESTIONS_V3;
 return answers.instrumentVersion===PREVIOUS_ASSESSMENT_VERSION?BEHAVIOR_QUESTIONS_V2:LEGACY_QUESTIONS.map(q=>({...q,kind:'frequency',options:RATING_OPTIONS}));
}
// Display the current form, but interpret each retained selection with the wording it answered.
export function answeredQuestionsFor(answers:AssessmentAnswers):readonly BehaviorQuestion[]{
 return questionsFor(answers).map(q=>{
  const version=answers.ratingVersions?.[q.id];
  return version?questionsFor({instrumentVersion:version}).find(original=>original.id===q.id)!:q;
 });
}
export function answerBehaviorQuestion(answers:AssessmentAnswers,id:string,value:number):AssessmentAnswers{
 const ratingVersions={...answers.ratingVersions};delete ratingVersions[id];
 const next={...answers,ratings:{...answers.ratings,[id]:value}};
 if(Object.keys(ratingVersions).length)next.ratingVersions=ratingVersions;else delete next.ratingVersions;
 return next;
}
export function currentAnswers(source:AssessmentAnswers):AssessmentAnswers {
 if(requiresInterview(source.instrumentVersion)||source.instrumentVersion===PREVIOUS_INTERVIEW_ASSESSMENT_VERSION)return {...source};
 if(BEHAVIOR_VERSIONS.includes(source.instrumentVersion)){
  const ratingVersions=Object.fromEntries(Object.keys(source.ratings).map(id=>[id,source.ratingVersions?.[id]??source.instrumentVersion]));
  return {...source,instrumentVersion:PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,ratings:{...source.ratings},...(Object.keys(ratingVersions).length?{ratingVersions}:{})};
 }
 return {...source,instrumentVersion:PREVIOUS_INTERVIEW_ASSESSMENT_VERSION,ratings:{},legacyRatings:{...source.ratings}};
}
export const SCENARIOS = [
  {id:'scenario1',title:'陌生任务与有限信息',text:'你接手一个不熟悉的改进任务，目标是两周内交出可验证的进展。资料不完整，相关同事对问题原因有不同判断。你会先问什么、验证什么？如何安排第一步，并判断是否需要换方向？'},
] as const;
export const EXPERIENCES = [
  {id:'experience1',title:'一次从陌生到掌握的经历',text:'回顾近一年一次真实的陌生任务。说明当时的约束、你具体做了什么、得到什么反馈、后来如何调整，以及结果。能验证的记录可以写在文中，无需填写他人姓名。'},
  {id:'experience2',title:'一次判断失误或方法失效的经历',text:'描述一次判断被事实推翻、或原有方法失效的经历。你何时发现问题，怎样求助或改进？后来是否把学到的东西用到另一件事？没有迁移机会也可以如实说明。'},
  {id:'learningCurve',title:'回看一段真正发生变化的过程',text:'选一件你持续做过的事，比较刚开始、遇到瓶颈、现在这三个时点。具体做法有哪些变化？哪次反馈、观察他人的经历或练习最有帮助？哪些进展也受到资源、机会或他人帮助的影响？尚未看到进步也可以如实写。'},
] as const;
export const REFLECTIONS = [
  {id:'energyGain',title:'做完之后，更有精神的事',text:'回想一件让你越做越有精神、结束后还愿意继续琢磨的事。你具体在做什么？其中哪个部分让你有满足感？它可以与工作无关。'},
  {id:'energyCost',title:'你擅长，却经常感到消耗的事',text:'有没有别人觉得你做得很好，但你完成后常感到疲惫、空掉或不想再做的事？请说说具体情境。消耗更多来自任务本身，还是节奏、关系、重复劳动或缺少选择？'},
  {id:'flow',title:'自然投入与适合你的环境',text:'回想一件没有人要求，你也愿意主动投入的事。选一次忘记时间的经历，描述当时的挑战、反馈、自主空间或合作关系。与状态不好的环境相比，哪个条件最影响你？'},
  {id:'shadow',title:'被忽略的那一面与真正的向往',text:'选一个你愿意谈的小习惯、被提醒的缺点，或让你羡慕的工作方式。它曾带来什么麻烦，也可能表达了什么需要？有没有情境让这一面发挥过作用？无需写他人姓名。'},
] as const;
export const LEGACY_NARRATIVE_QUESTIONS=[...SCENARIOS,...EXPERIENCES,...REFLECTIONS] as const;
export const NARRATIVE_QUESTIONS=[...SCENARIOS,...EXPERIENCES,
  {id:'flow',title:'能量来源、消耗与适合你的环境',text:'回想让你做完后更有精神、愿意继续投入的事，以及你虽然擅长却经常感到消耗的事。你自然愿意投入什么？挑战、反馈、自主空间、合作关系和工作节奏中，哪些条件最影响你的状态？没有类似经历也可以如实说明，并写下你目前的感受或判断。'},
] as const;
const NARRATIVE_QUESTIONS_V8=[
  {id:'scenario1',title:'接手一件不熟悉的事',text:'假如你要改进一项工作，两周后就得让大家看到进展。手头的资料不全，同事们对问题出在哪儿也有不同看法。你会从哪里着手？'},
  {id:'experience1',title:'第一次学着做一件事',text:'回想过去一年里第一次接触某项工作的情形。当时你是怎么学着做的？'},
  {id:'experience2',title:'发现事情和预想的不一样',text:'有没有哪一次，你照以往的办法做，却发现事情和预想的不一样？'},
  {id:'learningCurve',title:'从刚开始到现在的变化',text:'想一件你坚持做了挺久的事。和刚开始相比，现在你的做法有什么不同吗？'},
  {id:'flow',title:'哪些事让你投入，哪些事让你累',text:'工作或生活中，有没有一件事，做完以后你还想接着琢磨？'},
] as const;
const NARRATIVE_QUESTIONS_V9=[
  {id:'scenario1',title:'接手一件陌生难题',text:'假如公司交给你一件以前没人做过的新事，两周后要看初步进展，但资料不全、大家想法也不一致，你会先从哪儿下手？'},
  {id:'experience1',title:'从零上手的真实经历',text:'回想过去一年里，你从零摸索学会并独立拿下的一件新工作。当时遇到了什么麻烦，你是怎么一步步搞定的？'},
  {id:'experience2',title:'踩坑或和预想不一样的经历',text:'讲一次你原本很有把握，结果做下去发现和预想完全不一样的真实经历。当时是怎么发现不对劲、后来怎么扭转或收场的？'},
  {id:'learningCurve',title:'持续做事后的做法变化',text:'挑一件你持续做了一段时间的重头工作，对比刚接手和现在，你在处理方法上最大的变化是什么？是什么促使你改变的？'},
  {id:'flow',title:'让你有劲与让你耗电的事',text:'平时工作或生活里，具体做什么事会让你越做越有劲，又有哪些事哪怕你做得很熟，做完却觉得特别耗电？'},
] as const;
export function narrativeQuestionsFor(answers:Pick<AssessmentAnswers,'instrumentVersion'>){
 if(answers.instrumentVersion===ASSESSMENT_VERSION)return NARRATIVE_QUESTIONS_V9;
 if(answers.instrumentVersion===PREVIOUS_V8_FORM_VERSION)return NARRATIVE_QUESTIONS_V8;
 return requiresInterview(answers.instrumentVersion)?NARRATIVE_QUESTIONS:LEGACY_NARRATIVE_QUESTIONS;
}
// Writing guidance only. Complete reports are never accepted or rejected by this target range.
export const REPORT_LENGTH_GUIDANCE='2800—3800 汉字';
export const MAX_TOPIC_FOLLOW_UPS=2;
export const MAX_FOLLOW_UPS=NARRATIVE_QUESTIONS.length*MAX_TOPIC_FOLLOW_UPS;
export const MAX_OPEN_QUESTIONS=NARRATIVE_QUESTIONS.length+MAX_FOLLOW_UPS;
export const MAX_ANSWER_CHARACTERS=6000;
export function maxTopicFollowUpsFor(answers:Pick<AssessmentAnswers,'instrumentVersion'>){
 return requiresInterview(answers.instrumentVersion)?MAX_TOPIC_FOLLOW_UPS:3;
}
export function maxAnswerCharactersFor(answers:Pick<AssessmentAnswers,'instrumentVersion'>){
 return requiresInterview(answers.instrumentVersion)?MAX_ANSWER_CHARACTERS:1800;
}
export function maxFollowUpsFor(answers:Pick<AssessmentAnswers,'instrumentVersion'>){
 return requiresInterview(answers.instrumentVersion)?MAX_FOLLOW_UPS:7;
}
export type AssessmentFollowUp={id:string;parentId:string;question:string;answer:string};
export const SOURCE_NOTES = [
  {title:'元能力',use:'陌生情境中的理解、适应与能力重构。'},
  {title:'人才盘点的新工具',use:'行为锚点、情境模拟、证据链与多维画像。'},
  {title:'成长的斜率 读书卡片',use:'持续投入、环境匹配、替代解释与长期校准。'},
  {title:'学习明锐度研究',use:'区分学习行为与业务结果，保留测量局限和待验证假设。'},
] as const;
export type AssessmentQuestionProvenance={version:1;choiceAnswerIds:string[];focus:string;reason:string;choiceSources:Array<{id:string;question:string;answer:string}>};
export type AssessmentQuestionDraft={question:string;plan:AssessmentQuestionProvenance};
export type AssessmentAnswers = {
  instrumentVersion:string;
  scenarioIds?:string[];
  legacyRatings?:Record<string,number>;
  ratingVersions?:Record<string,string>;
  context: string;
  ratings: Record<string, number>;
  scenario1: string;
  experience1: string; experience2: string; learningCurve:string;
  energyGain:string;energyCost:string;flow:string;shadow:string;
  followUps:AssessmentFollowUp[];
  questionTexts:Record<string,string>;
  questionPlans?:Record<string,AssessmentQuestionProvenance>;
};
export type TopicId=typeof NARRATIVE_QUESTIONS_V8[number]['id']|typeof LEGACY_NARRATIVE_QUESTIONS[number]['id'];
export function hasInterview(answers:AssessmentAnswers){
  return answers.followUps.length>0||narrativeQuestionsFor(answers).some(q=>answers.questionTexts[q.id]||answers[q.id]);
}
export function answeredTopic(a:AssessmentAnswers,id:TopicId){
  const valid=(s:string)=>s.trim().length>=20||(!requiresInterview(a.instrumentVersion)&&s==='暂不回答');
  const thread=a.followUps.filter(f=>f.parentId===id);
  return valid(a[id])&&thread.every(f=>valid(f.answer))&&(!requiresInterview(a.instrumentVersion)||
    thread.length===maxTopicFollowUpsFor(a));
}
export const emptyAnswers = (instrumentVersion=ASSESSMENT_VERSION): AssessmentAnswers => ({instrumentVersion,...(isRandomForm(instrumentVersion)?{scenarioIds:drawScenarioIds(instrumentVersion)}:{}),context:'',ratings:{},scenario1:'',experience1:'',experience2:'',learningCurve:'',energyGain:'',energyCost:'',flow:'',shadow:'',followUps:[],questionTexts:{}});
export type AssessmentScore = {id:DimensionId;label:string;mean:number|null;answered:number;unobserved:number};
export type AssessmentReport = {
  title:'个人测评报告';
  narrative:string;
  snapshot:string;
  characterCount:number;
  profile?:AssessmentProfile;
};
export type AssessmentRecord = {
  id:string;version:number;status:'draft'|'analyzing'|'completed'|'failed';instrumentVersion:string;
  answers:AssessmentAnswers;scores:AssessmentScore[];report:AssessmentReport|null;
  model:string;error:string;startedAt:string;createdAt:string;updatedAt:string;
};
export type AssessmentSummary = Pick<AssessmentRecord,'id'|'version'|'status'|'createdAt'|'updatedAt'|'startedAt'>;

function object(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('内容格式无效。');
  return value as Record<string,unknown>;
}
function keys(value:Record<string,unknown>, allowed:string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error('内容包含未知字段，请刷新后重试。');
}
function text(value:unknown, max:number, min=0):string {
  if (typeof value !== 'string' || value.length > max || value.trim().length < min) throw new Error(`请填写 ${min}–${max} 字的具体内容。`);
  return value.trim();
}
export function parseAnswers(value:unknown, complete:boolean):AssessmentAnswers {
  const v = object(value);
  keys(v,['instrumentVersion','scenarioIds','legacyRatings','ratingVersions','context','ratings','followUps','questionTexts','questionPlans',...LEGACY_NARRATIVE_QUESTIONS.map(q=>q.id)]);
  const instrumentVersion=v.instrumentVersion??LEGACY_ASSESSMENT_VERSION;
  if(typeof instrumentVersion!=='string'||(!BEHAVIOR_VERSIONS.includes(instrumentVersion)&&instrumentVersion!==LEGACY_ASSESSMENT_VERSION))throw new Error('题目版本无效，请刷新页面。');
  if(!isRandomForm(instrumentVersion)&&v.scenarioIds!==undefined)throw new Error('固定题本不接受抽题记录。');
  const scenarioIds=isRandomForm(instrumentVersion)?parseScenarioIds(v.scenarioIds,instrumentVersion):undefined;
  const questions=questionsFor({instrumentVersion,scenarioIds}),narratives=narrativeQuestionsFor({instrumentVersion}),requiredInterview=requiresInterview(instrumentVersion);
  const ratings = object(v.ratings);
  keys(ratings,questions.map(q=>q.id));
  for(const [id,value] of Object.entries(ratings))if(!questions.find(q=>q.id===id)?.options.some(o=>o.value===value))throw new Error('请从题目提供的选项中作答。');
  if (complete && questions.some(q=>ratings[q.id]===undefined)) throw new Error(`请完成全部 ${questions.length} 道行为题；没有相关经历或记不清时，可以选择对应选项。`);
  const answers = {instrumentVersion,...(scenarioIds?{scenarioIds}:{}),context:text(v.context,500),ratings:{...ratings} as Record<string,number>} as AssessmentAnswers;
  if(v.ratingVersions!==undefined){
    if(scenarioIds)throw new Error('随机题本不接受旧版选项。');
    const versions=object(v.ratingVersions);keys(versions,Object.keys(ratings));
    for(const [id,version] of Object.entries(versions)){
      if(typeof version!=='string'||BEHAVIOR_VERSIONS.indexOf(version)<0||BEHAVIOR_VERSIONS.indexOf(version)>=BEHAVIOR_VERSIONS.indexOf(instrumentVersion)||!questionsFor({instrumentVersion:version}).some(q=>q.id===id&&q.options.some(o=>o.value===ratings[id])))throw new Error('已保存选项的题目版本无效，请刷新页面。');
    }
    if(Object.keys(versions).length)answers.ratingVersions={...versions} as Record<string,string>;
  }
  if(v.legacyRatings!==undefined){const legacy=object(v.legacyRatings);keys(legacy,LEGACY_QUESTIONS.map(q=>q.id));for(const value of Object.values(legacy))if(!RATING_OPTIONS.some(o=>o.value===value))throw new Error('旧版选项无效。');answers.legacyRatings={...legacy} as Record<string,number>;}
  const answerLimit=maxAnswerCharactersFor(answers),topicLimit=maxTopicFollowUpsFor(answers);
  for (const q of LEGACY_NARRATIVE_QUESTIONS) {
    const active=narratives.some(topic=>topic.id===q.id),skipped=!requiredInterview&&REFLECTIONS.some(r=>r.id===q.id)&&v[q.id]==='暂不回答';
    try {answers[q.id]=text(v[q.id]??'',answerLimit,complete&&active&&!skipped?20:0);}
    catch {throw new Error(`“${narratives.find(topic=>topic.id===q.id)?.title??q.title}”请填写${complete?'至少 20 字，':''}不超过 ${answerLimit} 字的具体回答。`);}
  }
  const followUps=v.followUps??[];
  if(!Array.isArray(followUps)||followUps.length>maxFollowUpsFor(answers))throw new Error(requiredInterview?'五个主题的追问总数不能超过十个。':'开放题连同追问总数不能超过十五个。');
  answers.followUps=followUps.map((entry,index)=>{
    const q=object(entry);keys(q,['id','parentId','question','answer']);
    if(q.id!==`followup-${index+1}`||!narratives.some(p=>p.id===q.parentId))throw new Error('追问内容无效，请刷新后重试。');
    return {id:q.id as string,parentId:q.parentId as string,question:text(q.question,500,15),answer:text(q.answer,answerLimit,complete&&(requiredInterview||q.answer!=='暂不回答')?20:0)};
  });
  for(const q of narratives){
    const count=answers.followUps.filter(f=>f.parentId===q.id).length;
    if(count>topicLimit)throw new Error(requiredInterview?'同一主题最多追问两个问题，请进入下一个主题。':'同一主题最多追问三个问题，请进入下一个主题。');
    if(complete&&requiredInterview&&count!==topicLimit)throw new Error(`“${q.title}”需要完成两个追问，每个回答至少 20 字。`);
  }
  const questionTexts=object(v.questionTexts??{});keys(questionTexts,narratives.map(q=>q.id));
  answers.questionTexts=Object.fromEntries(Object.entries(questionTexts).map(([id,q])=>[id,text(q,500,15)]));
  if(v.questionPlans!==undefined){
    const plans=object(v.questionPlans);keys(plans,narratives.map(q=>q.id));
    const allowed=new Set(questions.map(q=>q.id));
    answers.questionPlans=Object.fromEntries(Object.entries(plans).map(([id,raw])=>{
      const plan=object(raw);keys(plan,['version','choiceAnswerIds','focus','reason','choiceSources']);
      if(plan.version!==1||!answers.questionTexts[id]||!Array.isArray(plan.choiceAnswerIds)||plan.choiceAnswerIds.length>4||new Set(plan.choiceAnswerIds).size!==plan.choiceAnswerIds.length||plan.choiceAnswerIds.some(sourceId=>typeof sourceId!=='string'||!allowed.has(sourceId)))throw new Error('访谈选题依据无效。');
      if(!Array.isArray(plan.choiceSources)||plan.choiceSources.length!==plan.choiceAnswerIds.length)throw new Error('访谈选题快照无效。');
      const choiceAnswerIds=plan.choiceAnswerIds as string[];
      const choiceSources=plan.choiceSources.map((raw,index)=>{
        const source=object(raw);keys(source,['id','question','answer']);
        if(source.id!==choiceAnswerIds[index])throw new Error('访谈选题快照与来源不一致。');
        return {id:source.id as string,question:text(source.question,1000,1),answer:text(source.answer,1000,1)};
      });
      return [id,{version:1 as const,choiceAnswerIds,focus:text(plan.focus,500,1),reason:text(plan.reason,900,1),choiceSources}];
    }));
  }
  return answers;
}
export function scoreAnswers(answers:AssessmentAnswers):AssessmentScore[] {
  if(answers.instrumentVersion!==LEGACY_ASSESSMENT_VERSION)return [];
  return DIMENSIONS.map(d=>{
    const questions = LEGACY_QUESTIONS.filter(q=>q.dimension===d.id);
    const values = questions.flatMap(q=>{
      const v=answers.ratings[q.id];
      return v>=1&&v<=5?[q.reverse?6-v:v]:[];
    });
    return {id:d.id,label:d.label,mean:values.length>=2?Math.round(values.reduce((a,b)=>a+b,0)/values.length*100)/100:null,
      answered:values.length,unobserved:questions.filter(q=>answers.ratings[q.id]===0).length};
  });
}
export function reportCharacterCount(value:string){return (value.replace(/^#{1,6}\s.*$/gm,'').match(/\p{Script=Han}/gu)??[]).length;}
export function validateReport(value:unknown):AssessmentReport {
  const v=object(value);keys(v,['title','narrative','snapshot','characterCount','profile']);
  if(v.title!=='个人测评报告')throw new Error('测评报告标题无效。');
  const narrative=reportNarrative(text(v.narrative,70000,1)),characterCount=reportCharacterCount(narrative);
  if(!characterCount)throw new Error('测评报告须包含中文正文。');
  if(excessiveEnglish(narrative))throw new Error('测评报告应以中文为主，英文使用须克制。');
  const profile=v.profile===undefined?undefined:validateAssessmentProfile(v.profile);
  const snapshot=text(v.snapshot??'',profile?20000:3000);
  if(excessiveEnglish(snapshot))throw new Error('测评简报应以中文为主。');
  const paragraphs=narrative.split(/\n\s*\n/).map(p=>p.replace(/[\s#*]/g,'')).filter(p=>p.length>120);
  if(new Set(paragraphs).size!==paragraphs.length)throw new Error('测评报告包含重复段落。');
  return {title:'个人测评报告',narrative,snapshot,characterCount,...(profile?{profile}:{})};
}
