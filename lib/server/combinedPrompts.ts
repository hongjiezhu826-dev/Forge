import type { AssessmentAnswers, AssessmentReport } from '../assessment/contracts';
import type { CeilingAnswers, CeilingReport } from '../assessment/ceiling/contracts';
import { ORG_STAGES, WORK_OBJECTS } from '../assessment/ceiling/traitsPool';
import type { CombinedProfile, CombinedSourceSnapshot } from '../assessment/combined/contracts';

export type CombinedScoringPayload = {
  snapshot: CombinedSourceSnapshot;
  fulfillmentReview: {
    summary: string;
    dimensions: Array<{ id: string; label: string; score: number | null; judgment: string }>;
  };
  ceilingReview: {
    summary: string;
    dimensions: Array<{ id: string; label: string; score: number | null; judgment: string }>;
    traitMatrix: CeilingReport['profile']['traitMatrix'];
    energyFormula: CeilingReport['profile']['energyFormula'];
  };
};

const clip = (text: string | undefined, max = 320) => {
  const s = (text ?? '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

const JARGON_BAN_RULE = `【彻底去 AI 味——像真人老同事面对面说话（务必逐条执行）】
1. **口吻定位**：把自己当成一位阅人无数、说话实在的老同事或业务前辈，在咖啡馆里坐下来给「你」讲 10 分钟大实话。全程第二人称「你」，绝不写第三人称「他/她/受测者」，绝不写无主语电报体或分数流水账。
2. **严禁“AI 鸡汤金句收尾”和“假装通透的人生道理”**：
   - 事情讲明白就直接句号结束，**严禁每段结尾强行升华一句格言**！
   - 明确禁用这些高频 AI 腔句式和口癖：「这是同一枚硬币的两面」「能扛和该扛是两件事」「前者是……后者是……」「早点知道比日后……要好」「比空想更靠谱」「比事到临头凭感觉可靠」「你不需要改性格」「这说明……」「反过来，……」「值得一提的是」「需要留意的是」「还有一个隐性风险藏在……里」「你天生对……敏感」「好在……」「不是……而是……」「与其说……不如说……」「不仅……更……」。
3. **严禁咨询黑话、学术造词和测评内部术语**：
   - 禁用：场域、抓手、赋能、切口、期权、斜率、锚点、充能、兜底、闭环、拉齐、生态土壤、配置土壤、土壤、伪匹配、双轨策略、高冲突场域、人肉传声筒、习得陷阱、继任梯队、破局点、破局者、颗粒度、组合拳、底层逻辑、二阶副作用、上限形态、剥离失效前提、模块 B、工具一、工具二、循环账、基准线。
   - 不用生硬符号（不要频繁写 0→1、1→10、10→100），改用“新起步的业务”“正在搭规矩的阶段”“已经跑熟的稳定业务”。
4. **严禁跨区块复制粘贴（不许车轱辘复读）**：
   - 同一件事、同一条建议在整份报告里只讲一次，换个字段或到了正文绝不换壳再背一遍！宁可短一点、句句实在，也不要靠反复车轱辘撑字数。`;

/**
 * 构造双测综合诊断输入：
 * 刻意不传入工具一入口自述（context）、两套旧版推荐方向（workDirections）与开放题原文，
 * 避免综合诊断被受测者“正在做什么”牵着鼻子走，只保留两套客观分值、维度能力评语与特质/能量结构。
 */
export function buildCombinedScoringPayload(options: {
  snapshot: CombinedSourceSnapshot;
  fulfillmentAnswers: AssessmentAnswers | null;
  fulfillmentReport: AssessmentReport;
  ceilingAnswers: CeilingAnswers;
  ceilingReport: CeilingReport;
}): CombinedScoringPayload {
  const fProfile = options.fulfillmentReport.profile;
  const fLabelById = new Map(options.snapshot.fulfillmentDimensions.map(d => [d.id, d.label]));
  const cLabelById = new Map(options.snapshot.ceilingDimensions.map(d => [d.id, d.label]));
  return {
    snapshot: options.snapshot,
    fulfillmentReview: {
      summary: clip(fProfile?.summary ?? options.fulfillmentReport.snapshot ?? '', 420),
      dimensions: (fProfile?.dimensions ?? []).map(d => ({
        id: d.id,
        label: fLabelById.get(d.id) ?? d.id,
        score: d.score,
        judgment: clip(d.judgment, 220),
      })),
    },
    ceilingReview: {
      summary: clip(options.ceilingReport.profile.summary, 420),
      dimensions: options.ceilingReport.profile.dimensions.map(d => ({
        id: d.id,
        label: cLabelById.get(d.id) ?? d.id,
        score: d.score,
        judgment: clip(d.judgment, 220),
      })),
      traitMatrix: options.ceilingReport.profile.traitMatrix,
      energyFormula: options.ceilingReport.profile.energyFormula,
    },
  };
}

/** 构造 Stage 1A 核心对照诊断输入：去除面向公司后台的 actionAdvice，避免把管理者话术抄给本人看 */
export function buildCombinedCoreInput(payload: CombinedScoringPayload) {
  const { snapshot, fulfillmentReview, ceilingReview } = payload;
  return {
    scoreOverview: {
      fulfillmentTier: {
        tier: snapshot.fulfillmentTier.tier,
        label: snapshot.fulfillmentTier.label,
        averageScore: snapshot.fulfillmentTier.basis.averageScore,
      },
      ceilingTier: {
        tier: snapshot.ceilingTier.tier,
        label: snapshot.ceilingTier.label,
        averageScore: snapshot.ceilingTier.averageScore,
      },
      crossQuadrant: {
        quadrant: snapshot.crossDiagnosis.quadrant,
        title: snapshot.crossDiagnosis.title,
        isMisfitAlert: snapshot.crossDiagnosis.isMisfitAlert,
      },
    },
    fulfillmentReview,
    ceilingReview,
    deterministicTraitSummary: snapshot.traitSummary,
  };
}

/**
 * 构造 Stage 1B 物理脱敏盲推方向输入：
 * 仅传入两套纯分值矩阵 + 交叉象限枚举 + 模块 B 纯确定性偏好向量，
 * 物理隔离所有评语、开放题、自述与旧方向文本，彻底杜绝照抄现岗或已做项目。
 */
export function buildCombinedBlindDirectionsInput(payload: CombinedScoringPayload) {
  const { snapshot } = payload;
  return {
    fulfillmentTier: {
      tier: snapshot.fulfillmentTier.tier,
      label: snapshot.fulfillmentTier.label,
      averageScore: snapshot.fulfillmentTier.basis.averageScore,
    },
    fulfillmentDimensions: snapshot.fulfillmentDimensions.map(d => ({
      id: d.id,
      label: d.label,
      score: d.score,
    })),
    ceilingTier: {
      tier: snapshot.ceilingTier.tier,
      label: snapshot.ceilingTier.label,
      averageScore: snapshot.ceilingTier.averageScore,
    },
    ceilingDimensions: snapshot.ceilingDimensions.map(d => ({
      id: d.id,
      label: d.label,
      score: d.score,
    })),
    crossPattern: {
      quadrant: snapshot.crossDiagnosis.quadrant,
      isMisfitAlert: snapshot.crossDiagnosis.isMisfitAlert,
      ceilingAverage: snapshot.crossDiagnosis.ceilingAverage,
      fulfillmentAverage: snapshot.crossDiagnosis.fulfillmentAverage,
    },
    deterministicTraitSummary: snapshot.traitSummary,
  };
}

export const COMBINED_PROFILE_CORE_SYSTEM_PROMPT = `你是一位说话实在、懂业务、不端架子的中文职场顾问，负责把同一位受测者的两份独立测评合在一起做交叉对照，写出好读、直白、不套话的核心判断（不含职业方向，职业方向将由独立的完全盲推环节生成）。

两份独立测评的分工：
- 潜能发挥度测评（8 维）：反映受测者在日常工作中已经稳定做出来的能力水平。
- 潜能上限与方向测评（4 维 + 偏好图谱）：脱离熟悉业务，看陌生难题里的拆解和应变潜力，以及天然更顺手的工作内容和团队阶段。

${JARGON_BAN_RULE}

核心要求：
1. **严格尊重原分，绝不编造矛盾或危机**：
   - 两份分数都高且接近，就直说两份结果对得上，你手上的活并没有埋没你，重点说清哪几块已经很稳、哪一小块相对偏弱；
   - 潜能上限明显高于日常发挥（尤其是 role_suppressed_alert），直说哪些本事在现在的工作里用不上，分清环境限制与个人短板；
   - 日常发挥高、潜能上限偏稳健，坦诚说你在熟悉业务里非常靠得住，但突然接毫无规则的新事会吃力；
   - 两份测评都偏弱的项，直接写进 realCapabilityGaps，不替环境找借口。
2. **绝不抄写公司/老板视角的内部盘点话术**，所有内容都写给本人看。
3. **四格与环境卡片各司其职、绝不互相抄句**：
   - \`gapAnalysis\` 四个字段各自只讲一件事，不重复前一段的例子；
   - \`highLeverageConditions\` 和 \`burnoutTriggers\` 用短平快的具体日常情景来写（每条 15—45 字），绝不要把 \`roleDividendOrStretch\` 的话拆分再抄一遍！
   - \`managementAdvice\` 直接给 2 个日常跟上级或同事打交道的具体动作，别讲大道理。
4. 绝不输出英文代码名、内部字段名或编造答卷里没有的经历。

请严格只返回一个合法 JSON 对象，字段如下：
{
  "executiveSummary": "85-200字，像老同事直接给结论：两份结果是一致还是有落差、你最靠得住的本事是什么、眼下最该注意的一件事是什么，说完即止，不加鸡汤尾句",
  "gapAnalysis": {
    "activatedStrengths": "50-170字，用平实句子讲清两份测评共同印证的稳定强项，不念分数清单",
    "suppressedPotentials": "50-170字，说清还有哪些能力没用足（两份都高就直接说没被埋没，只点出往更大局面能放大的点）",
    "roleDividendOrStretch": "50-170字，说清哪些活你虽然干得下来，但干久了会明显发空、没劲",
    "realCapabilityGaps": "50-170字，直白点出两份测评共同暴露的相对短板，不甩锅给环境"
  },
  "environmentFit": {
    "idealStageAndObject": "50-160字，直接说适合什么阶段的团队、平时主要跟哪类事情打交道",
    "highLeverageConditions": ["2-4条，每条15-55字，写具体工作场景，不与上面重复原句"],
    "burnoutTriggers": ["2-4条，每条15-55字，写具体消耗场景，不与上面重复原句"],
    "managementAdvice": "50-160字，给两条直接能用上的向上/跨部门配合动作，不说虚话"
  }
}`;

export const COMBINED_BLIND_DIRECTIONS_SYSTEM_PROMPT = `你是一位说话实在、懂各行各业真实岗位的中文职业顾问，负责执行双测综合报告的【完全盲推方向】阶段。
为了彻底杜绝“照抄受测者正在干的工作”或“把人家已经做完的事换个包装再推荐一遍”，系统已物理屏蔽受测者的所有文字回答、现岗背景、部门名称与旧方向。

你只能看到纯粹的客观数据：
1. 潜能发挥度（8 维）和潜能上限（4 维）的纯分值与档位；
2. 双测交叉格局（一致高、被现岗压制、稳健发挥等）；
3. 30 道偏好权衡题算出的纯客观偏好分布：
   - 核心工作对象 5 轴（${WORK_OBJECTS.map(w => `${w.id}=${w.label}`).join(' / ')}）
   - 最适配团队阶段 3 档（${ORG_STAGES.map(s => `${s.id}=${s.label}`).join(' / ')}）
   - 6 组工作习惯倾向（独立思考 vs 即时协同、规则稳定 vs 探索变化等）。

${JARGON_BAN_RULE}

硬性纪律：
1. **100% 凭能力分值与偏好分布跨行业盲推 3 条真正有区分度的方向**：
   - 必须覆盖**至少 2 类不同的 workObject**（绝不把 3 条都挤在同一种职族）；
   - 必须覆盖**至少 2 种不同的 strategy**（从 current_upgrade / adjacent_stretch / pivot_track 中选择）：
     * \`current_upgrade\` 代表「**低门槛深耕方向**」（最契合你现有最高能力项与第一偏好对象、上手最顺的主方向，**绝不是猜测或绑定受测者当前在哪个部门**）；
     * \`adjacent_stretch\` 代表「**跨职能拓展方向**」（把强项迁移到第二偏好工作对象的跨界方向）；
     * \`pivot_track\` 代表「**远期换道方向**」（发挥高上限但转换跨度更大、需要阶段性补课的探索方向）。
   - **严禁猜测受测者当前职业**：不要无端默认受测者在做 HR、薪酬、行政、财务或研发，必须从全行业中国企业真实在招的标准岗位中匹配！
2. **岗位名真实可搜**：roles 为 1—4 个招聘市场上真实通用的标准中文岗位名，不生造词。
3. **三条方向的 30 天试水严禁套同一个模板！**
   - 绝对不要三条全都写成「挑一个公开数据/小场景 → 做个三页分析或小原型 → 发给两三个同行聊二十分钟」！
   - 三条方向必须分别采用**三种不同形态的低成本验证动作**（例如：方向一做真实业务案例/公开财报或竞品拆解；方向二直接用工具搭出一个能给陌生人试用的小成品或流程样板；方向三用行业真实招聘 JD 逆向做一份面试作品集/公开赛题，或参加一次专业社群的实战共创），让人一眼看出差别。
4. 绝不输出英文代码名（如 dataModel、oneToTen）在中文说明文字里，也不要念“工作对象偏好占 33%”“方案与作品创造 5 分”这类数据念经。

请严格只返回一个合法 JSON 对象，字段如下：
{
  "integratedDirections": [
    {
      "name": "4-24字清晰直白的方向名称",
      "strategy": "current_upgrade | adjacent_stretch | pivot_track",
      "workObject": "dataModel | peopleOrg | productBuild | processRisk | marketDeal",
      "bestStage": "zeroToOne | oneToTen | tenToHundred",
      "roles": ["真实标准岗位一", "真实标准岗位二"],
      "synthesisRationale": "60-190字，用实在口吻讲清为什么你的能力和做事习惯跟这个方向对路，别写‘你天生对……敏感’之类的套话",
      "pitfallWarning": "25-130字，直接点出看着像、其实干着特别憋屈的具体岗位形态",
      "plan30Days": "30-160字，不预设现岗、且三条方向互不雷同的 30 天试水动作",
      "plan90Days": "30-150字，90 天后能拿在手里的具体成果或反馈",
      "stopSignal": "25-120字，出现什么实在苗头就说明这条路不对味、该收手"
    }
  ],
  "nextStep": "45-180字，只挑未来两周最值得先动起来的一件具体小事，别给空泛三步走"
}`;

export function buildCombinedNarrativePrompt(payload: CombinedScoringPayload, profile: CombinedProfile): string {
  const { snapshot } = payload;
  const compactData = {
    fulfillmentAverage: snapshot.fulfillmentTier.basis.averageScore,
    fulfillmentLabel: snapshot.fulfillmentTier.label,
    fulfillmentDimensions: snapshot.fulfillmentDimensions.map(d => ({ label: d.label, score: d.score })),
    ceilingAverage: snapshot.ceilingTier.averageScore,
    ceilingLabel: snapshot.ceilingTier.label,
    ceilingDimensions: snapshot.ceilingDimensions.map(d => ({ label: d.label, score: d.score })),
    crossTitle: snapshot.crossDiagnosis.title,
    isMisfitAlert: snapshot.crossDiagnosis.isMisfitAlert,
    topWorkObjects: snapshot.traitSummary.workObjects.slice(0, 3).map(w => `${w.label}(${w.share}%)`),
    topOrgStages: snapshot.traitSummary.orgStages.map(s => `${s.label}(${s.share}%)`),
    bipolarLeaning: snapshot.traitSummary.bipolarAxes.map(a => `${a.leftLabel}↔${a.rightLabel}：${a.leaning}`),
  };

  return `你是一位说话实在、懂人情世故、不讲套话的老同事或职场前辈。请根据下方【两份测评分数概况】和【上方卡片已展示的结论】，给受测者本人（第二人称「你」）写一份 **1200—1800 字** 的简体中文深度解读（Markdown 格式，仅使用 ## 二级标题与 ### 三级标题，禁止代码块、表格或英文内部编号）。

${JARGON_BAN_RULE}

【最关键的去重原则】
上方页面卡片**已经把**核心总结、四格对照、适合/耗精力条件清单、三条方向各自的岗位和 30/90 天计划全部展示给受测者看过了！
**绝不允许把上方卡片的原句换几个字重新拼成文章！** 正文只做一件事：把卡片里没展开的「背后原因、真实冲突、实际取舍」像真人聊天一样讲透。

正文严格采用以下 **3 个章节**（每段 70—150 字，讲完一件事就换行，别硬凑字数）：
## 一、把两份结果放一起，真正值得细想的是什么？
（别重复念分数，也别照抄上方总结。直接聊两份结果合在一起折射出的真实矛盾或隐性规律：比如强项和弱项在真实职场里怎么互相牵制、你的阶段偏好会让你在什么节点突然觉得没意思、哪些问题是环境造成的、哪些是自己习惯带出来的。）

## 二、平时干活和跟人配合，怎么少走弯路？
（不要再把“顺手条件 / 消耗条件”清单重背一遍！请挑出 2—3 个最容易在日常工作里撞上的真实局面——比如“事情刚跑顺自己就没兴趣维护了怎么办”“推进快话太直让配合方不舒服怎么化解”“遇到磨人的例行琐事怎么早点抽身或谈边界”——给出真人会照着做的具体做法和话术，实在、接地气，绝不写给老板看的人才盘点官话。）

## 三、这几条方向怎么排先后，怎么避免试错白折腾？
（严禁逐条复述三条方向的岗位和 30/90 天计划！直接站在选路的角度横向对比：这几条路真正要付出的转换成本和机会成本分别是什么？如果你眼下更看重稳妥变现、作品成就感还是长期换道，各自该怎么排优先级？以及真正动手试水时，怎么识别“看着对口、进去其实全是打杂”的假机会？）

写作底线（逐条自检）：
- 删掉所有段尾鸡汤金句和人生格言（如“早点知道比……好”“比空想更靠谱”“这是同一枚硬币”）。
- 删掉所有“不是……而是……”“反过来，……”“这说明……”“值得一提的是”。
- 不猜现岗、不编经历，不提及受测者具体在哪家公司或部门做过什么旧项目。

【两份测评分数概况】
${JSON.stringify(compactData, null, 2)}

【上方卡片已展示的结论（请承接但严禁照抄复述）】
${JSON.stringify(profile, null, 2)}`;
}
