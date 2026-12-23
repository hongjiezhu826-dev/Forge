import type { QualificationLevel, QualificationStandard } from "../app/qualification/types";
import { P_LEVEL_CODES } from "../app/qualification/parameters";

export const QUALIFICATION_PARAMETER_REVISION = 3;
export const P_SEQUENCE_STANDARD_ID = "STD-P-SEQUENCE-2026-08";
export const LEGACY_DEMO_STANDARD_IDS = new Set(["STD-HRBP-2026", "STD-TA-2026"]);

type PLevelInput = {
  level: string;
  decisionGrade: number;
  title: string;
  decisionScope: string;
  qualificationCode: string;
  qualificationName: string;
  dimensions: string[];
  requirements: string[];
};

const pLevels: PLevelInput[] = [
  {
    level: "P1",
    decisionGrade: 3,
    title: "实习生/管培生",
    decisionScope: "主要在本人的团队",
    qualificationCode: "L1",
    qualificationName: "学徒/基础",
    dimensions: ["知识与经验", "工作内容与指令"],
    requirements: [
      "通常需要专科及以上学历，或同等的可提供知识并接触到基本理论原则概念的工作经验",
      "从事协助性和基础性工作，使用现有程序来解决常规或标准问题，接受他人的指令，指导和指示",
    ],
  },
  {
    level: "P2",
    decisionGrade: 4,
    title: "助理专员",
    decisionScope: "主要在本人的团队",
    qualificationCode: "L1",
    qualificationName: "学徒/基础",
    dimensions: ["知识与经验", "工作内容与指令"],
    requirements: [
      "通常需要专科及以上学历，或同等的可提供知识并接触到基本理论原则概念的工作经验",
      "从事协助性和基础性工作，使用现有程序来解决常规或标准问题，接受他人的指令，指导和指示",
    ],
  },
  {
    level: "P3",
    decisionGrade: 5,
    title: "专员",
    decisionScope: "主要在本人的团队",
    qualificationCode: "L2",
    qualificationName: "高级",
    dimensions: ["岗位知识与任务", "流程运用", "工作指导"],
    requirements: [
      "初步掌握所在岗位的知识和技能，从事例行的业务或职能工作，工作遵循清楚的任务描述或指示",
      "能够运用流程或工作手册，解决程序化问题",
      "需要他人的指导",
    ],
  },
  {
    level: "P4",
    decisionGrade: 6,
    title: "高级专员",
    decisionScope: "主要在密切合作的团队",
    qualificationCode: "L2",
    qualificationName: "高级",
    dimensions: ["岗位知识与任务", "流程运用", "工作指导"],
    requirements: [
      "初步掌握所在岗位的知识和技能，从事例行的业务或职能工作，工作遵循清楚的任务描述或指示",
      "能够运用流程或工作手册，解决程序化问题",
      "需要他人的指导",
    ],
  },
  {
    level: "P5",
    decisionGrade: 7,
    title: "师",
    decisionScope: "主要在密切合作的团队",
    qualificationCode: "L3",
    qualificationName: "专业",
    dimensions: ["专业知识与服务", "工作自主", "问题解决"],
    requirements: [
      "具备本专业某方面的的知识和技能，运用成熟的流程和标准，提供常规的产品或服务",
      "在少量指导下，能够独立完成工作",
      "能够解决常规问题，并能运用已有的流程或先例分析出可能的解决方案",
    ],
  },
  {
    level: "P6",
    decisionGrade: 8,
    title: "顾问",
    decisionScope: "主要在密切合作的团队",
    qualificationCode: "L4",
    qualificationName: "精深",
    dimensions: ["专业深度与经验", "独立工作与指导", "复杂问题解决"],
    requirements: [
      "具备一定深度、广度的专业知识和经验",
      "能够独立工作，在组织内部为资浅员工提供资源和指导",
      "能够运用自身知识技能、经验和先例解决复杂问题",
    ],
  },
  {
    level: "P7",
    decisionGrade: 9,
    title: "专家",
    decisionScope: "主要在某一专业的一部分（管理多位资深专业人员或经理人员）",
    qualificationCode: "L5",
    qualificationName: "专家",
    dimensions: ["专业影响", "战略问题解决", "专业领导"],
    requirements: [
      "在行业或专业领域内被公认专家和意见领袖",
      "主动识别和解决影响业务管理和业务方向的复杂问题，并影响公司战略",
      "带领和推动专业范围内多领域的项目和工作任务",
    ],
  },
];

function toQualificationLevel(input: PLevelInput, applicableJobLevels: string[]): QualificationLevel {
  return {
    level: input.qualificationCode,
    applicableJobLevels,
    title: input.qualificationName,
    decisionGrade: input.decisionGrade,
    decisionScope: input.decisionScope,
    qualificationCode: input.qualificationCode,
    qualificationName: input.qualificationName,
    summary: `${input.qualificationCode} ${input.qualificationName}任职资格｜适用职级 ${applicableJobLevels.join(" / ")}`,
    requirements: input.requirements.map((description, index) => ({
      id: `PSEQ-${input.level}-${input.qualificationCode}-${String(index + 1).padStart(2, "0")}`,
      dimension: input.dimensions[index] ?? `任职资格要求 ${index + 1}`,
      description,
      evidence: "员工档案或附件中的可核验证据",
    })),
  };
}

export function createPSequenceStandard(updatedAt = new Date().toISOString()): QualificationStandard {
  const qualificationLevels = [...new Map(pLevels.map((item) => [item.qualificationCode, item])).entries()]
    .map(([qualificationCode, item]) => toQualificationLevel(
      item,
      pLevels.filter((candidate) => candidate.qualificationCode === qualificationCode).map((candidate) => candidate.level),
    ));
  return {
    id: P_SEQUENCE_STANDARD_ID,
    jobFamily: "专业序列（P）",
    position: "专业序列通用标准",
    sequenceCode: "P",
    sequenceName: "专业序列",
    sourceName: "1-职位职级与任职资格.xlsx",
    version: "V2026.08",
    status: "published",
    levels: qualificationLevels,
    attachments: [],
    updatedAt,
  };
}

if (pLevels.some((item, index) => item.level !== P_LEVEL_CODES[index])) {
  throw new Error("P 序列参数不是连续的 P1—P7。");
}
