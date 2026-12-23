import type { QualificationWorkspaceData } from "../../app/qualification/types";
import { createPSequenceStandard, P_SEQUENCE_STANDARD_ID, QUALIFICATION_PARAMETER_REVISION } from "../qualificationPSequence";

function dateFrom(base: Date, days: number) {
  const value = new Date(base);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function createQualificationDemoWorkspace(referenceAt = new Date()): QualificationWorkspaceData {
  const now = referenceAt.toISOString();
  const today = new Date(`${now.slice(0, 10)}T00:00:00.000Z`);
  // 保留完整的历史评审快照，演示标准不回填到现行标准库。
  const pSequenceStandard = createPSequenceStandard(dateFrom(today, -18));
  const standardAttachment = {
    id: "MAT-STD-HRBP-01",
    name: "HRBP任职资格标准V3.2.pdf",
    size: 1_864_320,
    type: "application/pdf",
    status: "ready" as const,
    excerpt: "适用于事业部HRBP岗位，覆盖业务理解、组织诊断、人才机制与经营协同四个维度。",
    uploadedAt: dateFrom(today, -93),
  };
  const legacyStandards: QualificationWorkspaceData["standards"] = [
    {
      id: "STD-HRBP-2026",
      jobFamily: "人力资源",
      position: "HRBP",
      version: "V3.2",
      status: "published",
      attachments: [standardAttachment],
      updatedAt: dateFrom(today, -18),
      levels: [
        {
          level: "P3",
          summary: "能在指导下完成单一业务单元的人力资源运营与问题响应。",
          requirements: [
            { id: "HRBP-P3-01", dimension: "业务理解", description: "理解所支持业务的客户、流程和核心经营指标", evidence: "业务复盘记录或经营数据解读材料" },
            { id: "HRBP-P3-02", dimension: "方案交付", description: "能独立交付招聘、绩效或人才盘点中的一项基础方案", evidence: "已落地方案及复盘记录" },
            { id: "HRBP-P3-03", dimension: "协同影响", description: "能与业务主管建立稳定协作节奏并闭环常规问题", evidence: "例会纪要、问题闭环记录或主管反馈" },
          ],
        },
        {
          level: "P4",
          summary: "能围绕业务问题形成跨模块方案，并以数据验证组织改善结果。",
          requirements: [
            { id: "HRBP-P4-01", dimension: "业务洞察", description: "从经营目标与组织数据识别关键人才或组织问题", evidence: "含数据口径的问题诊断报告" },
            { id: "HRBP-P4-02", dimension: "组织诊断", description: "主导一次覆盖组织、岗位或人才的系统诊断并形成优先级", evidence: "诊断报告、访谈记录和管理层确认" },
            { id: "HRBP-P4-03", dimension: "机制建设", description: "设计并推动跨模块人才机制落地，形成可复用规则", evidence: "制度方案、落地数据和复盘结论" },
            { id: "HRBP-P4-04", dimension: "经营协同", description: "影响业务负责人作出关键人才决策并跟踪业务结果", evidence: "决策纪要、行动清单和结果指标" },
          ],
        },
        {
          level: "P5",
          summary: "能牵引事业部级组织能力建设，并沉淀可复制的方法和治理机制。",
          requirements: [
            { id: "HRBP-P5-01", dimension: "战略解码", description: "将业务战略转化为组织能力与人才议程", evidence: "年度人才战略及经营会评审记录" },
            { id: "HRBP-P5-02", dimension: "复杂变革", description: "牵引跨部门组织变革并处理关键利益相关方分歧", evidence: "变革方案、治理记录与结果复盘" },
            { id: "HRBP-P5-03", dimension: "专业引领", description: "沉淀被多个业务单元采用的专业方法或机制", evidence: "方法手册、推广范围与应用成效" },
          ],
        },
      ],
    },
    {
      id: "STD-TA-2026",
      jobFamily: "人力资源",
      position: "招聘专家",
      version: "V2.1",
      status: "published",
      attachments: [],
      updatedAt: dateFrom(today, -26),
      levels: [
        {
          level: "P3",
          summary: "能独立负责常规岗位招聘，保证过程质量与交付节奏。",
          requirements: [
            { id: "TA-P3-01", dimension: "需求澄清", description: "将用人需求转化为清晰、可验证的岗位画像", evidence: "岗位画像与业务确认记录" },
            { id: "TA-P3-02", dimension: "渠道运营", description: "按岗位特点选择渠道并跟踪转化效率", evidence: "渠道数据与周期复盘" },
            { id: "TA-P3-03", dimension: "结构化评估", description: "基于统一标准组织面试并记录证据", evidence: "面试记录与评分表" },
          ],
        },
        {
          level: "P4",
          summary: "能解决关键岗位招聘问题，并建立可复用的人才获取机制。",
          requirements: [
            { id: "TA-P4-01", dimension: "人才地图", description: "围绕关键岗位形成持续更新的人才地图", evidence: "人才地图、触达记录与更新机制" },
            { id: "TA-P4-02", dimension: "复杂招聘", description: "主导稀缺或关键岗位招聘并管理多方决策", evidence: "关键岗位交付案例与复盘" },
            { id: "TA-P4-03", dimension: "效能分析", description: "基于漏斗和质量数据优化招聘策略", evidence: "漏斗分析、改进行动与结果对比" },
            { id: "TA-P4-04", dimension: "机制沉淀", description: "建立被团队使用的招聘标准、工具或治理节奏", evidence: "制度工具、培训记录和采用数据" },
          ],
        },
      ],
    },
  ];

  void legacyStandards;

  const employees: QualificationWorkspaceData["employees"] = [
    {
      id: "EMP-1008",
      name: "示例人员1",
      department: "智能制造事业部",
      position: "HRBP",
      currentJobLevel: "P3",
      currentLevel: "L2",
      targetLevel: "L2",
      summary: "负责智能制造事业部约420人的组织与人才工作，近一年重点支持研发组织调整与关键岗位盘点。",
      experiences: ["2024年至今：智能制造事业部HRBP，建立月度组织数据复盘机制", "2022—2024年：人力资源专员，负责绩效与员工关系运营"],
      achievements: ["主导研发序列人才盘点，关键岗位继任覆盖率由48%提升至71%", "协同业务完成两轮组织调整，三个月内核心人员流失率保持在目标内"],
      certifications: ["组织发展与人才盘点实务认证"],
      qualificationHistory: [
        { id: "QREC-REV-EMP-1008-L2", reviewId: "REV-EMP-1008-L2", standardId: P_SEQUENCE_STANDARD_ID, standardVersion: "V2026.08", position: "HRBP", level: "L2", conclusion: "conditional", reviewer: "任职资格评委会", note: "有条件通过，六个月内补充机制复用范围及经营结果证据。", decidedAt: dateFrom(today, -7) },
      ],
      materials: [
        { id: "MAT-EMP-1008-01", name: "示例人员1职业生涯档案.pdf", size: 932_144, type: "application/pdf", status: "ready", excerpt: "包含研发序列人才盘点、组织调整及经营例会协同案例。", uploadedAt: dateFrom(today, -12) },
      ],
      updatedAt: dateFrom(today, -5),
    },
    {
      id: "EMP-1016",
      name: "示例人员3",
      department: "企业服务事业部",
      position: "招聘专家",
      currentJobLevel: "P4",
      currentLevel: "L2",
      targetLevel: "L2",
      summary: "负责企业服务关键岗位招聘与招聘运营，持续优化人才地图和面试质量。",
      experiences: ["2023年至今：招聘专家，负责产品、销售及交付管理岗位", "2020—2023年：高级招聘顾问，服务企业软件行业客户"],
      achievements: ["搭建销售管理人才地图，关键岗位平均招聘周期缩短21%", "统一结构化面试评分表并完成32名面试官培训"],
      certifications: ["结构化面试官认证", "人才寻访顾问认证"],
      qualificationHistory: [
        { id: "QREC-REV-EMP-1016-L2", reviewId: "REV-EMP-1016-L2", standardId: P_SEQUENCE_STANDARD_ID, standardVersion: "V2026.08", position: "招聘专家", level: "L2", conclusion: "conditional", reviewer: "任职资格评委会", note: "当前任职资格继续有效，需按发展计划完成人才地图和面试标准化改进。", decidedAt: dateFrom(today, -190) },
      ],
      materials: [
        { id: "MAT-EMP-1016-01", name: "2025关键岗位招聘复盘.xlsx", size: 284_672, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", status: "ready", excerpt: "含招聘漏斗、关键岗位周期和入职后质量跟踪。", uploadedAt: dateFrom(today, -34) },
      ],
      updatedAt: dateFrom(today, -9),
    },
    {
      id: "EMP-1023",
      name: "示例人员2",
      department: "海外业务部",
      position: "HRBP",
      currentJobLevel: "P3",
      currentLevel: "L2",
      targetLevel: "L2",
      summary: "负责海外业务部日常人力支持，已独立承担人才盘点运营，正在补充组织诊断与经营协同经验。",
      experiences: ["2025年至今：海外业务部HRBP，支持约180人团队", "2023—2025年：招聘与员工关系专员"],
      achievements: ["完成海外销售岗位能力盘点并推动三项人员调整", "将月度人力数据报表交付周期由5天缩短至2天"],
      certifications: [],
      qualificationHistory: [],
      materials: [
        { id: "MAT-EMP-1023-01", name: "示例人员2任职资格申报材料.docx", size: 418_816, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", status: "needs-review", excerpt: "材料已提取，组织诊断过程与业务决策影响证据需要补充。", uploadedAt: dateFrom(today, -3) },
      ],
      updatedAt: dateFrom(today, -2),
    },
  ];

  const reviews: QualificationWorkspaceData["reviews"] = [
    {
      id: "REV-EMP-1008-L2",
      employeeId: "EMP-1008",
      standardId: P_SEQUENCE_STANDARD_ID,
      targetLevel: "L2",
      status: "completed",
      conclusion: "conditional",
      reviewer: "任职资格评委会",
      calibrationNote: "同意有条件通过。六个月内补充机制复用范围及经营结果证据。",
      standardSnapshot: structuredClone(pSequenceStandard),
      employeeSnapshot: { ...structuredClone(employees[0]), qualificationHistory: [] },
      capturedAt: dateFrom(today, -12),
      strengths: ["人才盘点与组织调整案例完整，能够把组织问题转化为行动", "与业务负责人保持稳定的经营协同节奏"],
      gaps: ["人才机制尚未证明可跨团队复用", "经营指标改善与本人贡献的因果证据仍需补充"],
      updatedAt: dateFrom(today, -7),
      items: [
        { id: "REV-1008-01", dimension: "业务洞察", requirement: "从经营目标与组织数据识别关键人才或组织问题", systemStatus: "met", finalStatus: "met", evidence: "研发序列盘点报告引用关键岗位继任覆盖率与人员风险数据。", note: "证据充分。" },
        { id: "REV-1008-02", dimension: "组织诊断", requirement: "主导一次覆盖组织、岗位或人才的系统诊断并形成优先级", systemStatus: "met", finalStatus: "met", evidence: "组织调整方案包含访谈、岗位分析、优先级及管理层确认。", note: "经评委复核保持满足。" },
        { id: "REV-1008-03", dimension: "机制建设", requirement: "设计并推动跨模块人才机制落地，形成可复用规则", systemStatus: "partial", finalStatus: "partial", evidence: "已形成月度人才风险复盘机制，但目前仅在研发团队运行。", note: "需证明跨团队复用。" },
        { id: "REV-1008-04", dimension: "经营协同", requirement: "影响业务负责人作出关键人才决策并跟踪业务结果", systemStatus: "partial", finalStatus: "partial", evidence: "有人员调整决策纪要和流失率跟踪，业务结果归因仍需补充。", note: "六个月后复核。" },
      ],
    },
    {
      id: "REV-EMP-1016-L2",
      employeeId: "EMP-1016",
      standardId: P_SEQUENCE_STANDARD_ID,
      targetLevel: "L2",
      status: "completed",
      conclusion: "conditional",
      reviewer: "任职资格评委会",
      calibrationNote: "当前任职资格继续有效，人才地图更新机制与面试标准一致性纳入发展计划。",
      standardSnapshot: structuredClone(pSequenceStandard),
      employeeSnapshot: { ...structuredClone(employees[1]), qualificationHistory: [] },
      capturedAt: dateFrom(today, -194),
      strengths: ["关键岗位招聘交付稳定，能用漏斗数据复盘效能", "已形成结构化面试工具并完成面试官培训"],
      gaps: ["人才地图的定期更新与应用反馈机制仍需固化", "面试评分一致性需要持续校准并跟踪入职质量"],
      updatedAt: dateFrom(today, -190),
      items: [
        { id: "REV-1016-01", dimension: "人才地图", requirement: "围绕关键岗位形成持续更新的人才地图", systemStatus: "partial", finalStatus: "partial", evidence: "已建立销售管理人才地图，但定期更新节奏尚未完全固化。", note: "纳入 IDP 持续跟踪。" },
        { id: "REV-1016-02", dimension: "复杂招聘", requirement: "主导稀缺或关键岗位招聘并管理多方决策", systemStatus: "met", finalStatus: "met", evidence: "关键销售管理岗位交付案例与周期数据完整。", note: "证据充分。" },
        { id: "REV-1016-03", dimension: "效能分析", requirement: "基于漏斗和质量数据优化招聘策略", systemStatus: "met", finalStatus: "met", evidence: "复盘材料包含渠道漏斗、周期和入职后质量跟踪。", note: "证据充分。" },
        { id: "REV-1016-04", dimension: "机制沉淀", requirement: "建立被团队使用的招聘标准、工具或治理节奏", systemStatus: "partial", finalStatus: "partial", evidence: "评分工具已发布并完成培训，一致性效果仍需持续跟踪。", note: "纳入 IDP 持续跟踪。" },
      ],
    },
    {
      id: "REV-EMP-1023-L2",
      employeeId: "EMP-1023",
      standardId: P_SEQUENCE_STANDARD_ID,
      targetLevel: "L2",
      status: "calibration",
      conclusion: "pending",
      reviewer: "",
      calibrationNote: "待业务负责人和专业评委共同校准。",
      standardSnapshot: structuredClone(pSequenceStandard),
      employeeSnapshot: structuredClone(employees[2]),
      capturedAt: dateFrom(today, -3),
      strengths: ["基础运营数据准确，人才盘点动作能够按期闭环"],
      gaps: ["缺少系统组织诊断过程证据", "尚未提供影响关键业务决策的闭环案例"],
      updatedAt: dateFrom(today, -1),
      items: [
        { id: "REV-1023-01", dimension: "业务洞察", requirement: "从经营目标与组织数据识别关键人才或组织问题", systemStatus: "partial", finalStatus: "partial", evidence: "提供月度人力数据与销售岗位能力盘点，但尚未与经营目标形成完整映射。", note: "待校准。" },
        { id: "REV-1023-02", dimension: "组织诊断", requirement: "主导一次覆盖组织、岗位或人才的系统诊断并形成优先级", systemStatus: "insufficient", finalStatus: "insufficient", evidence: "材料仅呈现盘点结果，缺少访谈、诊断假设与优先级形成过程。", note: "请补充原始诊断材料。" },
        { id: "REV-1023-03", dimension: "机制建设", requirement: "设计并推动跨模块人才机制落地，形成可复用规则", systemStatus: "gap", finalStatus: "gap", evidence: "现有案例以单次项目交付为主，未见持续运行的机制。", note: "建议纳入发展计划。" },
        { id: "REV-1023-04", dimension: "经营协同", requirement: "影响业务负责人作出关键人才决策并跟踪业务结果", systemStatus: "insufficient", finalStatus: "insufficient", evidence: "三项人员调整有结果记录，但缺少本人影响决策的证据。", note: "待业务负责人确认。" },
      ],
    },
  ];

  const idps: QualificationWorkspaceData["idps"] = [
    {
      id: "IDP-EMP-1008-2026",
      employeeId: "EMP-1008",
      reviewId: "REV-EMP-1008-L2",
      status: "active",
      startDate: dateFrom(today, -6),
      endDate: dateFrom(today, 174),
      updatedAt: dateFrom(today, -1),
      actions: [
        { id: "IDPA-1008-01", gap: "人才机制跨团队复用", category: "实践任务", title: "将月度人才风险复盘机制推广至产品与交付团队", owner: "示例人员1", dueDate: dateFrom(today, 84), completionStandard: "至少两个团队连续运行三期，并形成采用反馈和修订记录", progress: 35, evidence: "已完成产品团队首期试运行。", status: "in-progress" },
        { id: "IDPA-1008-02", gap: "经营结果归因", category: "导师辅导", title: "完成组织措施与经营指标的归因复盘", owner: "示例人员1", dueDate: dateFrom(today, 145), completionStandard: "提交经业务负责人确认的复盘，明确基线、措施、结果与边界", progress: 10, evidence: "已与导师确认复盘口径。", status: "in-progress" },
      ],
    },
    {
      id: "IDP-EMP-1016-2026",
      employeeId: "EMP-1016",
      reviewId: "REV-EMP-1016-L2",
      status: "completed",
      startDate: dateFrom(today, -185),
      endDate: dateFrom(today, -5),
      updatedAt: dateFrom(today, -4),
      actions: [
        { id: "IDPA-1016-01", gap: "关键岗位人才地图更新机制", category: "实践任务", title: "建立销售管理人才地图季度更新机制", owner: "示例人员3", dueDate: dateFrom(today, -65), completionStandard: "完成两次季度更新，覆盖率达到目标并形成触达记录", progress: 100, evidence: "已完成两次更新，覆盖目标公司87家、候选人126名。", status: "completed" },
        { id: "IDPA-1016-02", gap: "面试标准一致性", category: "知识沉淀", title: "发布结构化面试评分工具并完成面试官校准", owner: "示例人员3", dueDate: dateFrom(today, -12), completionStandard: "完成工具发布、30名以上面试官培训及一致性复盘", progress: 100, evidence: "评分表已发布，32名面试官完成培训与校准。", status: "completed" },
      ],
    },
  ];

  return {
    version: 1,
    parameterRevision: QUALIFICATION_PARAMETER_REVISION,
    standards: [],
    employees,
    reviews,
    idps,
    trash: [],
    audit: [
      { id: "AUD-DEMO-01", actor: "系统初始化", action: "create_demo_workspace", entityType: "workspace", entityId: "qualification", detail: "创建任职资格全链路演示数据。", createdAt: now },
    ],
  };
}
