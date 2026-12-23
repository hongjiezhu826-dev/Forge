import {excessiveEnglish,POTENTIAL_DIMENSIONS,type PotentialDimensionId} from '../assessment/profile';
import type {AssessmentFollowUp} from '../assessment/contracts';
import type {assessmentPrompt} from './personalAssessmentPrompt';
import {choiceSignals} from './assessmentChoiceKey';

type SavedPlan={choiceAnswerIds:string[];focus:string;reason:string;choiceSources?:Array<{id:string;question:string;answer:string}>};
export type AssessmentQuestionPlan={parentId:string;choiceAnswerIds:string[];focus:string;reason:string;question:string};

export type InterviewCoverageMode='gap_probe'|'choice_verify';
export interface TopicCoverageAssignment {
 topicId:string;
 mode:InterviewCoverageMode;
 dimensionId:PotentialDimensionId;
 dimensionLabel:string;
 probeCue:string;
 hits:number;
 opportunities:number;
 reference:number|null;
 suggestedChoiceIds:string[];
}
export interface InterviewCoveragePlan {
 active:boolean;
 totalChoices:number;
 gapDimensionIds:PotentialDimensionId[];
 verifyDimensionIds:PotentialDimensionId[];
 assignments:Record<string,TopicCoverageAssignment>;
}

const DIMENSION_PROBE_CUES:Record<PotentialDimensionId,string>={
 mental:'拆解复杂问题、区分事实与假设、抓住关键因果的具体做法',
 people:'处理不同立场、摸清他人真实顾虑并推动跨方配合的具体做法',
 change:'面对变化或模糊局面、主动小步试错并及时调整打法的具体做法',
 results:'在时间或资源受限时聚焦关键交付、守住结果底线的具体做法',
 selfAwareness:'察觉自身判断盲区、接住不同反馈并反思调整的具体做法',
 transfer:'把过往经验提炼成方法并核对是否适用于新场景的具体做法',
 energy:'在高压或长期消耗中识别充电与耗电源头、稳住工作节奏的真实状态',
 creation:'跳出常规老套路、主动提出新点子或尝试更省事新玩法的具体做法',
};

const DIMENSION_TOPIC_AFFINITY:Record<PotentialDimensionId,readonly string[]>={
 mental:['scenario1','experience1','experience2','learningCurve','flow'],
 results:['scenario1','experience1','learningCurve','experience2','flow'],
 people:['experience1','experience2','scenario1','learningCurve','flow'],
 change:['experience2','scenario1','learningCurve','experience1','flow'],
 selfAwareness:['experience2','learningCurve','experience1','flow','scenario1'],
 transfer:['learningCurve','experience2','experience1','scenario1','flow'],
 creation:['experience1','scenario1','learningCurve','experience2','flow'],
 energy:['flow','learningCurve','experience1','experience2','scenario1'],
};

/**
 * Deterministically score forced-choice responses via `choiceSignals` and build
 * an adaptive 1–2 gap-probe + 3–4 choice-verify interview coverage blueprint.
 */
export function planInterviewCoverage(
 prompt:ReturnType<typeof assessmentPrompt>,
 topicIds:readonly string[],
):InterviewCoveragePlan{
 const signals=choiceSignals(prompt.input.evidence);
 const totalChoices=signals.reduce((sum,s)=>sum+s.hits,0);
 if(totalChoices<6||!topicIds.length){
  return {active:false,totalChoices,gapDimensionIds:[],verifyDimensionIds:[],assignments:{}};
 }
 const labelOf=(id:PotentialDimensionId)=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)?.label??id;
 const byGapPriority=[...signals].sort((a,b)=>{
  const aZero=a.hits===0?0:1,bZero=b.hits===0?0:1;
  if(aZero!==bZero)return aZero-bZero;
  const aRef=a.reference??0,bRef=b.reference??0;
  if(aRef!==bRef)return aRef-bRef;
  const aRatio=(a.hits+1)/(a.expected+1),bRatio=(b.hits+1)/(b.expected+1);
  if(Math.abs(aRatio-bRatio)>1e-6)return aRatio-bRatio;
  return a.opportunities-b.opportunities;
 });
 const weakAll=byGapPriority.filter(s=>s.hits<=2||(s.reference!==null&&s.reference<=1.5));
 const maxGaps=Math.min(2,Math.max(1,topicIds.length-3));
 const desiredGaps=weakAll.length>=2?maxGaps:1;
 const gapSignals=byGapPriority.slice(0,Math.min(desiredGaps,topicIds.length));
 const gapIdSet=new Set(gapSignals.map(s=>s.id));

 const assignedTopics=new Set<string>();
 const claimedChoiceIds=new Set<string>();
 const assignments:Record<string,TopicCoverageAssignment>={};

 const pickTopic=(dimId:PotentialDimensionId):string|undefined=>{
  const pref=DIMENSION_TOPIC_AFFINITY[dimId].find(t=>topicIds.includes(t)&&!assignedTopics.has(t));
  return pref??topicIds.find(t=>!assignedTopics.has(t));
 };
 const claimChoices=(pool:readonly string[],fallback:readonly string[],limit:number):string[]=>{
  const fresh=pool.filter(id=>!claimedChoiceIds.has(id)).slice(0,limit);
  const chosen=fresh.length?fresh:fallback.filter(id=>!claimedChoiceIds.has(id)).slice(0,limit);
  const finalIds=chosen.length?chosen:pool.slice(0,limit);
  for(const id of finalIds)claimedChoiceIds.add(id);
  return finalIds;
 };

 for(const sig of gapSignals){
  const tid=pickTopic(sig.id);
  if(!tid)break;
  assignedTopics.add(tid);
  const suggestedChoiceIds=claimChoices(sig.selectedIds.length?sig.selectedIds:sig.opportunityIds,sig.opportunityIds,2);
  assignments[tid]={
   topicId:tid,
   mode:'gap_probe',
   dimensionId:sig.id,
   dimensionLabel:labelOf(sig.id),
   probeCue:DIMENSION_PROBE_CUES[sig.id],
   hits:sig.hits,
   opportunities:sig.opportunities,
   reference:sig.reference,
   suggestedChoiceIds,
  };
 }

 const highSignals=[...signals]
  .filter(s=>!gapIdSet.has(s.id))
  .sort((a,b)=>{
   const aRatio=(a.hits+1)/(a.expected+1),bRatio=(b.hits+1)/(b.expected+1);
   if(Math.abs(bRatio-aRatio)>1e-6)return bRatio-aRatio;
   return b.hits-a.hits;
  });

 // Keep `flow` anchored to `energy` whenever `flow` is not already assigned to a gap probe.
 const energySig=highSignals.find(s=>s.id==='energy');
 if(topicIds.includes('flow')&&!assignedTopics.has('flow')&&energySig){
  assignedTopics.add('flow');
  assignments.flow={
   topicId:'flow',
   mode:'choice_verify',
   dimensionId:'energy',
   dimensionLabel:labelOf('energy'),
   probeCue:DIMENSION_PROBE_CUES.energy,
   hits:energySig.hits,
   opportunities:energySig.opportunities,
   reference:energySig.reference,
   suggestedChoiceIds:claimChoices(energySig.selectedIds.length?energySig.selectedIds:energySig.opportunityIds,energySig.opportunityIds,3),
  };
 }

 const usedVerifyDims=new Set<PotentialDimensionId>(
  Object.values(assignments).filter(a=>a.mode==='choice_verify').map(a=>a.dimensionId),
 );
 for(const sig of highSignals){
  if(usedVerifyDims.has(sig.id))continue;
  const tid=pickTopic(sig.id);
  if(!tid)break;
  assignedTopics.add(tid);
  usedVerifyDims.add(sig.id);
  assignments[tid]={
   topicId:tid,
   mode:'choice_verify',
   dimensionId:sig.id,
   dimensionLabel:labelOf(sig.id),
   probeCue:DIMENSION_PROBE_CUES[sig.id],
   hits:sig.hits,
   opportunities:sig.opportunities,
   reference:sig.reference,
   suggestedChoiceIds:claimChoices(sig.selectedIds.length?sig.selectedIds:sig.opportunityIds,sig.opportunityIds,3),
  };
 }

 const verifyDimensionIds=[...new Set(Object.values(assignments).filter(a=>a.mode==='choice_verify').map(a=>a.dimensionId))];
 return {
  active:true,
  totalChoices,
  gapDimensionIds:gapSignals.map(s=>s.id),
  verifyDimensionIds,
  assignments,
 };
}

export function coveragePromptGuidance(assignment:TopicCoverageAssignment|undefined,kind:'main'|'followup'):string{
 if(!assignment)return '';
 const idHint=assignment.suggestedChoiceIds.length?`建议优先关联题号：${assignment.suggestedChoiceIds.join('、')}`:'';
 if(assignment.mode==='gap_probe'){
  if(kind==='main'){
   return `【迫选初评定向：证据补盲题（内部策略，严禁向受测者透露维度名、分数或“你前面没选过”）】受测者在前面迫选题里极少触发「${assignment.probeCue}」方向（迫选属四选一取舍，绝不代表能力差，只是缺少实证）。请借当前主题，用同事聊天的自然口吻，温和引导对方回忆一段能体现「${assignment.probeCue}」的真实经历或具体做法。${idHint?`${idHint}（仅用于 choiceAnswerIds 内部溯源，严禁在题面提“你选了/没选哪道题”）。`:''}`;
  }
  return `【迫选初评定向：证据补盲追问（内部策略，严禁剧透）】本主题重在补齐「${assignment.probeCue}」方向的真实行为证据。顺着对方刚讲的故事，自然核实其中的关键做法、阻力应对或结果反馈；若对方明确表示很少遇到或没类似经历，礼貌接纳、不再硬逼，改问当前想法或生活/工作里的轻量切入点。`;
 }
 if(kind==='main'){
  return `【迫选初评定向：迫选高倾向核实题（内部策略，严禁向受测者透露维度名或分数）】受测者在前面迫选题里高频倾向于「${assignment.probeCue}」。请借当前主题自然切入这一方向，核实他在真实工作或具体场景中是否真的用出过这套做法、落地深度如何。${idHint?`${idHint}（优先用作 choiceAnswerIds 内部溯源，严禁在题面生硬复述选项原文）。`:''}`;
 }
 return `【迫选初评定向：迫选高倾向核实追问（内部策略，严禁剧透）】本主题重在核实对方在「${assignment.probeCue}」上究竟是有方法、有反馈的真实硬实力，还是只停留在选择偏好；请顺着刚讲的故事自然核实具体落地动作、真实卡点或外部反馈，绝不重复已说内容。`;
}

export interface QuestionPlanOptions {
 kind?:'main'|'followup';
 thread?:readonly AssessmentFollowUp[];
 latestAnswer?:string;
 plan?:SavedPlan;
 mainQuestion?:string;
 mainAnswer?:string;
 askedQuestions?:readonly string[];
 usedChoiceIds?:readonly string[];
 coverage?:TopicCoverageAssignment;
}

export function buildAssessmentQuestionPlanInput(prompt:ReturnType<typeof assessmentPrompt>,topic:{id:string;title:string;text:string},options:QuestionPlanOptions={}){
 const kind=options.kind??'main';
 const choices=prompt.input.evidence
  .filter(e=>e.kind==='self-reported-situational-choice'||e.kind==='self-reported-frequency')
  .map(e=>({id:e.id,question:e.question,answer:e.answer,kind:e.kind}));
 // Keep narrative answers separate from the 36 forced choices to avoid doubling context noise.
 const evidence=prompt.input.evidence
  .filter(e=>e.kind!=='self-reported-situational-choice'&&e.kind!=='self-reported-frequency'&&e.answer.trim()&&e.answer.trim()!=='暂不回答');
 const thread=options.thread??[];
 const askedQuestions=[...new Set((options.askedQuestions??[]).map(q=>q.trim()).filter(Boolean))];
 const usedChoiceIds=[...new Set((options.usedChoiceIds??[]).filter(Boolean))];
 const currentTopicTurns=kind==='followup'
  ?[
    ...(options.mainQuestion?[{role:'question' as const,text:options.mainQuestion}]:[]),
    ...(options.mainAnswer?.trim()?[{role:'answer' as const,text:options.mainAnswer.trim()}]:[]),
    ...thread.flatMap(f=>[{role:'question' as const,text:f.question},...(f.answer.trim()?[{role:'answer' as const,text:f.answer.trim()}]:[])]),
   ]
  :[];
 return {
  parentId:topic.id,
  topic,
  kind,
  choices,
  evidence,
  thread,
  latestAnswer:options.latestAnswer??'',
  ...(options.mainQuestion?{mainQuestion:options.mainQuestion}:{}),
  ...(currentTopicTurns.length?{currentTopicTurns}:{}),
  ...(askedQuestions.length?{askedQuestions}:{}),
  ...(usedChoiceIds.length?{usedChoiceIds}:{}),
  ...(options.coverage?{coverageGoal:{mode:options.coverage.mode,focusArea:options.coverage.probeCue,suggestedChoiceIds:options.coverage.suggestedChoiceIds}}:{}),
  ...(options.plan?{plan:options.plan}:{}),
  sourcePolicy:'只根据已提供的选择与真实作答提问，不重复已问过的问题或受测者刚刚已经交代过的内容，不猜测未提供的事实。',
 };
}
export type AssessmentQuestionPlanInput=ReturnType<typeof buildAssessmentQuestionPlanInput>;

export function topicInterviewGuidance(parentId:string,kind:'main'|'followup',round:number):string {
 if(parentId==='scenario1'){
  if(kind==='main')return '本主题是唯一的【假设情境题】：必须用“假如／如果／假设”给出一个具体贴近日常工作的陌生任务场景，问对方接手后的第一步会怎么起手与推进。结合一条尚未在前面用过的迫选题选切入角度，但不要复述选项原文。';
  if(round===0)return '本轮是假设题第 1 次追问（换维度加压，禁止原地打转）：顺着对方刚说的起手方案，引入一个全新维度的职场变数（例如关键合作方不配合、半路方向推翻或核心前提相反），看他如何应对阻力或调整路径；严禁继续在“缺信息怎么拆分／怎么判断哪部分先做”上换个词复问。';
  return '本轮是假设题第 2 次追问（跳出连环假设，落到现实落地边界）：不要再叠“如果还是不行呢”的虚拟假设，也不要提前抢问下一主题“从零上手的完整真实经历”！直接问对方：按刚才说的这套推进思路，放到真实工作里落地时，哪一步最容易掉坑或踩到自己平时容易忽略的盲区，你会提前怎么防？';
 }
 if(parentId==='experience1'){
  if(kind==='main')return '本主题是【真实经历题：从零上手】：自然引导对方回忆过去一年里真实发生过的一段从零上手新工作的具体经历。严禁用“假如／如果／假设／要是”把它变成虚拟考题，也不要问“你会怎样找差异”这类抽象方法题。';
  if(round===0)return '本轮是真实经历第 1 次追问（顺着刚讲的故事挖卡点与行动）：先对照 currentTopicTurns 和 latestAnswer 划掉对方已说过的事实，绝不复问；只挑最关键的缺失环节自然往下聊——例如当时最棘手/出乎意料的具体卡点、身边人的不同意见，或他具体怎么借力与破局。严禁用“如果当时还是卡住怎么办”去抬杠。';
  return '本轮是真实经历第 2 次追问（挖结果、外部反馈或复盘变化）：先划掉前两轮已交代的事实，绝不重复问已说的结果；如果还没说结果或反馈，问最终真实结果及主管/同事/使用者的具体反馈；如果已说过结果，问这次沉淀下来的做法后来有没有用到另一件事上，或回头看哪一步会重做。';
 }
 if(parentId==='experience2'){
  if(kind==='main')return '本主题是【真实经历题：踩坑与方法失效】：自然引导对方讲一段与上一个主题不同的真实经历——原本有把握或照老办法做，结果做下去发现和预想不一样、踩坑或判断失误的那次。严禁使用假设句式，也不要与上一个主题重复同一类切入角度。';
  if(round===0)return '本轮是踩坑经历第 1 次追问（挖觉察信号与止损动作）：先划掉已说事实，聚焦“当时是什么具体迹象或谁的提醒让你发觉不对劲的？发现跑偏后第一时间做了什么补救或止损？”。严禁问“如果有两处差异怎么判断哪一处起作用”这类实验室控制变量题。';
  return '本轮是踩坑经历第 2 次追问（挖盲区反思与行为改观）：先划掉已说事实，自然问这件事收场后，你回头看觉得自己当时的判断盲区在哪，以及后来再遇类似情况，具体哪一个习惯或做法真的改掉了。';
 }
 if(parentId==='learningCurve'){
  if(kind==='main')return '本主题是【真实成长曲线题：做法变化】：自然引导对方挑一件持续做了一段时间的重头工作（不必局限在前面聊过的那件事），对比刚接手和现在做法上最大的变化。严禁假设句式，严禁强行复述前几题的内容。';
  if(round===0)return '本轮是成长曲线第 1 次追问（挖真正转折点）：先划掉已说内容，聚焦中间那个真正的转折点——具体是在遇到哪次瓶颈、哪句刺耳反馈或观察到谁的做法后，才真正换了打法？';
  return '本轮是成长曲线第 2 次追问（挖归因客观度与迁移边界）：先划掉已说内容，问除了自己摸索外，哪些外部资源、机会或搭档也推了一把；如果把这套顺手打法搬到完全陌生的新业务里，哪部分还能用、哪部分得重来？';
 }
 if(parentId==='flow'){
  if(kind==='main')return '本主题是【真实能量与环境题：充电与耗电】：自然引导对方聊平时工作或生活里，具体做什么事越做越有劲，又有哪些事哪怕做得很熟却做完特别累。严禁假设句式，严禁问“你会怎么安排时间才能不累”。';
  if(round===0)return '本轮是能量主题第 1 次追问（补全另一侧并挖根源）：先读完对方刚写的回答；若只说了有劲或只说了耗电（哪怕提到的是游戏/休息等生活内容），自然接住并深挖背后的爽点或引出另一侧；若两边都提到了，深挖耗电/来电的真正根源是任务性质（如拆难题 vs 重复劳动），还是协作关系、节奏或自主空间。严禁问“怎么排时间少占休息”这类无意义问题。';
  return '本轮是能量主题第 2 次追问（锚定适配工作生态）：把前面聊的充电与耗电线索合起来，自然问如果接下来选一块能长期发挥的新工作，哪两三个具体环境条件（如自主空间、问题难度、反馈快慢、团队氛围）最能让你进入好状态，又有什么条件最消耗你。';
 }
 if(kind==='main')return '本主题是真实感受与经历题：自然引导对方聊真实发生过的感受或具体例子，严禁用“假如／如果／假设”开头把它变成虚拟考题。';
 return round===0
  ?'顺着对方刚才的回答，避开已经说过的部分，深挖背后最关键的一个具体情境或真实感受，不重复原题、不抬杠假设。'
  :'避开前两轮已交代的内容，自然了解这件事带来的后续变化、真实影响或对理想工作条件的启发，不重复已问过的问题。';
}

export const ASSESSMENT_QUESTION_PLAN_INSTRUCTION=`
【先看清上下文与防重复红线，再像同事聊天一样自然提问】
1. **严禁重复已问问题与已答内容（最高红线）**：
   - 先核对 askedQuestions（本场已问过的所有问题）和 currentTopicTurns / latestAnswer（当前主题已聊的内容）。
   - **严禁换个词把 askedQuestions 里的旧题再问一遍**，也**严禁再问对方在 latestAnswer 里刚刚已经明确交代过的事实、步骤或结果**！
   - 若 kind 为 main 且 usedChoiceIds 非空，请优先从尚未出现在 usedChoiceIds 中的迫选题挑选新角度，不要让几个主题反复围着同一两道迫选题打转。
2. **严禁“抬杠式假设连环套”与“怎么判断 A 还是 B”审讯腔（红线）**：
   - 严禁出现“你说会做 X；那如果 X 还是卡住／还是不行／还是排不出主次，你会怎样判断哪一处起作用？”这类无限抬杠的假设连环问！
   - 真实经历与感受类主题（非 scenario1）的主问题与追问，必须聚焦**已经真实发生过的事实、体验、反馈、盲区与环境条件**；只有当受测者明确回答“没遇到过／记不清／没这种感受”时，才礼貌接住，换一个生活化或轻量“如果”的新切入点。
3. **禁止生硬拼贴迫选题**：
   - kind 为 main 时在 choiceAnswerIds 中记录 1—4 项相关选择题 id 作为内部溯源（无可用选择时返回空数组）；kind 为 followup 时以受测者刚说的内容为主线，choiceAnswerIds 可留空数组或仅保留本主题相关的 0—2 项。
   - **严禁在 question 里生硬复述“你刚才选过 A 又选过 B”**。
4. **单焦点、有信息量、简洁中文**：
   - 每题只问一件事、最多一个问号、15—120 字；不出现内部编号、初评分、选题理由或审计口吻，不猜测对方未说过的事实或动机；日常职场高频词（如 Excel、PPT、SOP、OKR、B端 等）可自然使用，不使用其他英文句子或冷僻缩写。
只输出完整 JSON {"parentId":"当前主题 id","choiceAnswerIds":["有效已选题 id"],"focus":"本轮要新挖的一个具体环节（不能与已有问题重复）","reason":"说明为何这样切入及它与已问问题有何不同","question":"十五至一百二十字的自然中文问句"}，不输出代码块。`;

const ALLOWED_WORKPLACE_TERMS=/\b(?:Excel|PPT|Word|OKR|KPI|SOP|PMO|HR|HRBP|HRIS|OD|TD|ER|QA|BA|CSM|AI|IT|UI|UX|APP|OA|ERP|CRM)\b|(?:[BC])(?=端)/giu;

export function hasDisallowedEnglishInQuestion(question:string):boolean{
 const stripped=question.replace(ALLOWED_WORKPLACE_TERMS,'');
 return /[A-Za-z]/.test(stripped);
}

const QUESTION_NOISE=/[，。？！、；：“”‘’（）()《》—…\s,.?!:;\-]|(?:假如|如果|假设|要是|请问|你刚才说|你刚说|你提到|你说|你会|你一般会|你接下来会|你会怎样|你会怎么|你怎样|你怎么|还是|以及|或者|一个|一下|一些|这个|那个|这种|那种|什么|哪些|哪里|哪一步|的时候|之后|之前|里面|当中|不至于|不得|比较|觉得|希望|才能|应该|可以|需要|因为|所以|但是|不过|其实|就是|只是|已经|正在|还有|没有|不是)/gu;
const QUESTION_STOP_CHARS=new Set([...'你我的了吗呢吧啊呀在是有和与把让就也都又还更很能要对从到给着过这那一个下些事情做说看想去来中里上为以于']);

function questionFeatures(text:string){
 const cleaned=text.replace(QUESTION_NOISE,'').replace(/[^\p{Script=Han}0-9A-Za-z]/gu,'');
 const bigrams=new Set<string>();
 for(let i=0;i<cleaned.length-1;i++)bigrams.add(cleaned.slice(i,i+2));
 const chars=new Set([...cleaned].filter(c=>!QUESTION_STOP_CHARS.has(c)));
 return {bigrams,chars};
}

export function isNearDuplicateQuestion(candidate:string,askedQuestions:readonly string[]):boolean{
 const cand=questionFeatures(candidate);
 if(cand.chars.size<4)return false;
 for(const asked of askedQuestions){
  if(!asked||!asked.trim())continue;
  if(candidate.trim()===asked.trim())return true;
  const prev=questionFeatures(asked);
  if(prev.chars.size<4)continue;
  let sharedBi=0;
  for(const g of cand.bigrams)if(prev.bigrams.has(g))sharedBi++;
  let sharedCh=0;
  for(const c of cand.chars)if(prev.chars.has(c))sharedCh++;
  const biCont=sharedBi/Math.max(1,Math.min(cand.bigrams.size,prev.bigrams.size));
  const biDice=(2*sharedBi)/Math.max(1,cand.bigrams.size+prev.bigrams.size);
  const chCont=sharedCh/Math.max(1,Math.min(cand.chars.size,prev.chars.size));
  const chDice=(2*sharedCh)/Math.max(1,cand.chars.size+prev.chars.size);
  if(biCont>=0.45||biDice>=0.40||(chCont>=0.46&&chDice>=0.40)||chCont>=0.60)return true;
 }
 return false;
}

const NO_EXPERIENCE_RE=/没遇到|没碰过|没有过|记不清|想不起来|没什么|没有类似|暂不回答|不记得|没这种|很少有|没经历/u;
const ADVERSARIAL_HYPOTHETICAL_RE=/(?:如果|假如|假设|要是)[^。？！?]{0,45}(?:还是|仍然|依然|不行|卡住|没用|失败|没改善|排不出|只能|没收完|占掉|拿不准|不理想|不同意|反对也没用)/u;
const REFLECTIVE_TRANSFER_RE=/重来|重做|回头看|重新选|接下来|换到|新业务|新工作|新环境|长期投入/u;
const ABSTRACT_CHOICE_QUIZ_RE=/(?:你会|你一般会|接下来会)(?:怎样|怎么)判断[^。？！?]{0,28}(?:还是|哪一处|哪部分|起作用|影响更大)/u;

export function validateAssessmentQuestionPlan(value:unknown,input:AssessmentQuestionPlanInput):AssessmentQuestionPlan{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('选题计划须为完整 JSON 对象。');
 const v=value as Record<string,unknown>,keys=['parentId','choiceAnswerIds','focus','reason','question'];
 if(Object.keys(v).some(k=>!keys.includes(k))||v.parentId!==input.parentId)throw new Error('选题计划只能使用指定字段，并须保留当前 parentId。');
 const valid=new Set(input.choices.map(c=>c.id));
 if(!Array.isArray(v.choiceAnswerIds)||v.choiceAnswerIds.length>4||new Set(v.choiceAnswerIds).size!==v.choiceAnswerIds.length||v.choiceAnswerIds.some(id=>typeof id!=='string'||!valid.has(id))||input.kind==='main'&&valid.size>0&&!v.choiceAnswerIds.length)throw new Error('主问题须引用一至四项有效且不重复的已选题编号；无可用选择或延续追问时可以为空，不用背景或未选题代替。');
 const usedSet=new Set(input.usedChoiceIds??[]);
 if(input.kind==='main'&&usedSet.size>0&&v.choiceAnswerIds.length>0){
  const unusedCount=input.choices.filter(c=>!usedSet.has(c.id)).length;
  if(unusedCount>=6&&(v.choiceAnswerIds as string[]).every(id=>usedSet.has(id))){
   throw new Error('本主题引用的 choiceAnswerIds 已全部在前面主题用过，请改选尚未用过的迫选题切入新角度，避免跨主题重复。');
  }
 }
 for(const [field,max]of [['focus',500],['reason',900],['question',120]] as const){
  const text=v[field];
  if(typeof text!=='string'||!text.trim()||text.length>max||!/[\p{Script=Han}]/u.test(text)||excessiveEnglish(text))throw new Error(`选题计划的 ${field} 须为非空中文表述，且在约定长度内。`);
 }
 const question=(v.question as string).trim();
 if((question.match(/[？?]/gu)?.length??0)>1||input.kind==='main'&&input.parentId==='scenario1'&&!/假如|如果|假设/u.test(question))throw new Error('question 只保留一个提问重点、最多一个问号；陌生任务主问题须明确使用假如、如果或假设。');
 if(input.kind==='main'&&input.parentId!=='scenario1'){
  if(/^(?:假如|如果|假设|要是)/u.test(question)||/(?:假如|如果|假设|要是)[^。？！?]{0,35}(?:你会|你一般会|你会怎|你怎样判断|你怎么判断)/u.test(question)){
   throw new Error('真实经历与投入类主问题须引导受测者回顾实际发生过的经历或真实感受，不要用“假如／如果／假设／要是”把它变成虚拟考题。');
  }
 }
 const userLacksExperience=NO_EXPERIENCE_RE.test(input.latestAnswer??'');
 if(input.kind==='followup'&&!userLacksExperience){
  if(ADVERSARIAL_HYPOTHETICAL_RE.test(question)){
   throw new Error('不要使用“如果还是卡住／不行／排不出主次怎么办”这类抬杠式连环假设追问；请顺着真实细节问卡点、外部反馈、反思盲区或现实迁移。');
  }
  if(input.parentId!=='scenario1'&&/^(?:假如|如果|假设|要是)/u.test(question)&&!REFLECTIVE_TRANSFER_RE.test(question)){
   throw new Error('真实经历与感受类追问须继续了解真实发生过的细节、反馈或条件根源，不要转成虚拟假设题。');
  }
 }
 if(input.parentId!=='scenario1'&&ABSTRACT_CHOICE_QUIZ_RE.test(question)){
  throw new Error('不要套用“你会怎样判断 A 还是 B／哪一处起作用”的抽象考题句式，请直接问真实发生过的做法、反馈或感受。');
 }
 const allAsked=[...(input.askedQuestions??[]),...(input.mainQuestion?[input.mainQuestion]:[]),...input.thread.map(f=>f.question)];
 if(isNearDuplicateQuestion(question,allAsked)){
  throw new Error('生成的问题与前面已经问过的问题高度重复，请彻底换一个尚未问过的具体环节或维度提问，不要换个说法复述原题。');
 }
 if(question.length<15||hasDisallowedEnglishInQuestion(question)||question===input.topic.text.trim()||/(?:\b[bq]\d{2,3}\b|choiceAnswerIds|initialScore)/u.test(question))throw new Error('question 须为十五至一百二十字的自然中文问题，针对 focus 发问，不照抄基础题、不显示内部编号或无关英文。');
 return {parentId:input.parentId,choiceAnswerIds:v.choiceAnswerIds as string[],focus:(v.focus as string).trim(),reason:(v.reason as string).trim(),question};
}
