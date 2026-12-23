export type TraitBlockId = 'B1' | 'B2' | 'B3' | 'B4' | 'B5';

export type WorkObjectId = 'dataModel' | 'peopleOrg' | 'productBuild' | 'processRisk' | 'marketDeal';
export type OrgStageId = 'zeroToOne' | 'oneToTen' | 'tenToHundred';
export type TraitPoleId =
  | 'soloDeep' | 'socialSpark'
  | 'challengeRule' | 'guardOrder'
  | 'directCandor' | 'harmonyBridge'
  | 'broadExplore' | 'verticalCraft'
  | 'upsideBet' | 'downsideShield'
  | 'autonomyDrive' | 'clearTargetDrive';

export type TraitSignalTag = {
  workObjects?: Partial<Record<WorkObjectId, number>>;
  orgStages?: Partial<Record<OrgStageId, number>>;
  traitPoles?: Partial<Record<TraitPoleId, number>>;
  /** 可读短标签，供盲推与特质代价解释引用 */
  tag: string;
};

export type CeilingTraitOption = {
  value: string;
  label: string;
  signal: TraitSignalTag;
};

export type CeilingTraitQuestion = {
  id: string;
  block: TraitBlockId;
  blockLabel: string;
  text: string;
  options: readonly CeilingTraitOption[];
};

export const WORK_OBJECTS: readonly { id: WorkObjectId; label: string; description: string }[] = [
  { id: 'dataModel', label: '结构与数据建模', description: '从混乱信息中拆出规律、搭框架、做定量判断与系统设计' },
  { id: 'peopleOrg', label: '人际与组织推动', description: '读懂各方诉求、对齐共识、带人激发与推动跨角色协作' },
  { id: 'productBuild', label: '方案与作品创造', description: '从想法到成型方案、产品、内容或体验的具象建构与打磨' },
  { id: 'processRisk', label: '流程与质量底线', description: '把隐患压到极低、守住标准一致性、让复杂运转稳健不出错' },
  { id: 'marketDeal', label: '外部开拓与博弈', description: '直面市场与客户需求、拿结果、破冰谈判与争取增量机会' },
] as const;

export const ORG_STAGES: readonly { id: OrgStageId; label: string; description: string }[] = [
  { id: 'zeroToOne', label: '0→1 混沌开拓期', description: '目标模糊、规则空白，需要自己摸出第一版可行路径' },
  { id: 'oneToTen', label: '1→10 建制放大期', description: '雏形已跑通，需要梳理标准、搭机制、把有效做法复制放大' },
  { id: 'tenToHundred', label: '10→100 精益守底线期', description: '体系成熟庞大，核心价值在于压低差错、防系统性隐患与持续微调' },
] as const;

export const TRAIT_BIPOLAR_PAIRS: readonly {
  id: string;
  left: TraitPoleId;
  leftLabel: string;
  right: TraitPoleId;
  rightLabel: string;
}[] = [
  { id: 'energy_mode', left: 'soloDeep', leftLabel: '深度独处攻坚', right: 'socialSpark', rightLabel: '高频碰撞带动' },
  { id: 'rule_stance', left: 'challengeRule', leftLabel: '质疑与破旧', right: 'guardOrder', rightLabel: '稳健与守底线' },
  { id: 'collab_style', left: 'directCandor', leftLabel: '直给纠偏', right: 'harmonyBridge', rightLabel: '关系润滑对齐' },
  { id: 'depth_breadth', left: 'broadExplore', leftLabel: '跨界发散探索', right: 'verticalCraft', rightLabel: '垂直打磨深潜' },
  { id: 'risk_appetite', left: 'upsideBet', leftLabel: '重上限抓窗口', right: 'downsideShield', rightLabel: '稳下限控风险' },
  { id: 'structure_need', left: 'autonomyDrive', leftLabel: '高自主自定节奏', right: 'clearTargetDrive', rightLabel: '明目标清晰赛跑' },
] as const;

const B1 = '核心工作对象偏好';
const B2 = '组织阶段与确定性';
const B3 = '能量充放电机制';
const B4 = '特质风格与协作代价';
const B5 = '风险、反馈与成就动机';

/** 60 题去岗位化、等价值权衡总池（B1–B5 各 12 题；每次分层抽 6 题/块，共 30 题） */
export const CEILING_TRAIT_POOL: readonly CeilingTraitQuestion[] = [
  // ==================== B1: 核心工作对象偏好 (12) ====================
  {
    id: 't01', block: 'B1', blockLabel: B1,
    text: '如果周末有半天完全属于你、且必须帮朋友解决一件棘手事，你更愿意接哪一件？',
    options: [
      { value: 'A', label: '他店里账目和库存一团乱，需要你从杂乱表格里找出规律、搭出一套以后不出错的计算模板。', signal: { workObjects: { dataModel: 2, processRisk: 1 }, tag: '偏结构数据建模' } },
      { value: 'B', label: '他和两个合伙人因为分工闹僵了，需要你分别聊透各人心结，把话谈开重新定好合作规则。', signal: { workObjects: { peopleOrg: 2 }, tag: '偏人际与共识推动' } },
      { value: 'C', label: '他有个好产品但卖不动，需要你摸清买家真正掏钱的痛点，重新包装卖点并约首批客户谈单。', signal: { workObjects: { marketDeal: 2, productBuild: 1 }, tag: '偏市场破冰与转化' } },
    ],
  },
  {
    id: 't02', block: 'B1', blockLabel: B1,
    text: '逛一个完全陌生的新展会，你最容易在哪个区域停下来看很久？',
    options: [
      { value: 'A', label: '看行业趋势图、成本拆解白皮书，琢磨背后到底是谁在赚钱、链条卡在哪。', signal: { workObjects: { dataModel: 2 }, tag: '偏底层规律拆解' } },
      { value: 'B', label: '直接上手试用新品，观察交互细节、材质和体验顺不顺手，脑子里跟着想怎么改会更好。', signal: { workObjects: { productBuild: 2 }, tag: '偏产品与作品打磨' } },
      { value: 'C', label: '找展台负责人聊天，打听真实客户反馈、成交价和竞争对手都在怎么抢单。', signal: { workObjects: { marketDeal: 2, peopleOrg: 1 }, tag: '偏一线市场与人际探查' } },
    ],
  },
  {
    id: 't03', block: 'B1', blockLabel: B1,
    text: '帮一个新开的社区兴趣社团搭架子，下面三块活儿让你挑一块负全责，你最想挑哪个？',
    options: [
      { value: 'A', label: '设计活动内容、玩法和宣传海报，把第一场体验做得让人眼前一亮。', signal: { workObjects: { productBuild: 2 }, tag: '偏内容与体验创造' } },
      { value: 'B', label: '把报名、场地、物料、签到和应急预案理成清单，确保当天零差错顺利运转。', signal: { workObjects: { processRisk: 2 }, tag: '偏流程可靠与控错' } },
      { value: 'C', label: '去谈周边商家赞助、拉第一批种子会员，把冷启动的盘子打开。', signal: { workObjects: { marketDeal: 2 }, tag: '偏资源开拓与拉新' } },
    ],
  },
  {
    id: 't04', block: 'B1', blockLabel: B1,
    text: '看一部拍得很棒的纪录片，片尾字幕升起时你脑子里最先冒出的念头通常是？',
    options: [
      { value: 'A', label: '好奇它怎么把这么多线索串成一条主线的，节奏和结构设计得真巧妙。', signal: { workObjects: { productBuild: 2, dataModel: 1 }, tag: '偏结构与表达作品感' } },
      { value: 'B', label: '琢磨片中几个关键人物为什么在那个节骨眼做出相反选择，背后的人性和处境真复杂。', signal: { workObjects: { peopleOrg: 2 }, tag: '偏人性与动机洞察' } },
      { value: 'C', label: '留意整个拍摄项目怎么跨地域协调资源、控制预算和风险，能顺利拍完太不容易了。', signal: { workObjects: { processRisk: 2 }, tag: '偏运作与风控视角' } },
    ],
  },
  {
    id: 't05', block: 'B1', blockLabel: B1,
    text: '如果要你花三个月业余时间写一本实用小册子，你最顺手写哪一类？',
    options: [
      { value: 'A', label: '《用一张表看懂复杂决策》：把模糊选择拆成清晰指标和判断逻辑。', signal: { workObjects: { dataModel: 2 }, tag: '偏量化与分析模型' } },
      { value: 'B', label: '《把一团乱麻的事理顺不出错》：如何防踩坑、建标准检查清单和守住底线。', signal: { workObjects: { processRisk: 2 }, tag: '偏标准与风险管控' } },
      { value: 'C', label: '《让不同立场的人坐下来做成事》：怎么听懂潜台词、化解僵局和激发队友。', signal: { workObjects: { peopleOrg: 2 }, tag: '偏关系与组织协调' } },
    ],
  },
  {
    id: 't06', block: 'B1', blockLabel: B1,
    text: '当一件重要的合作快要谈崩时，你本能觉得最关键的突破口往往在？',
    options: [
      { value: 'A', label: '把账重新算明白——找一个双方投入产出比都能接受的新方案，用数字说服彼此。', signal: { workObjects: { dataModel: 2, marketDeal: 1 }, tag: '偏算账与理性破局' } },
      { value: 'B', label: '把条款漏洞和权责边界补死——大家不敢签往往是怕后面扯皮兜不住底。', signal: { workObjects: { processRisk: 2 }, tag: '偏条款风控破局' } },
      { value: 'C', label: '单独约关键决策人喝杯茶——很多时候卡住的不是条款，而是面子、信任和顾虑。', signal: { workObjects: { peopleOrg: 2, marketDeal: 1 }, tag: '偏信任与博弈破局' } },
    ],
  },
  {
    id: 't07', block: 'B1', blockLabel: B1,
    text: '以下三种成就感，哪一种最容易让你晚上回家还在回味？',
    options: [
      { value: 'A', label: '原本大家全靠拍脑袋吵架的问题，经你搭出一套模型和证据后，一眼就看清了答案。', signal: { workObjects: { dataModel: 2 }, tag: '偏规律澄清成就感' } },
      { value: 'B', label: '一个从零画出来的构想，经过几轮打磨终于变成别人摸得着、用得顺手的成品。', signal: { workObjects: { productBuild: 2 }, tag: '偏作品成型成就感' } },
      { value: 'C', label: '一个本来完全不看好你的外部合作方，经你几轮来回交锋和交付，最后彻底服气签了单。', signal: { workObjects: { marketDeal: 2 }, tag: '偏外部赢单成就感' } },
    ],
  },
  {
    id: 't08', block: 'B1', blockLabel: B1,
    text: '接手一个别人留下的烂摊子，你第一天最想先钻进哪一堆材料里？',
    options: [
      { value: 'A', label: '把历史数据和异常记录导出来交叉比对，先找到出问题最集中的环节。', signal: { workObjects: { dataModel: 2 }, tag: '偏数据定位切入' } },
      { value: 'B', label: '找几个关键当事人和上下游挨个聊半小时，摸清真实卡点和各自卡着什么劲。', signal: { workObjects: { peopleOrg: 2 }, tag: '偏访谈摸人切入' } },
      { value: 'C', label: '把现有操作流程、交接规范和隐患点逐条过一遍，先止血堵住最容易爆雷的地方。', signal: { workObjects: { processRisk: 2 }, tag: '偏止血控险切入' } },
    ],
  },
  {
    id: 't09', block: 'B1', blockLabel: B1,
    text: '如果必须选一项技能精进到行业前 10%，你内心最向往哪一个？',
    options: [
      { value: 'A', label: '把极其复杂的商业或系统问题，提炼成几条一针见血的底层公式和判断框架。', signal: { workObjects: { dataModel: 2 }, tag: '向往抽象建模力' } },
      { value: 'B', label: '做出让人一用就爱上、审美和实用度都极高的好产品或好方案。', signal: { workObjects: { productBuild: 2 }, tag: '向往产品创造力' } },
      { value: 'C', label: '在极其复杂的利益场合里游刃有余，谈下别人啃不下来的关键合作或带出一支铁军。', signal: { workObjects: { marketDeal: 1, peopleOrg: 2 }, tag: '向往博弈与带人能力' } },
    ],
  },
  {
    id: 't10', block: 'B1', blockLabel: B1,
    text: '朋友创业请你做义务顾问，只能挑一个方向给建议，你最拿手也最乐意做的是？',
    options: [
      { value: 'A', label: '帮他算清商业模式、毛利结构和现金流警戒线，避免盲目扩张踩坑。', signal: { workObjects: { dataModel: 1, processRisk: 2 }, tag: '偏经营底线护航' } },
      { value: 'B', label: '帮他挑核心搭档、理清团队分工激励，把早期骨干聚在一起不散伙。', signal: { workObjects: { peopleOrg: 2 }, tag: '偏班底与协作护航' } },
      { value: 'C', label: '帮他打磨核心卖点、产品体验和第一批付费转化路径。', signal: { workObjects: { productBuild: 2, marketDeal: 1 }, tag: '偏产品与转化护航' } },
    ],
  },
  {
    id: 't11', block: 'B1', blockLabel: B1,
    text: '平时刷文章或听播客，下面哪种标题最容易让你点进去看完？',
    options: [
      { value: 'A', label: '《拆解一个十年不倒的系统：它背后藏着哪 3 个反常识机制》', signal: { workObjects: { dataModel: 2, processRisk: 1 }, tag: '关注系统机制' } },
      { value: 'B', label: '《从 0 到 100 万用户：这个团队是怎么把一个小创意打磨成爆款的》', signal: { workObjects: { productBuild: 2, marketDeal: 1 }, tag: '关注爆款创造' } },
      { value: 'C', label: '《顶级谈判与组织操盘手，怎么处理最棘手的人心博弈》', signal: { workObjects: { peopleOrg: 2, marketDeal: 1 }, tag: '关注人心与谈判' } },
    ],
  },
  {
    id: 't12', block: 'B1', blockLabel: B1,
    text: '如果把一件大事比作造一艘远洋船，你更享受坐在哪个位置？',
    options: [
      { value: 'A', label: '总设计师：画图纸、调结构、反复琢磨怎样让船既快又稳。', signal: { workObjects: { productBuild: 2, dataModel: 1 }, tag: '偏蓝图设计者' } },
      { value: 'B', label: '总质检与轮机长：把每一颗铆钉、每一条应急管线查透，确保风暴里绝不进水。', signal: { workObjects: { processRisk: 2 }, tag: '偏安全底线守护者' } },
      { value: 'C', label: '船长与外交官：定航线、找补给、谈港口合作，并稳住船上每个人的士气。', signal: { workObjects: { marketDeal: 2, peopleOrg: 1 }, tag: '偏航线开拓与凝聚者' } },
    ],
  },

  // ==================== B2: 组织阶段与确定性 (12) ====================
  {
    id: 't13', block: 'B2', blockLabel: B2,
    text: '同样是带一件重要事情，下面哪种开局最让你觉得“对味”？',
    options: [
      { value: 'A', label: '只有一句模糊目标，没人干过、规则全是空白，允许你边试边错自己摸出第一版路子。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 1 }, tag: '适配 0→1 混沌摸索' } },
      { value: 'B', label: '已经跑通了一个雏形但全靠人肉顶着，需要你梳理出标准打法，让它稳定放大到十倍规模。', signal: { orgStages: { oneToTen: 2 }, tag: '适配 1→10 建制放大' } },
      { value: 'C', label: '已经是一套成熟运转的关键体系，绝不能出纰漏，需要你把隐患和误差压到接近零。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { guardOrder: 1 }, tag: '适配 10→100 精益守底线' } },
    ],
  },
  {
    id: 't14', block: 'B2', blockLabel: B2,
    text: '进入一个新团队，如果头两周没有任何现成操作手册、全靠自己找事干，你的真实体感是？',
    options: [
      { value: 'A', label: '反而挺兴奋——没有条条框框束缚，正好按自己理解重新定义怎么做。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 2 }, tag: '高混沌耐受/高自主' } },
      { value: 'B', label: '可以接受，但会尽快把摸索出来的做法写成清晰规范，让大家别每次都重踩坑。', signal: { orgStages: { oneToTen: 2 }, tag: '擅长从无序建秩序' } },
      { value: 'C', label: '会有点耗神——更希望先把权责、标准和验收口径对齐，再把精力全用在高质量交付上。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { clearTargetDrive: 2 }, tag: '偏清晰边界与高质量交付' } },
    ],
  },
  {
    id: 't15', block: 'B2', blockLabel: B2,
    text: '如果一项新业务已经跑得非常顺、每天动作 80% 都能预期，你通常会开始想？',
    options: [
      { value: 'A', label: '开始觉得手痒或无聊，想交出去给更稳的人守盘，自己去开下一块没垦过的荒地。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { broadExplore: 1 }, tag: '开荒型/易厌倦成熟稳态' } },
      { value: 'B', label: '正好趁稳定期沉淀成模板和工具，再试着复制到下一个区域或新场景。', signal: { orgStages: { oneToTen: 2 }, tag: '复制放大与模块化倾向' } },
      { value: 'C', label: '这正是把品质磨到极致的好时候——把剩下的 20% 边缘异常也彻底消灭掉。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { verticalCraft: 1 }, tag: '深耕精益与零缺陷倾向' } },
    ],
  },
  {
    id: 't16', block: 'B2', blockLabel: B2,
    text: '面对一个没有标准答案的难题，下面哪种节奏让你发挥最好？',
    options: [
      { value: 'A', label: '先拿 60 分的粗糙样板快速扔进真实环境里试，看反应再猛改三轮。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { upsideBet: 1 }, tag: '快速试错迭代节奏' } },
      { value: 'B', label: '先在小范围跑通一版靠谱闭环，总结出可复制步骤后再分批推开。', signal: { orgStages: { oneToTen: 2 }, tag: '试点建制推广节奏' } },
      { value: 'C', label: '把边界条件、异常分支和预案全推演扎实了再出手，力争一次稳稳到位。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { downsideShield: 1 }, tag: '谋定后动一次到位节奏' } },
    ],
  },
  {
    id: 't17', block: 'B2', blockLabel: B2,
    text: '公司同时有两个机会供你选，薪酬完全一样，你会更偏向哪一个？',
    options: [
      { value: 'A', label: '筹备一条全新探索线：成败未卜、资源紧巴巴，但打法几乎完全由你定。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 2 }, tag: '重自主定义空间' } },
      { value: 'B', label: '接管一条增长很快但内部混乱的成熟业务：理顺流程、建团队、把效率翻倍。', signal: { orgStages: { oneToTen: 2 }, tag: '重治理与效率翻倍' } },
      { value: 'C', label: '负责公司最核心的生命线模块：不能出任何事故，需要极高的专业精度和稳定性。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { guardOrder: 1 }, tag: '重核心底线守护' } },
    ],
  },
  {
    id: 't18', block: 'B2', blockLabel: B2,
    text: '当上级的目标只给了方向、但隔三差五会根据市场新情况推翻重来时，你的耐受度如何？',
    options: [
      { value: 'A', label: '挺适应——外部本来就在变，目标跟着新事实转弯很正常，大不了换套打法。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { challengeRule: 1 }, tag: '高变化耐受' } },
      { value: 'B', label: '能接受方向微调，但会坚持把每个阶段的里程碑锁死，避免团队跟着瞎折腾。', signal: { orgStages: { oneToTen: 2 }, tag: '阶段锁死控节奏' } },
      { value: 'C', label: '会非常消耗——我更擅长在方向稳定、规则清晰的前提下把事情做到无可挑剔。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { clearTargetDrive: 2 }, tag: '重方向稳定与深耕' } },
    ],
  },
  {
    id: 't19', block: 'B2', blockLabel: B2,
    text: '做一顿给朋友们的聚餐，你平时更接近哪种风格？',
    options: [
      { value: 'A', label: '逛菜市场看到什么新鲜食材就临时发挥，混搭出几道以前没试过的新菜。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { broadExplore: 1 }, tag: '即兴探索风格' } },
      { value: 'B', label: '提前排好备菜顺序和动线，把几道拿手菜高效并行端上桌，热菜绝不凉。', signal: { orgStages: { oneToTen: 2 }, tag: '统筹提效风格' } },
      { value: 'C', label: '严格按验证过的配方和火候做经典菜，确保每一道出品水准都绝对稳。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { verticalCraft: 1 }, tag: '精准稳定出品风格' } },
    ],
  },
  {
    id: 't20', block: 'B2', blockLabel: B2,
    text: '如果让你评价“好制度”和“好直觉”，你内心更警惕哪一种极端？',
    options: [
      { value: 'A', label: '更警惕僵化的条条框框——流程太厚会把真正有生命力的新想法全闷死。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { challengeRule: 2 }, tag: '警惕过度官僚化' } },
      { value: 'B', label: '更警惕永远靠个人英雄救火——不沉淀成轻量化机制，人一走业务就塌。', signal: { orgStages: { oneToTen: 2 }, tag: '警惕人治不可复制' } },
      { value: 'C', label: '更警惕随心所欲绕过红线——关键环节少了刚性标准，迟早要出大事。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { guardOrder: 2 }, tag: '警惕失控与破底线' } },
    ],
  },
  {
    id: 't21', block: 'B2', blockLabel: B2,
    text: '遇到一个“从来没人给过明确边界”的跨界任务，你最自然的动作是？',
    options: [
      { value: 'A', label: '先往前迈一步把地盘和雏形做出来，边跑边让现实帮你画边界。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 1 }, tag: '行动先行画边界' } },
      { value: 'B', label: '先起草一页纸分工和验收草案找关键人对齐，拿回最小共识再快跑。', signal: { orgStages: { oneToTen: 2 }, tag: '草案对齐建共识' } },
      { value: 'C', label: '先把合规、资源和最终签字人问清楚，绝不在权责不清的情况下盲目投入。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { clearTargetDrive: 1, downsideShield: 1 }, tag: '权责清晰再投入' } },
    ],
  },
  {
    id: 't22', block: 'B2', blockLabel: B2,
    text: '在一个快速成长的团队里，以下哪种表扬最让你觉得“对方真的懂我的价值”？',
    options: [
      { value: 'A', label: '“大家本来都不知道从哪下手，是你硬生生趟出了第一条路。”', signal: { orgStages: { zeroToOne: 2 }, tag: '认同从0破冰价值' } },
      { value: 'B', label: '“你把原来乱糟糟的手工作坊理顺成一套系统，现在换新人也能稳定跑。”', signal: { orgStages: { oneToTen: 2 }, tag: '认同系统建制价值' } },
      { value: 'C', label: '“有你守着最后一道关，这么大盘子跑了一整年居然零重大事故。”', signal: { orgStages: { tenToHundred: 2 }, tag: '认同守门可靠价值' } },
    ],
  },
  {
    id: 't23', block: 'B2', blockLabel: B2,
    text: '出去自由行 5 天，你通常怎么安排行程？',
    options: [
      { value: 'A', label: '只订往返票和第一晚落脚点，到了当地随心情和偶遇决定去哪，惊喜最重要。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 1 }, tag: '高弹性随性探索' } },
      { value: 'B', label: '每天定 1–2 个主线锚点，中间留出自由机动时间，兼顾效率和松弛感。', signal: { orgStages: { oneToTen: 2 }, tag: '主线清晰弹性调整' } },
      { value: 'C', label: '提前查好交通衔接、预约时段和雨天备选，把踩雷和白跑的概率降到最低。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { downsideShield: 1 }, tag: '周密规划零踩雷' } },
    ],
  },
  {
    id: 't24', block: 'B2', blockLabel: B2,
    text: '如果必须放弃一种工作环境，你最先想逃离的是哪一种？',
    options: [
      { value: 'A', label: '每个动作都规定死了、连改一个表单字段都要走五层审批的环境。', signal: { orgStages: { zeroToOne: 2 }, traitPoles: { autonomyDrive: 2 }, tag: '极度排斥僵化束缚' } },
      { value: 'B', label: '每天都在救同样的火、但没人愿意停下来花三天把根因流程修好的环境。', signal: { orgStages: { oneToTen: 2 }, tag: '极度排斥重复救火' } },
      { value: 'C', label: '规则天天变、标准全靠嗓门大、连基本交付质量都没人守底线的环境。', signal: { orgStages: { tenToHundred: 2 }, traitPoles: { guardOrder: 2 }, tag: '极度排斥失序无底线' } },
    ],
  },

  // ==================== B3: 能量充放电机制 (12) ====================
  {
    id: 't25', block: 'B3', blockLabel: B3,
    text: '连续忙完高强度的一周，下面哪种情况最容易让你“明明没干体力活，却觉得整个人被掏空”？',
    options: [
      { value: 'A', label: '整周都在按既定模板重复填表、核对、盖章，没有任何可以动脑改进的空间。', signal: { traitPoles: { broadExplore: 2, autonomyDrive: 1 }, tag: '机械重复极度耗电' } },
      { value: 'B', label: '整周都在没完没了地对齐想法、安抚情绪、拉扯口径，始终落不到确定结论上。', signal: { traitPoles: { soloDeep: 2, directCandor: 1 }, tag: '高频拉扯极度耗电' } },
      { value: 'C', label: '整周都在孤立地对着屏幕琢磨方案，缺少真实互动、鲜活反馈和并肩作战的同伴。', signal: { traitPoles: { socialSpark: 2 }, tag: '长期孤立极度耗电' } },
    ],
  },
  {
    id: 't26', block: 'B3', blockLabel: B3,
    text: '当你遇到一个极其烧脑的难题时，哪种方式最能帮你把思路“点亮”？',
    options: [
      { value: 'A', label: '关掉消息通知、找个安静角落独处两小时，在白纸上把逻辑从头推演一遍。', signal: { traitPoles: { soloDeep: 2 }, tag: '独处静思充电' } },
      { value: 'B', label: '拉一两个脑子快的同行或当事人直接碰一小时，在来回追问和反驳里撞出灵感。', signal: { traitPoles: { socialSpark: 2 }, tag: '思维碰撞充电' } },
    ],
  },
  {
    id: 't27', block: 'B3', blockLabel: B3,
    text: '把一天切成工作块，哪种日程安排会让你下班时状态最好？',
    options: [
      { value: 'A', label: '上午和下午各有 2–3 小时整块免打扰时间，让我一头扎进一两件硬骨头里。', signal: { traitPoles: { soloDeep: 2, verticalCraft: 1 }, tag: '需要整块深度时间' } },
      { value: 'B', label: '串联多场短平快的沟通、推进和现场决策，看着几条线同时往前滚动。', signal: { traitPoles: { socialSpark: 2, broadExplore: 1 }, tag: '适应多线高频推进' } },
    ],
  },
  {
    id: 't28', block: 'B3', blockLabel: B3,
    text: '完成一件挺费劲的事后，下面哪种反馈会让你立刻又来劲了？',
    options: [
      { value: 'A', label: '自己回头检查一遍，确认逻辑严丝合缝、没有留半点敷衍，哪怕别人没全看懂也很爽。', signal: { traitPoles: { verticalCraft: 2, autonomyDrive: 1 }, tag: '内在标准驱动充电' } },
      { value: 'B', label: '收到一线用户或合作方的直接赞叹，看到它真真切切帮到了具体的人。', signal: { traitPoles: { socialSpark: 2 }, tag: '外部真实回响充电' } },
    ],
  },
  {
    id: 't29', block: 'B3', blockLabel: B3,
    text: '关于“同时学新东西”和“把一件事磨精”，哪种状态更让你上瘾？',
    options: [
      { value: 'A', label: '不断把不同领域的新概念串起来，从 0 到 80 分快速上手新领地的快感。', signal: { traitPoles: { broadExplore: 2 }, tag: '广度连接与快速上手来电' } },
      { value: 'B', label: '选定一个真有深度的切口，死磕别人看不见的细节，从 80 分硬生生磨到 98 分。', signal: { traitPoles: { verticalCraft: 2 }, tag: '深度死磕与匠心打磨来电' } },
    ],
  },
  {
    id: 't30', block: 'B3', blockLabel: B3,
    text: '假如主管给你分配任务，下面哪种管理方式最容易让你掉电、不想多花心思？',
    options: [
      { value: 'A', label: '连具体步骤、文档格式和先找谁说话都要替你定死，只让你照着执行。', signal: { traitPoles: { autonomyDrive: 2 }, tag: '微管理极度耗电' } },
      { value: 'B', label: '只丢一句虚头巴脑的口号，既不给明确标准也不说做到什么算过关，最后凭感觉打回。', signal: { traitPoles: { clearTargetDrive: 2 }, tag: '标准模糊极度耗电' } },
    ],
  },
  {
    id: 't31', block: 'B3', blockLabel: B3,
    text: '连续参加一整天热闹的跨部门研讨会和饭局后，晚上回到家你最常是什么状态？',
    options: [
      { value: 'A', label: '哪怕聊得很顺利，电量也已经见底，必须完全安静独处一阵才能回血。', signal: { traitPoles: { soloDeep: 2 }, tag: '高社交需独处回血' } },
      { value: 'B', label: '反而脑子很活络，刚碰出来的几个新点子和人脉线索让我还想趁热整理一下。', signal: { traitPoles: { socialSpark: 2 }, tag: '高社交激发活力' } },
    ],
  },
  {
    id: 't32', block: 'B3', blockLabel: B3,
    text: '面对两类你都能做好、也能拿高评价的活，哪一种长期干下来会让你越来越顺手而不是烦躁？',
    options: [
      { value: 'A', label: '每个月接的课题都不太一样，经常要临时补新知识、解新结构，但节奏没法完全固定。', signal: { traitPoles: { broadExplore: 2 }, orgStages: { zeroToOne: 1 }, tag: '常新课题持续来电' } },
      { value: 'B', label: '围绕一个长期深耕的专业域反复精进，把每一代版本都做得比上一代更稳更准。', signal: { traitPoles: { verticalCraft: 2 }, orgStages: { tenToHundred: 1 }, tag: '长期深耕持续来电' } },
    ],
  },
  {
    id: 't33', block: 'B3', blockLabel: B3,
    text: '什么时候你最容易进入“忘了看时间”的心流状态？',
    options: [
      { value: 'A', label: '独自钻进一堆复杂材料、代码、数据或方案草稿里，一点点理出清晰脉络的时候。', signal: { traitPoles: { soloDeep: 2 }, workObjects: { dataModel: 1, productBuild: 1 }, tag: '深度建构心流' } },
      { value: 'B', label: '在真实对话、带教、谈判或主持讨论中，感受到全场气氛被你带活、难题当场破冰的时候。', signal: { traitPoles: { socialSpark: 2 }, workObjects: { peopleOrg: 1, marketDeal: 1 }, tag: '人际场域心流' } },
    ],
  },
  {
    id: 't34', block: 'B3', blockLabel: B3,
    text: '面对一个需要持续 6 个月才看得到最终回报的大事，你通常靠什么撑住电量？',
    options: [
      { value: 'A', label: '自己能按兴趣拆出探索节奏，中间允许不断试验新思路，只要觉得在长本事就不累。', signal: { traitPoles: { autonomyDrive: 2, broadExplore: 1 }, tag: '靠探索自主续航' } },
      { value: 'B', label: '有清晰可数的里程碑和明确奖惩反馈，每划掉一个节点就踏实一分。', signal: { traitPoles: { clearTargetDrive: 2 }, tag: '靠清晰里程碑续航' } },
    ],
  },
  {
    id: 't35', block: 'B3', blockLabel: B3,
    text: '如果一个任务你其实挺擅长，但干完却总觉得“心累”，最常见的原因更接近？',
    options: [
      { value: 'A', label: '事情本身早就没挑战了，反复在低水平重复，纯粹靠熟练硬撑。', signal: { traitPoles: { broadExplore: 1, autonomyDrive: 1 }, tag: '警惕熟练无聊陷阱' } },
      { value: 'B', label: '周边太多无意义的政治消耗、情绪照顾或朝令夕改，把精力全耗在做事之外。', signal: { traitPoles: { soloDeep: 1, clearTargetDrive: 1 }, tag: '警惕关系内耗陷阱' } },
      { value: 'C', label: '一直闷头做后台支撑，看不到活生生的结果反馈，也感受不到和人同频共振。', signal: { traitPoles: { socialSpark: 2 }, tag: '警惕无反馈孤岛陷阱' } },
    ],
  },
  {
    id: 't36', block: 'B3', blockLabel: B3,
    text: '学一门全新工具或领域时，哪种路径最省力、最符合你的天性？',
    options: [
      { value: 'A', label: '先拿一个真实想解决的小问题直接上手折腾，卡哪查哪，边干边悟出规律。', signal: { traitPoles: { autonomyDrive: 1, broadExplore: 1 }, orgStages: { zeroToOne: 1 }, tag: '问题驱动动手学' } },
      { value: 'B', label: '先找一套口碑最扎实的系统框架或找高手完整过一遍底层逻辑，搭稳骨架再实操。', signal: { traitPoles: { verticalCraft: 1, clearTargetDrive: 1 }, orgStages: { oneToTen: 1 }, tag: '框架先行系统学' } },
    ],
  },

  // ==================== B4: 特质风格与协作代价 (12) ====================
  {
    id: 't37', block: 'B4', blockLabel: B4,
    text: '当你发现团队沿用很久的一套做法明显低效，但大家已经习以为常时，你骨子里最真实的反应往往是？',
    options: [
      { value: 'A', label: '憋不住，哪怕显得不合群或让人不太舒服，也会先提出一套完全不同的做法并想办法试跑。', signal: { traitPoles: { challengeRule: 2, directCandor: 1 }, tag: '高质疑破旧/可能触发阻力' } },
      { value: 'B', label: '先搞清楚旧做法当初是为了防什么雷，确认没有隐藏风险后，再一步步温和替换。', signal: { traitPoles: { guardOrder: 2 }, tag: '稳健查隐雷/节奏偏审慎' } },
      { value: 'C', label: '先找最有影响力的两三个关键人私下聊透痛点，攒够共识后再推大家一起改。', signal: { traitPoles: { harmonyBridge: 2 }, workObjects: { peopleOrg: 1 }, tag: '先建共识再改/注重润滑' } },
    ],
  },
  {
    id: 't38', block: 'B4', blockLabel: B4,
    text: '开会评审一份方案，你一眼看出里面有个挺严重的逻辑硬伤，而且提出方案的人是平级同事，你更倾向怎么处理？',
    options: [
      { value: 'A', label: '当场就事论事直接点出来——越早暴露硬伤代价越小，绕弯子反而耽误大家时间。', signal: { traitPoles: { directCandor: 2 }, tag: '直给纠偏/高效但需防锋芒' } },
      { value: 'B', label: '会中用“如果遇到某场景怎么处理”温和提问引导他自己看到，实在不行会后私下补齐。', signal: { traitPoles: { harmonyBridge: 2 }, tag: '保面子软引导/降摩擦但偏慢' } },
    ],
  },
  {
    id: 't39', block: 'B4', blockLabel: B4,
    text: '如果同事评价你身上有一个“用好了是大优势、用过了会有副作用”的特点，下面哪一对更像你？',
    options: [
      { value: 'A', label: '脑洞大、总能看到别人没想到的新角度；副作用是容易对按部就班的收尾细节失去耐心。', signal: { traitPoles: { broadExplore: 2, challengeRule: 1 }, tag: '高开放发散（代价：厌倦收尾）' } },
      { value: 'B', label: '极其严谨靠谱、滴水不漏；副作用是有时对不完美的新尝试容忍度偏低、容易想太多迟迟不动。', signal: { traitPoles: { verticalCraft: 2, guardOrder: 1 }, tag: '高严谨守序（代价：容错偏低）' } },
      { value: 'C', label: '特别会读空气、擅长把难搞的关系拢到一块；副作用是有时为了顾全各方感受，延迟了必要的硬决策。', signal: { traitPoles: { harmonyBridge: 2, socialSpark: 1 }, tag: '高共情聚合（代价：延迟硬拍板）' } },
    ],
  },
  {
    id: 't40', block: 'B4', blockLabel: B4,
    text: '在多人合作中，如果必须选一种你最容易踩的沟通“反作用”，通常是？',
    options: [
      { value: 'A', label: '一急着推进事情就忘了铺垫情绪，话太直，让合作方觉得你只在乎事不在乎人。', signal: { traitPoles: { directCandor: 2 }, tag: '事优先直给风格' } },
      { value: 'B', label: '太在意别让对方难堪或破坏氛围，把本来该说死的底线说软了，事后自己默默兜底。', signal: { traitPoles: { harmonyBridge: 2 }, tag: '关系优先兜底风格' } },
    ],
  },
  {
    id: 't41', block: 'B4', blockLabel: B4,
    text: '当权威或资历很深的前辈给出了一个结论，但你手里有零星迹象觉得不对劲时，你通常会？',
    options: [
      { value: 'A', label: '不太迷信头衔，不管对方资历多深，只要逻辑说不通我都会继续追问并拿证据核验。', signal: { traitPoles: { challengeRule: 2, directCandor: 1 }, tag: '低权威盲从/独立核验' } },
      { value: 'B', label: '默认对方多年经验里可能有我还没看到的隐含约束，先虚心请教他的前提，再决定要不要提异议。', signal: { traitPoles: { guardOrder: 1, harmonyBridge: 1 }, tag: '尊重隐性经验/稳步核实' } },
    ],
  },
  {
    id: 't42', block: 'B4', blockLabel: B4,
    text: '你更欣赏下面哪一种工作搭档，和谁配合最不容易起内耗？',
    options: [
      { value: 'A', label: '有话直说、观点碰撞激烈但对事不对人，不用猜对方心里在想什么。', signal: { traitPoles: { directCandor: 2 }, tag: '适配坦率直球生态' } },
      { value: 'B', label: '温和细致、懂得彼此照应和换位思考，遇到分歧能心平气和慢慢对齐。', signal: { traitPoles: { harmonyBridge: 2 }, tag: '适配温和协同生态' } },
    ],
  },
  {
    id: 't43', block: 'B4', blockLabel: B4,
    text: '对于“打破惯例的异类想法”，你在团队讨论里更常扮演的角色是？',
    options: [
      { value: 'A', label: '经常是那个最先抛出“要不我们干脆反着来试试？”的破局点火者。', signal: { traitPoles: { challengeRule: 2, broadExplore: 1 }, tag: '破局点火角色' } },
      { value: 'B', label: '经常是那个冷静提问“如果真这么干，出了问题谁兜底、边际成本怎么算？”的压舱石。', signal: { traitPoles: { guardOrder: 2, downsideShield: 1 }, tag: '冷静压舱石角色' } },
    ],
  },
  {
    id: 't44', block: 'B4', blockLabel: B4,
    text: '接手一个需要跨三四个部门协同的项目，你最容易被赞赏的风格是？',
    options: [
      { value: 'A', label: '敢定规矩、敢催进度、敢在关键节点直接拉齐红黑榜，绝不和稀泥。', signal: { traitPoles: { directCandor: 2 }, tag: '强推进不和稀泥' } },
      { value: 'B', label: '能照顾到每个部门的难处，通过私下置换资源让本来互相防备的人愿意搭把手。', signal: { traitPoles: { harmonyBridge: 2 }, workObjects: { peopleOrg: 1 }, tag: '柔协调换资源' } },
    ],
  },
  {
    id: 't45', block: 'B4', blockLabel: B4,
    text: '关于个人职业画像，下面哪种定位更让你感到自在和有力量？',
    options: [
      { value: 'A', label: '做“连接型多面手”：跨业务、跨工具把看似无关的东西拼出新解法。', signal: { traitPoles: { broadExplore: 2 }, tag: '跨界连接定位' } },
      { value: 'B', label: '做“定海神针型专家”：在一条核心赛道扎得极深，难关时刻全靠你一锤定音。', signal: { traitPoles: { verticalCraft: 2 }, tag: '纵深专家定位' } },
    ],
  },
  {
    id: 't46', block: 'B4', blockLabel: B4,
    text: '当别人按一个你不认同的流程要求你配合时，只要这件事本身不算重大原则问题，你通常会？',
    options: [
      { value: 'A', label: '心里还是别扭，忍不住想办法说服对方改掉，或者偷偷优化出一个更省事的版本。', signal: { traitPoles: { challengeRule: 2, autonomyDrive: 1 }, tag: '难忍低效惯例' } },
      { value: 'B', label: '先按对方的规范把这一单稳稳配合完，维持协作秩序，等复盘窗口再统一提优化建议。', signal: { traitPoles: { guardOrder: 2 }, tag: '先守秩序后优化' } },
    ],
  },
  {
    id: 't47', block: 'B4', blockLabel: B4,
    text: '在评判一个创意方案时，你的直觉权重通常会往哪边偏？',
    options: [
      { value: 'A', label: '只要核心洞察足够犀利独特，哪怕细节现在毛糙点也值得先留下来放大。', signal: { traitPoles: { broadExplore: 2, upsideBet: 1 }, tag: '先看亮光容忍毛糙' } },
      { value: 'B', label: '再炫的概念如果落地链条里有两个硬漏洞没填上，我很难放心为它投赞成票。', signal: { traitPoles: { verticalCraft: 1, guardOrder: 2 }, tag: '先查漏洞严守可行性' } },
    ],
  },
  {
    id: 't48', block: 'B4', blockLabel: B4,
    text: '如果由你带一个 5 人小团队，你觉得自己最自然的带法会是？',
    options: [
      { value: 'A', label: '把目标讲清、底线划死，给足空间让大家各显神通，我只抓最关键的判断和复盘。', signal: { traitPoles: { autonomyDrive: 2, directCandor: 1 }, tag: '高授权抓核心判断' } },
      { value: 'B', label: '前期手把手把标准和节奏带扎实，随时关注每个人的状态和卡点，帮团队稳步提效。', signal: { traitPoles: { clearTargetDrive: 1, harmonyBridge: 2 }, tag: '强陪伴带标准节奏' } },
    ],
  },

  // ==================== B5: 风险、反馈与成就动机 (12) ====================
  {
    id: 't49', block: 'B5', blockLabel: B5,
    text: '面对一个“做好了能翻三倍、做砸了会丢脸甚至白干半年”的新机会，你更看重哪种安全感？',
    options: [
      { value: 'A', label: '只要最坏结果在承受范围内就愿意赌一把——比起试错失败，我更怕按部就班错过大窗口。', signal: { traitPoles: { upsideBet: 2 }, orgStages: { zeroToOne: 1 }, tag: '重上限怕踏空' } },
      { value: 'B', label: '必须先把关键风险拆透、留好兜底退路，确认下限稳住了才推进——绝不靠运气赌赢。', signal: { traitPoles: { downsideShield: 2 }, orgStages: { tenToHundred: 1 }, tag: '重下限控风险' } },
    ],
  },
  {
    id: 't50', block: 'B5', blockLabel: B5,
    text: '以下两种遗憾，哪一种会在三年后更让你耿耿于怀？',
    options: [
      { value: 'A', label: '当初明明看准了一个能跃升的大机会，却因为顾虑太多没敢出手，眼睁睁看别人做成。', signal: { traitPoles: { upsideBet: 2 }, tag: '更遗憾错失机会（漏报敏感）' } },
      { value: 'B', label: '因为前期太乐观没查清隐患，贸然拍板导致团队背上了一个本可以避免的大窟窿。', signal: { traitPoles: { downsideShield: 2 }, tag: '更遗憾盲目冒进（误报敏感）' } },
    ],
  },
  {
    id: 't51', block: 'B5', blockLabel: B5,
    text: '如果未来五年你在工作里只能优先拿满下面三项中的一项，你最看重哪一项？',
    options: [
      { value: 'A', label: '留下几个真正由自己主导、过几年拿出来依然自豪的代表作品或系统。', signal: { workObjects: { productBuild: 1, dataModel: 1 }, traitPoles: { verticalCraft: 1, autonomyDrive: 1 }, tag: '作品留存动机' } },
      { value: 'B', label: '在真实市场或竞争场上不断打赢硬仗，拿到肉眼可见的增长、份额和回报。', signal: { workObjects: { marketDeal: 2 }, traitPoles: { upsideBet: 1, clearTargetDrive: 1 }, tag: '竞争赢单动机' } },
      { value: 'C', label: '成为大家遇到难关时最信任的核心人物，能把身边一群人带强、把难事托稳。', signal: { workObjects: { peopleOrg: 2 }, traitPoles: { harmonyBridge: 1 }, tag: '影响与托底动机' } },
    ],
  },
  {
    id: 't52', block: 'B5', blockLabel: B5,
    text: '如果手里只有 60% 的信息、但窗口期只剩 24 小时，你会更倾向于？',
    options: [
      { value: 'A', label: '先锁定最小可逆动作抢占窗口，边跑边补齐剩下 40% 的信息。', signal: { traitPoles: { upsideBet: 2 }, orgStages: { zeroToOne: 1 }, tag: '不完备信息果断出手' } },
      { value: 'B', label: '宁可放弃这次仓促窗口，也要先核实最致命的 20% 盲区，避免盲人骑瞎马。', signal: { traitPoles: { downsideShield: 2 }, orgStages: { tenToHundred: 1 }, tag: '关键盲区未明宁可放弃' } },
    ],
  },
  {
    id: 't53', block: 'B5', blockLabel: B5,
    text: '关于回报节奏，下面哪种激励结构更能让你全情投入？',
    options: [
      { value: 'A', label: '底薪够基本生活，但只要做出高上限突破，回报和授权可以成倍放大。', signal: { traitPoles: { upsideBet: 2 }, workObjects: { marketDeal: 1 }, tag: '高弹性上限激励' } },
      { value: 'B', label: '回报清晰可预期、评价标准透明公正，稳步积累专业口碑与长期复利。', signal: { traitPoles: { downsideShield: 1, clearTargetDrive: 2 }, tag: '清晰稳健复利激励' } },
    ],
  },
  {
    id: 't54', block: 'B5', blockLabel: B5,
    text: '一项重要判断在复盘时被证明只对了一半，你最希望别人给你的反馈方式是？',
    options: [
      { value: 'A', label: '直奔主题告诉我最致命的盲区在哪，不用铺垫客套，我改得最快。', signal: { traitPoles: { directCandor: 2 }, tag: '偏好犀利直球反馈' } },
      { value: 'B', label: '先帮我拆清哪些做对了、哪些是因为外部变量，再一起讨论下一轮怎么优化。', signal: { traitPoles: { harmonyBridge: 1, clearTargetDrive: 1 }, tag: '偏好结构化建设反馈' } },
    ],
  },
  {
    id: 't55', block: 'B5', blockLabel: B5,
    text: '在挑选下一份工作或项目时，如果以下两个条件只能保一个，你选？',
    options: [
      { value: 'A', label: '有极高的自主权和探索空间，能决定做什么和怎么做，哪怕初期资源和名气小一点。', signal: { traitPoles: { autonomyDrive: 2 }, orgStages: { zeroToOne: 1 }, tag: '自主权优先' } },
      { value: 'B', label: '有清晰的大平台目标、靠谱的机制和足够大的业务体量，让我能做出规模化影响。', signal: { traitPoles: { clearTargetDrive: 2 }, orgStages: { oneToTen: 1 }, tag: '规模与机制平台优先' } },
    ],
  },
  {
    id: 't56', block: 'B5', blockLabel: B5,
    text: '当一件难事做到一半发现大概率拿不到完美结果，但还能保住一个及格线交付时，你通常会？',
    options: [
      { value: 'A', label: '宁愿换条更有想象力的新路搏一搏，不甘心最后只交一个平庸的及格品。', signal: { traitPoles: { upsideBet: 2, challengeRule: 1 }, tag: '不甘平庸敢换路搏上限' } },
      { value: 'B', label: '果断收敛范围、先死守及格线按时交付，把不可控风险关在门外，下轮再图大升级。', signal: { traitPoles: { downsideShield: 2, guardOrder: 1 }, tag: '先保交付下限再升级' } },
    ],
  },
  {
    id: 't57', block: 'B5', blockLabel: B5,
    text: '别人怎么形容你的“专业野心”，你会觉得最贴切？',
    options: [
      { value: 'A', label: '想不断跨过新台阶、看更大的全局，不满足于一直守在同一块田里。', signal: { traitPoles: { broadExplore: 2, upsideBet: 1 }, tag: '广度跃升野心' } },
      { value: 'B', label: '想把选定的细分领域吃得极透，做到别人一提这件事就只能想到我。', signal: { traitPoles: { verticalCraft: 2 }, tag: '深度标杆野心' } },
    ],
  },
  {
    id: 't58', block: 'B5', blockLabel: B5,
    text: '当你发现自己手里同时有“一个稳赚小钱的常规单”和“一个成功率 40% 但成了能打开新局面的单”，精力只够保一个，你更倾向？',
    options: [
      { value: 'A', label: '把 70% 精力押在新局面的机会上，常规单能自动化或简化就简化。', signal: { traitPoles: { upsideBet: 2 }, orgStages: { zeroToOne: 1 }, tag: '押注破局新机会' } },
      { value: 'B', label: '先把稳赚的基本盘锁死，只用富余精力去小步试探那个新机会。', signal: { traitPoles: { downsideShield: 2 }, orgStages: { oneToTen: 1 }, tag: '先锁基本盘再试探' } },
    ],
  },
  {
    id: 't59', block: 'B5', blockLabel: B5,
    text: '在下面两种压力中，哪一种反而更能激发出你的最佳状态？',
    options: [
      { value: 'A', label: '“没人知道怎么做，就看你能不能自己琢磨出一套解”的探索型压力。', signal: { traitPoles: { autonomyDrive: 2, broadExplore: 1 }, tag: '探索型压力激发潜能' } },
      { value: 'B', label: '“目标、标准和截止时间清清楚楚，就看你能不能打出一场漂亮硬仗”的竞技型压力。', signal: { traitPoles: { clearTargetDrive: 2, upsideBet: 1 }, tag: '清晰竞技压力激发潜能' } },
    ],
  },
  {
    id: 't60', block: 'B5', blockLabel: B5,
    text: '如果有一天你离开现在的行业去重启一段新事业，你最放不下的核心底气是？',
    options: [
      { value: 'A', label: '不管丢进什么陌生领域，我都能快速拆清底层逻辑、摸出一套打法。', signal: { workObjects: { dataModel: 1, productBuild: 1 }, traitPoles: { broadExplore: 1, autonomyDrive: 1 }, tag: '底气在跨界拆解力' } },
      { value: 'B', label: '不管换什么赛道，我都能很快摸透人的诉求、攒起靠谱队伍并拿下关键合作。', signal: { workObjects: { peopleOrg: 1, marketDeal: 1 }, traitPoles: { socialSpark: 1 }, tag: '底气在识人聚势与拿单力' } },
      { value: 'C', label: '不管做什么业务，只要交给我把关，就能把混乱理出秩序、守住品质和交付底线。', signal: { workObjects: { processRisk: 2 }, traitPoles: { guardOrder: 1 }, tag: '底气在建制控险与可靠交付' } },
    ],
  },
] as const;

export const CEILING_TRAIT_MAP = new Map(CEILING_TRAIT_POOL.map(q => [q.id, q]));
export const CEILING_TRAIT_BLOCKS: readonly TraitBlockId[] = ['B1', 'B2', 'B3', 'B4', 'B5'];

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

type TraitExposureProfile = {
  workObjects: Record<WorkObjectId, number>;
  orgStages: Record<OrgStageId, number>;
  traitPoles: Record<TraitPoleId, number>;
};

type QuestionExposureDelta = {
  workObjects: Array<[WorkObjectId, number]>;
  orgStages: Array<[OrgStageId, number]>;
  traitPoles: Array<[TraitPoleId, number]>;
};

const QUESTION_EXPOSURE_MAP = new Map<string, QuestionExposureDelta>();
for (const q of CEILING_TRAIT_POOL) {
  const qObjMax: Partial<Record<WorkObjectId, number>> = {};
  const qStageMax: Partial<Record<OrgStageId, number>> = {};
  const qPoleMax: Partial<Record<TraitPoleId, number>> = {};
  for (const opt of q.options) {
    if (opt.signal.workObjects) {
      for (const [k, v] of Object.entries(opt.signal.workObjects)) {
        const key = k as WorkObjectId;
        const weight = v ?? 0;
        if (weight > (qObjMax[key] ?? 0)) qObjMax[key] = weight;
      }
    }
    if (opt.signal.orgStages) {
      for (const [k, v] of Object.entries(opt.signal.orgStages)) {
        const key = k as OrgStageId;
        const weight = v ?? 0;
        if (weight > (qStageMax[key] ?? 0)) qStageMax[key] = weight;
      }
    }
    if (opt.signal.traitPoles) {
      for (const [k, v] of Object.entries(opt.signal.traitPoles)) {
        const key = k as TraitPoleId;
        const weight = v ?? 0;
        if (weight > (qPoleMax[key] ?? 0)) qPoleMax[key] = weight;
      }
    }
  }
  QUESTION_EXPOSURE_MAP.set(q.id, {
    workObjects: Object.entries(qObjMax) as Array<[WorkObjectId, number]>,
    orgStages: Object.entries(qStageMax) as Array<[OrgStageId, number]>,
    traitPoles: Object.entries(qPoleMax) as Array<[TraitPoleId, number]>,
  });
}

function applyExposureDelta(exp: TraitExposureProfile, id: string, sign: 1 | -1) {
  const delta = QUESTION_EXPOSURE_MAP.get(id);
  if (!delta) return;
  for (const [k, v] of delta.workObjects) exp.workObjects[k] += sign * v;
  for (const [k, v] of delta.orgStages) exp.orgStages[k] += sign * v;
  for (const [k, v] of delta.traitPoles) exp.traitPoles[k] += sign * v;
}

/** 计算一组抽题中每个工作对象、组织阶段与双极特质的理论最高可得权重（用于曝光率归一化与均衡抽题） */
export function computeTraitExposure(traitIds: readonly string[]): TraitExposureProfile {
  const exp: TraitExposureProfile = {
    workObjects: { dataModel: 0, peopleOrg: 0, productBuild: 0, processRisk: 0, marketDeal: 0 },
    orgStages: { zeroToOne: 0, oneToTen: 0, tenToHundred: 0 },
    traitPoles: {
      soloDeep: 0, socialSpark: 0, challengeRule: 0, guardOrder: 0,
      directCandor: 0, harmonyBridge: 0, broadExplore: 0, verticalCraft: 0,
      upsideBet: 0, downsideShield: 0, autonomyDrive: 0, clearTargetDrive: 0,
    },
  };
  for (const id of traitIds) applyExposureDelta(exp, id, 1);
  return exp;
}

function evaluateExposurePenalty(exp: TraitExposureProfile): number {
  let penalty = 0;

  let objMin = Infinity;
  let objMax = -Infinity;
  for (const v of Object.values(exp.workObjects)) {
    if (v < 6) penalty += (6 - v) * 120;
    if (v < objMin) objMin = v;
    if (v > objMax) objMax = v;
  }
  penalty += (objMax - objMin) * 6;

  let stMin = Infinity;
  let stMax = -Infinity;
  for (const v of Object.values(exp.orgStages)) {
    if (v < 10) penalty += (10 - v) * 100;
    if (v < stMin) stMin = v;
    if (v > stMax) stMax = v;
  }
  penalty += (stMax - stMin) * 4;

  for (const pair of TRAIT_BIPOLAR_PAIRS) {
    const left = exp.traitPoles[pair.left];
    const right = exp.traitPoles[pair.right];
    if (left < 4) penalty += (4 - left) * 90;
    if (right < 4) penalty += (4 - right) * 90;
    if (left + right < 8) penalty += (8 - (left + right)) * 110;
    penalty += Math.abs(left - right) * 6;
  }

  return penalty;
}

/** 分层均衡抽样：从 B1–B5 每块抽取 6 题（共 30 题），并通过 O(1) 增量同块局部替换把各工作对象、组织阶段与双极轴曝光差压到最低 */
export function drawCeilingTraitIds(random: () => number = Math.random): string[] {
  const chosenByBlock: string[][] = [];
  const reserveByBlock: string[][] = [];
  for (const block of CEILING_TRAIT_BLOCKS) {
    const shuffled = shuffle(
      CEILING_TRAIT_POOL.filter(q => q.block === block),
      random,
    ).map(q => q.id);
    chosenByBlock.push(shuffled.slice(0, 6));
    reserveByBlock.push(shuffled.slice(6));
  }

  const exp = computeTraitExposure(chosenByBlock.flat());
  let currentPenalty = evaluateExposurePenalty(exp);

  // 同块内贪心微调（最多 12 轮），保持 B1–B5 各 6 题的严格分层约束
  for (let pass = 0; pass < 12 && currentPenalty > 0; pass++) {
    let bestSwap: { b: number; ci: number; ri: number; penalty: number } | null = null;
    for (let b = 0; b < chosenByBlock.length; b++) {
      const chosen = chosenByBlock[b];
      const reserve = reserveByBlock[b];
      for (let ci = 0; ci < chosen.length; ci++) {
        const orig = chosen[ci];
        applyExposureDelta(exp, orig, -1);
        for (let ri = 0; ri < reserve.length; ri++) {
          const cand = reserve[ri];
          applyExposureDelta(exp, cand, 1);
          const p = evaluateExposurePenalty(exp);
          if (p < (bestSwap?.penalty ?? currentPenalty)) {
            bestSwap = { b, ci, ri, penalty: p };
          }
          applyExposureDelta(exp, cand, -1);
        }
        applyExposureDelta(exp, orig, 1);
      }
    }
    if (!bestSwap) break;
    const { b, ci, ri, penalty } = bestSwap;
    const orig = chosenByBlock[b][ci];
    const cand = reserveByBlock[b][ri];
    applyExposureDelta(exp, orig, -1);
    applyExposureDelta(exp, cand, 1);
    chosenByBlock[b][ci] = cand;
    reserveByBlock[b][ri] = orig;
    currentPenalty = penalty;
  }

  return chosenByBlock.flat();
}

export function resolveCeilingTraits(ids: readonly string[]): CeilingTraitQuestion[] {
  return ids.map(id => {
    const q = CEILING_TRAIT_MAP.get(id);
    if (!q) throw new Error(`未知特质权衡题编号：${id}`);
    return q;
  });
}

export type DeterministicTraitSummary = {
  answeredCount: number;
  workObjects: Array<{
    id: WorkObjectId;
    label: string;
    score: number;
    maxScore?: number;
    /** 曝光率归一化后的相对偏好占比（0–100） */
    share: number;
  }>;
  orgStages: Array<{
    id: OrgStageId;
    label: string;
    score: number;
    maxScore?: number;
    /** 曝光率归一化后的相对偏好占比（0–100） */
    share: number;
  }>;
  bipolarAxes: Array<{
    id: string;
    leftLabel: string;
    rightLabel: string;
    leftScore: number;
    rightScore: number;
    leftMaxScore?: number;
    rightMaxScore?: number;
    lowSample?: boolean;
    /** -100（强偏左）到 +100（强偏右）；样本不足时向中轴阻尼收敛 */
    balance: number;
    leaning: string;
  }>;
  topTags: string[];
};

const MIN_BIPOLAR_SAMPLE_SCORE = 4;

/** 纯确定性聚合模块 B 迫选向量：按已答题目理论最大权重做曝光率归一化，并对低样本双极轴自动降级，绝不参与潜能上限评分 */
export function computeDeterministicTraitSummary(
  traitIds: readonly string[],
  choices: Readonly<Record<string, string>>,
): DeterministicTraitSummary {
  const objRaw: Record<WorkObjectId, number> = { dataModel: 0, peopleOrg: 0, productBuild: 0, processRisk: 0, marketDeal: 0 };
  const stageRaw: Record<OrgStageId, number> = { zeroToOne: 0, oneToTen: 0, tenToHundred: 0 };
  const poleRaw: Record<TraitPoleId, number> = {
    soloDeep: 0, socialSpark: 0, challengeRule: 0, guardOrder: 0,
    directCandor: 0, harmonyBridge: 0, broadExplore: 0, verticalCraft: 0,
    upsideBet: 0, downsideShield: 0, autonomyDrive: 0, clearTargetDrive: 0,
  };
  const answeredIds: string[] = [];
  const tags: string[] = [];

  for (const id of traitIds) {
    const q = CEILING_TRAIT_MAP.get(id);
    const chosen = choices[id];
    if (!q || !chosen) continue;
    const option = q.options.find(o => o.value === chosen);
    if (!option) continue;
    answeredIds.push(id);
    tags.push(option.signal.tag);
    if (option.signal.workObjects) {
      for (const [k, v] of Object.entries(option.signal.workObjects)) {
        objRaw[k as WorkObjectId] += v ?? 0;
      }
    }
    if (option.signal.orgStages) {
      for (const [k, v] of Object.entries(option.signal.orgStages)) {
        stageRaw[k as OrgStageId] += v ?? 0;
      }
    }
    if (option.signal.traitPoles) {
      for (const [k, v] of Object.entries(option.signal.traitPoles)) {
        poleRaw[k as TraitPoleId] += v ?? 0;
      }
    }
  }

  const exposure = computeTraitExposure(answeredIds);

  const objRates = WORK_OBJECTS.map(item => {
    const score = objRaw[item.id];
    const maxScore = exposure.workObjects[item.id];
    const rate = maxScore > 0 ? score / maxScore : 0;
    return { item, score, maxScore, rate };
  });
  const objRateSum = objRates.reduce((acc, x) => acc + x.rate, 0) || 1;
  const workObjects = [...objRates]
    .sort((a, b) => (b.rate - a.rate) || (b.score - a.score))
    .map(({ item, score, maxScore, rate }) => ({
      id: item.id,
      label: item.label,
      score,
      maxScore,
      share: Math.round((rate / objRateSum) * 100),
    }));

  const stageRates = ORG_STAGES.map(item => {
    const score = stageRaw[item.id];
    const maxScore = exposure.orgStages[item.id];
    const rate = maxScore > 0 ? score / maxScore : 0;
    return { item, score, maxScore, rate };
  });
  const stageRateSum = stageRates.reduce((acc, x) => acc + x.rate, 0) || 1;
  const orgStages = [...stageRates]
    .sort((a, b) => (b.rate - a.rate) || (b.score - a.score))
    .map(({ item, score, maxScore, rate }) => ({
      id: item.id,
      label: item.label,
      score,
      maxScore,
      share: Math.round((rate / stageRateSum) * 100),
    }));

  const bipolarAxes = TRAIT_BIPOLAR_PAIRS.map(pair => {
    const leftScore = poleRaw[pair.left];
    const rightScore = poleRaw[pair.right];
    const leftMaxScore = exposure.traitPoles[pair.left];
    const rightMaxScore = exposure.traitPoles[pair.right];
    const leftRate = leftMaxScore > 0 ? leftScore / leftMaxScore : 0;
    const rightRate = rightMaxScore > 0 ? rightScore / rightMaxScore : 0;
    const rateSum = leftRate + rightRate;
    const rawBalance = rateSum === 0 ? 0 : Math.round(((rightRate - leftRate) / rateSum) * 100);
    const totalScore = leftScore + rightScore;
    const lowSample = totalScore < MIN_BIPOLAR_SAMPLE_SCORE || leftMaxScore < 2 || rightMaxScore < 2;

    const balance = lowSample
      ? Math.round(rawBalance * Math.min(1, totalScore / MIN_BIPOLAR_SAMPLE_SCORE) * 0.45)
      : rawBalance;

    let leaning: string;
    if (lowSample) {
      if (totalScore === 0 || Math.abs(rawBalance) < 15) {
        leaning = `${pair.leftLabel}与${pair.rightLabel}样本偏少，倾向尚不明显`;
      } else {
        leaning = `样本偏少，略偏「${rawBalance < 0 ? pair.leftLabel : pair.rightLabel}」（参考权重较低）`;
      }
    } else if (Math.abs(balance) < 15) {
      leaning = `${pair.leftLabel}与${pair.rightLabel}相对均衡`;
    } else if (Math.abs(balance) < 40) {
      leaning = `温和偏向「${balance < 0 ? pair.leftLabel : pair.rightLabel}」`;
    } else {
      leaning = `明显偏向「${balance < 0 ? pair.leftLabel : pair.rightLabel}」`;
    }

    return {
      id: pair.id,
      leftLabel: pair.leftLabel,
      rightLabel: pair.rightLabel,
      leftScore,
      rightScore,
      leftMaxScore,
      rightMaxScore,
      lowSample,
      balance,
      leaning,
    };
  });

  return { answeredCount: answeredIds.length, workObjects, orgStages, bipolarAxes, topTags: tags };
}
