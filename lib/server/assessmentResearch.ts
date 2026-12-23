// Curated primary-source notes. Kept server-side and included in every analysis stage.
// Findings are paraphrases; application rules below are product analysis decisions.
export const ASSESSMENT_RESEARCH_VERSION='2026-12-17-method-review-v2';
export const ASSESSMENT_RESEARCH_SOURCES=[
 {id:'learning-process',title:'DeRue, Ashford & Myers (2012), Learning Agility: In Search of Conceptual Clarity and Theoretical Grounding',url:'https://pure.johnshopkins.edu/en/publications/learning-agility-in-search-of-conceptual-clarity-and-theoretical-/',finding:'将学习敏锐度界定为认知与行为的速度（Speed）与灵活性（Flexibility）：不仅看学得快，更看在旧假设失效时能否主动脱习（Unlearning）并切换策略；提醒区分学习过程、测量方式与业务结果。',scope:'概念框架用于区分“快速照搬”与“真正改假设”；不把摘要当实证常模。'},
 {id:'five-factors',title:'Korn Ferry, What’s smarter than IQ? Learning agility',url:'https://www.kornferry.com/content/dam/kornferry/docs/pdfs/whats-smarter-than-iq-learning-agility.pdf',finding:'五个观察方向为心智、人际、变革、结果与自我认知，分别考察复杂拆解、跨立场协作、主动试验、模糊推进及自我觉察校准。',scope:'结构视角用于分维观察；不采用营销比较或等同于官方商用量表。'},
 {id:'learning-actions',title:'CCL / Teachers College (2014), Learning About Learning Agility',url:'https://www.ccl.org/wp-content/uploads/2026/02/learning-about-learning-agility-research-paper-center-for-creative-leadership.pdf',finding:'提出创新、执行、反思、冒险四类促进做法，以及“防御性（Defending）”这一核心阻碍（如遇质疑先辩护、死守熟悉做法、靠回避风险换取零失误）。',scope:'原白皮书为 2014 年；尤其用于识别认真履职但停留在安全区/防御习惯中的成长卡点。'},
 {id:'learning-outcomes',title:'De Meuse (2019), A Meta-Analysis of the Relationship between Learning Agility and Leader Success',url:'https://articlegateway.com/journals/index.php/JOP/article/view/1088',finding:'汇总二十项现场研究，报告学习敏锐度与领导绩效及潜力评价的关联。',scope:'仅作发展参考；不把相关关系转为因果、个人成功概率或全职业通用结论。'},
 {id:'strength-development',title:'Gallup, CliftonStrengths and Hiring Decisions',url:'https://www.gallup.com/cliftonstrengths/en/251081/cliftonstrengths-hiring-decisions.aspx',finding:'优势公式为“天赋倾向 × 持续投入 = 稳定优势”，关注战略思维、执行、影响与关系建立四类反复出现的模式；发展用途与岗位选拔有不同要求。',scope:'借鉴优势发展视角，不生成官方三十四项排名或直接指定职业。'},
 {id:'strengths-quadrants',title:'Linley (2008), Average to A+: Realising Strengths in Yourself and Others',url:'https://www.strengthsprofile.com/',finding:'将能力与能量交叉为四象限：已实现优势（高胜任+充能，主赛道引擎）、未开发优势（待熟练+充能，高潜增量）、习得行为（高胜任+持续耗竭，职业陷阱）、弱项（低胜任+耗能，设底线止损）。',scope:'用于把优势分析与能量审计打通，避免把“做得熟却很耗人”的习得行为误推为主职业方向。'},
 {id:'flow',title:'Nakamura & Csikszentmihalyi, The Concept of Flow (2002; reprinted 2014)',url:'https://link.springer.com/chapter/10.1007/978-94-017-9088-8_16',finding:'心流依赖挑战与技能动态平衡、清晰目标与即时反馈：高技能配低挑战导致熟练厌倦，高挑战配低技能导致过载焦虑，缺反馈导致投入失血。',scope:'用于精准诊断疲惫与卡顿的机制并给出任务调档建议；单一忘时体验不证明职业适配。'},
 {id:'motivation-context',title:'Ryan & Deci (2000), Self-Determination Theory and the Facilitation of Intrinsic Motivation, Social Development, and Well-Being',url:'https://www.selfdeterminationtheory.org/SDT/documents/2000_RyanDeci_SDT.pdf',finding:'自主（Autonomy）、胜任（Competence）与关系归属（Relatedness）三大基本心理需要的满足程度决定内在动力与持续投入。',scope:'用来诊断环境适配与消耗根因；不从疲惫推断能力不足，也不替本人编造未表达的心理需求。'},
 {id:'career-anchors',title:'Schein (1990/2006), Career Anchors: Discovering Your Real Values',url:'https://mitsloan.mit.edu/',finding:'深层职业锚（专业纵深、管理影响、自主独立、安全稳健、创造创业、服务价值、纯挑战、生活节奏）决定了同等能力水平的人在不同工作生态中的长期留存与满意度。',scope:'用于校准推荐职业的组织形态与环境条件，不给受测者贴固定锚点标签。'},
 {id:'unlived-potential',title:'C. G. Jung Institute Zürich, Mission statement',url:'https://junginstitut.ch/en/About-Us/Mission-statement',finding:'社会面具（Persona）与阴影（Shadow）揭示被压抑的内在可能性与防御习惯：许多习惯过去曾保护自己，如今在更复杂情境下产生代价，羡慕或反感他人常折射未展开的潜能线索。',scope:'按“曾保护什么 → 如今什么代价 → 可控转化为何种新行动”做建设性反思，不做心理诊断或美化缺点。'},
 {id:'talent-context',title:'Cowen & Gross, Talent (2022), publisher introduction and authors’ discussion',url:'https://us.macmillan.com/books/9781250275813/talent/',finding:'强调识别无人催促下仍持续打磨的真实投入、能给周围人带去能量的协作特质（Energizer），以及选对高杠杆环境对成长斜率的决定作用。',scope:'用于评估持续投入信号与环境杠杆；不从单次叙述计算斜率，不以名人故事定分。'},
 {id:'work-requirements',title:'O*NET Content Model & Holland (1997) Person-Environment Work Objects',url:'https://www.onetcenter.org/content.html',finding:'职业匹配先拆核心工作活动与工作对象（信息/规则建模、复杂人际与组织推动、方案/产品与内容建构、流程/质量与确定性交付），再映射到真实标准岗位与任务环境。',scope:'用于脱离受测者现职外壳、按底层能力与工作对象公平推导标准岗位；不伪造数据库匹配百分比或未实施的兴趣测验代码。'},
] as const;

export const ASSESSMENT_OUTPUT_BOUNDARY=`【报告的表达边界】
报告正文、多维简报、维度评价、工作方向和图表文字只呈现综合判断与具体建议。禁止照抄长段原话、背题号或用“你提到／你曾说／你在回答中”等机械引述开头，但鼓励用一句简洁自然的日常话点出本人真实展现的做法特征作为判断落点，确保分析紧贴作答而不飘在空中。
上述用户可见内容不点名引用的理论、作者、书名、研究机构或来源网址；不写方法依据、参考文献、理论介绍或效度说明。理论在内部用于推理，解释时直接说清能力如何运作、任务要求及可以改变的条件。不得借研究声望保证个人判断准确。内部 evidence 索引和本分析提示词中的参考资料保留，不复制到报告。
语气温暖、直接、敢给清晰判断，不打太极、不用理论术语塑造身份标签，不把推断写成已发生的事实。`;

export const ASSESSMENT_METHOD_CONTEXT=`【已核对的研究与方法补充：${ASSESSMENT_RESEARCH_VERSION}】
以下为原始研究和官方方法资料的简要核对记录，用于与四份完整材料交叉理解。资料结论与本产品的应用规则分开，不将不同框架混为同一套维度。
${ASSESSMENT_RESEARCH_SOURCES.map(s=>`${s.id}｜${s.title}\n来源：${s.url}\n核对要点：${s.finding}\n使用范围：${s.scope}`).join('\n\n')}

【各阶段共用的分析程序】
1. 先在内部识别任务要求、采取的做法、反馈与调整，以及自主程度和资源约束；分别理解实际行为、情境选择与个人偏好。选择题与开放题互相印证，不设固定权重，不让答题长度、职业头衔或表达流畅程度决定结论。选择题的不同取舍都有适用条件，频率高低也须结合行为含义理解。
2. 学习过程与绩效结果分别判断：追问多或反思流畅，只支持愿意理解；只有出现“旧假设失效后主动脱习并调整做法”的信号，才支持高学习敏锐度。同时留意防御性阻碍（遇不同意见先自辩、只在安全区打磨熟悉流程、用过度稳妥回避试验风险），这是许多认真履职者停留在常规胜任瓶颈的核心原因。高业绩可能受经验、资源及环境影响，不反推所有学习维度高分；尝试失败也要看问题判断、反馈处理与后续修正，不能一并判低。
3. 八个维度分别观察：心智看识别关键约束、比较替代解释与修正假设；人际看理解不同立场并调整协作策略；变革看有边界的试验与依据反馈改路；结果看拆解交付、协调资源和闭环纠偏；自我认知看识别自身习惯的影响（含防御盲区）并校准做法；迁移看辨别新旧情境差异、改造方法及核对效果；驱动看再次投入的意愿、无人催促下的持续打磨与恢复节奏；创造看自主发现值得解决的问题、形成新组合并接受真实使用反馈。不能用一个优点自动抬高其他维度。
4. 能力×能量四象限与心流通道诊断：把八维能力与能量体验交叉为四类——高胜任且充能（已实现优势，职业主引擎）、待熟练但充能（未开发优势，高潜增量）、高胜任却持续耗竭（习得行为，切忌盲目推为第一职业方向，应先减负/设边界或转岗）、低胜任且耗能（弱项，设底线或搭档互补）。同时用“挑战—技能平衡”与“自主/胜任/关系三需要”定位疲惫来源：高技能低挑战多为熟练厌倦，高挑战缺反馈多为过载失血，缺少自主或边界失衡多为环境消耗，据此给出精准可调的机制建议。
5. 对反复被压住的需求、过度兜底、强烈好恶或自我否定，按“过去曾保护什么 → 如今在复杂任务中带来什么代价 → 如何转化为可控的新行动”展开建设性解读，保留多种可能解释；不把缺点美化为天赋，也不推定潜意识动机或做心理诊断。
6. 职业方向先拆核心工作对象与环境条件，再落到真实招聘标准岗名：脱离受测者现职外壳，从“分析建模 / 规则与流程质量 / 产品与内容建构 / 业务运营与供应链 / 项目与客户交付 / 商务拓展 / 组织与人才”全行业平权匹配；用已实现优势定主方向、用未开发优势定探索空间、避开耗能习得行为和短板强依赖岗位，并匹配受测者偏好的自主度、确定性与协作生态。兴趣不能替代胜任要求，不能因为需要补某项能力就推荐以此能力为核心的职业。
7. 内部用可观察的行动、反馈和跨情境适用范围校准分数。允许半分和暂不评分，不制造总潜力分、常模排名、匹配概率或注定成功的职业。向本人说明具体的发展重点，无须公开逐条证据、答案分歧或材料评价。

${ASSESSMENT_OUTPUT_BOUNDARY}`;
