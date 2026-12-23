export type BehaviorOption={value:number;label:string};
export type BehaviorQuestion={id:string;text:string;instruction?:string;kind:'tradeoff'|'frequency';options:readonly BehaviorOption[]};
export {BEHAVIOR_QUESTIONS_V2,BEHAVIOR_QUESTIONS_V3} from './behaviorQuestionsLegacy';
export {BEHAVIOR_QUESTIONS_V4} from './behaviorQuestionsV4';

// Version 5 preserves the wording supplied in 个人潜能测评题库_优化版.xlsx.
// Option values are identifiers, not ability scores; saved answers retain their original version.
export const BEHAVIOR_GROUPS:readonly {title:string;questions:readonly BehaviorQuestion[]}[]=[
  {
    "title": "第一组：任务中的选择",
    "questions": [
      {
        "id": "b01",
        "text": "面对一项此前从未涉足且时间紧迫的全新任务，你首先采取的行动是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "先着手完成一小部分，通过初步尝试排查潜在问题。"
          },
          {
            "value": 2,
            "label": "先厘清核心约束与关键条件，再规划具体的推进方案。"
          },
          {
            "value": 3,
            "label": "先向有过类似经验的人请教交流，获取参考建议。"
          },
          {
            "value": 4,
            "label": "先明确最终交付标准与人员分工，再按部就班推进。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b02",
        "text": "当手头的方案已基本可用，此时你又产生了一个新思路，你会将剩余时间主要投入到何处？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "聚焦完善现有方案的细节，将新想法留待未来合适时机验证。"
          },
          {
            "value": 2,
            "label": "尝试实践新想法，并在现有方案上适当减少部分细节打磨。"
          },
          {
            "value": 3,
            "label": "与相关人员共同商议，权衡利弊后决定采用哪套方案。"
          },
          {
            "value": 4,
            "label": "仅在局部尝试引入新想法，其余主体部分仍维持原方案。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b03",
        "text": "当有人对你的做法提出异议却未指明具体问题所在时，你首先是如何应对的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "请对方列举具体实例，以便进一步明确问题与诉求。"
          },
          {
            "value": 2,
            "label": "先独自复盘思考、整理思路，过后再与对方沟通回应。"
          },
          {
            "value": 3,
            "label": "先阐述自己当初的考量与逻辑，再共同探讨对方的意见。"
          },
          {
            "value": 4,
            "label": "先主动对某一处细节进行调整，观察效果后再向对方反馈。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b04",
        "text": "当过去行之有效的方法在新任务中未能取得预期成效时，你采取的首要举措是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "对比分析当前情境与以往经验的异同，寻找失效原因。"
          },
          {
            "value": 2,
            "label": "整体维持原方法，仅针对最影响成效的关键环节做针对性调整。"
          },
          {
            "value": 3,
            "label": "学习并引入一套全新的方法，在实践中检验其实际效果。"
          },
          {
            "value": 4,
            "label": "请资深或有经验的人观察自己的操作过程，协助指导改进。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b05",
        "text": "当任务推进到中途既定计划突遭变动时，你首先是如何调整应对的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "优先保全此前承诺的核心交付物，其余非核心部分再行调整。"
          },
          {
            "value": 2,
            "label": "围绕新目标重新梳理优先级，及时中止不再需要的环节。"
          },
          {
            "value": 3,
            "label": "第一时间向协作人员说明变动背景，充分协商达成共识后再推进。"
          },
          {
            "value": 4,
            "label": "先快速交付一个可用的阶段性过渡版本，待局势明朗后再深化完善。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b06",
        "text": "当团队内部各持己见而事项进度不容拖延时，你是如何促成实质行动的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "优先折中采纳一个各方都能接受的最大公约数方案。"
          },
          {
            "value": 2,
            "label": "对争议部分进行小范围快速测试验证，无争议部分照常推进。"
          },
          {
            "value": 3,
            "label": "请该领域的专业人士或核心决策者拍板定夺，后续再复盘成效。"
          },
          {
            "value": 4,
            "label": "充分梳理并讲透各方案的利弊与依据，在此基础上凝聚共识做出决策。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b07",
        "text": "在持续练习或业务投入一段时间后遇到瓶颈、进步明显放缓，你接下来的应对举措是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "保持原有的训练节奏与投入，耐心观察一段时期。"
          },
          {
            "value": 2,
            "label": "适当压缩练习时长，将精力用于寻找新方法或寻求导师点拨。"
          },
          {
            "value": 3,
            "label": "变换练习的形式或切入角度，以重新激发自身的持续动力。"
          },
          {
            "value": 4,
            "label": "暂时降低该事项的精力投入，优先转战处理眼下更紧迫的事务。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b08",
        "text": "当手头有多项皆具价值的任务可自由排定次序时，你通常会优先选择哪一类？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "目标清晰明确、执行路径成熟，能较快交付确定结果的任务。"
          },
          {
            "value": 2,
            "label": "包含未知领域、探索空间较大，可尝试全新思路或方法的任务。"
          },
          {
            "value": 3,
            "label": "涉及跨部门或人际协同，需要大家共同商讨推进的任务。"
          },
          {
            "value": 4,
            "label": "能够独立沉浸钻研、适合静心打磨细节与品质的任务。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b25",
        "text": "临近交付截止时间时收到了两条相互矛盾的关键信息，你首先是如何处理的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "优先核实对最终结论影响最大的那条信息，其余疑问暂缓处理。"
          },
          {
            "value": 2,
            "label": "在方案中包容两种可能性，同时准备双重应对预案。"
          },
          {
            "value": 3,
            "label": "选用试错成本与影响面较小的方案小步推进，视反馈再做研判。"
          },
          {
            "value": 4,
            "label": "第一时间寻求知情人士或具备全局视角的人协同判断。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b26",
        "text": "推进工作需要外部协作，但你对对方并无直接调度管理权时，你首先采取的策略是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "率先完成自己能主导的部分，带着阶段性成果与进展再寻求对方配合。"
          },
          {
            "value": 2,
            "label": "主动了解对方当前的工作负荷与优先级，据此灵活调整自己的协作诉求。"
          },
          {
            "value": 3,
            "label": "明确梳理各自的权责边界与产出标准，就时间节点达成明确约定。"
          },
          {
            "value": 4,
            "label": "借助双方均信任的第三方或关键协调人出面协助沟通撮合。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b27",
        "text": "当一位资历尚浅的新成员对你习以为常的常规做法提出异议时，你首先是如何回应的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "耐心阐释该做法背后的演进背景、逻辑依据及适用的先决条件。"
          },
          {
            "value": 2,
            "label": "抱持开放倾听态度，主动询问对方观察到了什么问题及具体构想。"
          },
          {
            "value": 3,
            "label": "划出一块局部试验区域，鼓励对方按其思路亲自尝试并检验效果。"
          },
          {
            "value": 4,
            "label": "引导对方共同回到最终目标与当前现状，围绕交付结果展开对齐。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b28",
        "text": "当你计划尝试一套新方法，但若未做好可能对他人造成连带影响时，你是如何统筹安排的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "严格划定隔离范围，先在不影响大局的小模块中做封闭试点。"
          },
          {
            "value": 2,
            "label": "提前征询相关各方的风险承受度与顾虑，共同协商适宜的尝试时机。"
          },
          {
            "value": 3,
            "label": "先在沙盒或模拟场景中完整推演演练，再评估是否实际推行。"
          },
          {
            "value": 4,
            "label": "本次任务仍选用稳妥的成熟方案，待外部条件与环境更充分时再行探索。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      }
    ]
  },
  {
    "title": "第二组：工作与学习方式",
    "questions": [
      {
        "id": "b09",
        "text": "某项任务取得了令人满意的成果，但在复盘时间十分有限的情况下，你优先反思的是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "自己做对了哪些关键动作，未来可以沉淀为标准化经验？"
          },
          {
            "value": 2,
            "label": "外部客观条件或他人的关键支持起到了哪些促成作用？"
          },
          {
            "value": 3,
            "label": "整个过程中最具阻力或消耗最大的痛点在哪，下次如何优化减负？"
          },
          {
            "value": 4,
            "label": "团队各方的沟通配合效果如何，未来怎样让协同流程更加顺畅？"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b10",
        "text": "发现了一套值得借鉴的新技能或新方法，但当前手头工作已高度饱和时，你是如何权衡处理的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "先将其记录入待办或知识库，待后续工作节奏放缓后再系统学习。"
          },
          {
            "value": 2,
            "label": "见缝插针地在当前手头的边缘微小任务中尝试应用该方法。"
          },
          {
            "value": 3,
            "label": "主动找同行或资深人士交流探讨，探寻其实际应用场景与价值收益。"
          },
          {
            "value": 4,
            "label": "先将其与自己现行的方法进行利弊对照，审慎评估是否值得投入尝试。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b11",
        "text": "一项本已驾轻就熟的常规工作，处理时却感到持续耗竭或心力交瘁，你首先尝试的化解方式是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "采用时间块集中处理以减少任务切换损耗，完成后彻底休息休整。"
          },
          {
            "value": 2,
            "label": "投入时间改造工作流或引入工具模板，力求减少低效的机械重复。"
          },
          {
            "value": 3,
            "label": "与相关负责人或团队沟通，重新协商工作边界或职责分工。"
          },
          {
            "value": 4,
            "label": "暂维持原有做法，主动削减其余非必要事务以平稳度过当前阶段。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b12",
        "text": "新加入一个陌生的团队环境时，你首先通过什么途径融入并熟悉这里的工作准则与协作节奏？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "先默默观察团队成员的互动与行事风格，形成基本认知后再发表见解。"
          },
          {
            "value": 2,
            "label": "主动向熟悉团队脉络的资深同事请教咨询，快速获取关键信息。"
          },
          {
            "value": 3,
            "label": "认领一项微小具体的任务，在“边做边学”中快速熟悉工作节奏。"
          },
          {
            "value": 4,
            "label": "系统查阅过往的文档记录、项目归档与阶段成果，带着问题针对性求证。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b13",
        "text": "临近截止时间突然获知新信息提示原定决策可能存在实质性偏差，你首先采取的行动是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "优先评估该信息对最终结果的影响程度，若有重大风险宁可申请部分延期交付。"
          },
          {
            "value": 2,
            "label": "如期提交可用版本，同时在成果中诚实批注存疑点并后续跟进核实。"
          },
          {
            "value": 3,
            "label": "紧急召集相关利益方或搭档同步状况，共同决议后续应对策略。"
          },
          {
            "value": 4,
            "label": "快速构思备用应急方案，同步对新信息的真实性与可靠性展开核实。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b14",
        "text": "协作伙伴的行事风格与解决路径与你截然不同但双方均能取得良好成效，你们维系高效合作的方式是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "保持彼此的方法独立性，重点规范交付标准与协作交接节点。"
          },
          {
            "value": 2,
            "label": "深入对比两套做法的优劣，提炼整合出一套标准化的协同流程。"
          },
          {
            "value": 3,
            "label": "交叉互换部分工作模块，通过亲身体验对方的方法以促进理解融合。"
          },
          {
            "value": 4,
            "label": "重新划定分工板块，让双方最大限度聚焦各自所擅长的领域与方式。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b15",
        "text": "一项你倾注心血的重要任务已推进较长时间却迟迟未见突破性成果，你是如何评估是否继续投入的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "设立明确的阶段性截止期限，在此之前保持常规投入，届满再作评估。"
          },
          {
            "value": 2,
            "label": "收缩目标范围，集中资源验证其中最核心的一步能否跑通。"
          },
          {
            "value": 3,
            "label": "引入外部视角的专业建议与中立反馈，据此重估项目的可行性。"
          },
          {
            "value": 4,
            "label": "暂缓推进节奏，系统盘点个人的精力承受度与潜在的机会成本。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b16",
        "text": "在没有紧急任务施压、拥有完全自主支配的时间段内，你主要将精力用于：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "集中清理收尾手头未结的琐碎事务，为后续工作扫清障碍。"
          },
          {
            "value": 2,
            "label": "探索研究一个纯粹出于好奇的议题，即便短期内无直接功利产出。"
          },
          {
            "value": 3,
            "label": "与志同道合的人深入交流，或共同推进一项彼此关注的事务。"
          },
          {
            "value": 4,
            "label": "享受独处时光，专注磨砺某项专业技能或精雕细琢个人产出。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b29",
        "text": "他人的成熟方法已被验证非常有效，但你所面临的具体情境与之存在客观差异时，你是如何进行借鉴落地的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "照其核心步骤在小范围内先行试跑，在实际碰撞中识别情境差异。"
          },
          {
            "value": 2,
            "label": "深入探究其底层生效机制与逻辑，再重新设计契合自身现状的方案。"
          },
          {
            "value": 3,
            "label": "邀请有该方法实操经验的人共同参与，联合完成本地化适配改造。"
          },
          {
            "value": 4,
            "label": "仅模块化裁剪当前立即可用的局部要点，其余流程维持现状不变。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b30",
        "text": "你精心完成的工作产出（如方案/工具/文档），使用者却反馈体验不佳或不顺手时，你首先采取的做法是：",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "现场观察或访谈对方在使用中遭遇阻碍的具体环节，据此重塑设计。"
          },
          {
            "value": 2,
            "label": "补充详尽的操作指引或亲自演示标准流程，引导其建立正确使用习惯。"
          },
          {
            "value": 3,
            "label": "明确该产出的核心目标客群定位，优先满足关键主流受众的本质诉求。"
          },
          {
            "value": 4,
            "label": "快速迭代一个极简版本，让使用者对比测试以明确其真实偏好。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b31",
        "text": "某项工作你驾轻就熟且备受认可，但长期承接让你倍感精力透支，且外部依然希望你持续负责，你是如何协调安排的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "继续承接，但严格把控连续投入的时长，主动为自己预留恢复周期。"
          },
          {
            "value": 2,
            "label": "仅亲自掌舵最依赖专业经验的核心模块，将标准模块赋能辅导他人承接。"
          },
          {
            "value": 3,
            "label": "与团队或主管沟通引入轮岗机制，或主动争取降低个人的承接频次。"
          },
          {
            "value": 4,
            "label": "答应继续承接，同时以此争取接手另一项更具挑战或更感兴趣的新任务。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      },
      {
        "id": "b32",
        "text": "当你对掌握某项技能怀有强烈愿望，但现行的训练机制与学习方式让你感到枯燥排斥时，你是如何维持学习进程的？",
        "instruction": "请基于你的实际经历作答，选择与你真实做法最贴近的一项。",
        "kind": "tradeoff",
        "options": [
          {
            "value": 1,
            "label": "恪守现有训练机制坚持一段周期，待积累一定量变后再评估是否变更。"
          },
          {
            "value": 2,
            "label": "紧扣核心学习目标不变，主动探索并切换为一种更具驱动力的练习模式。"
          },
          {
            "value": 3,
            "label": "寻找同行伙伴结成互助学习小组，借由同侪陪伴与协同打卡提升动力。"
          },
          {
            "value": 4,
            "label": "适度调低练习频次，将主要精力重新倾斜至当下更亟需处理的关键事务。"
          },
          {
            "value": 0,
            "label": "未曾遇到过类似情境，或记忆模糊。"
          }
        ]
      }
    ]
  },
  {
    "title": "第三组：近期行为",
    "questions": [
      {
        "id": "b17",
        "text": "收到不同的意见或质疑后，你有几次会先独自沉淀思考，待理清思路后再与对方继续沟通？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b18",
        "text": "在探索推行一套全新方法时，你有几次会先做局部试点或小范围验证，再正式全面铺开？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b19",
        "text": "在顺利交付一项关键任务后，你有几次仍会主动驻留、持续钻研其中未解或可优化的深层问题？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b20",
        "text": "在技能学习或业务实践遭遇瓶颈时，你有几次会先主动寻求他人指导交流，再继续投入练习？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b21",
        "text": "当既定方案遭遇外部突发变动时，你有几次能够紧守最核心的关键目标，仅对次要环节进行柔性调整？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b22",
        "text": "在高效完成了一件驾轻就熟的常规事务后，你有几次强烈希望未来能减少承接此类纯熟练度的工作？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b23",
        "text": "在接触到跨领域或外部行业的有效方法时，你有几次能敏锐迁移其核心思路，跨界应用至当前的任务中？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b24",
        "text": "在推进一项自己怀有长远热情的自我探索或项目中，你有几次完全无需外部督促，始终依循自驱节奏自主推进？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b33",
        "text": "当最终结果与初始预期产生较大偏差时，你有几次会主动反省：是否自己最初在因果归因或核心假设上存在盲区？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b34",
        "text": "在向他人传授方法或技能时，你有几次会先给予对方实操试错空间，再根据其具体卡点动态调整教学策略？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b35",
        "text": "在日程可完全自主支配的情况下，你有几次曾特意开辟出一段深度不受打扰的“专注时间”，用于沉浸式思考特定课题？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      },
      {
        "id": "b36",
        "text": "将已成型的方案、工具或产出交付他人使用后，你有几次会基于使用者的实质反馈，对其核心逻辑或主要内容进行重大调整？",
        "instruction": "请仅回顾近三个月内发生的、最近三次类似经历进行作答。",
        "kind": "frequency",
        "options": [
          {
            "value": 1,
            "label": "0 次（均未出现）"
          },
          {
            "value": 2,
            "label": "1 次"
          },
          {
            "value": 3,
            "label": "2 次"
          },
          {
            "value": 4,
            "label": "3 次（每次皆如此）"
          },
          {
            "value": 0,
            "label": "类似经历不足 3 次，或记忆模糊"
          }
        ]
      }
    ]
  }
];
export const BEHAVIOR_QUESTIONS:readonly BehaviorQuestion[]=BEHAVIOR_GROUPS.flatMap(group=>group.questions);
export const behaviorGroupIndex=(id:string)=>BEHAVIOR_GROUPS.findIndex(group=>group.questions.some(q=>q.id===id));

// Stable per assessment, so reloads never move a selected answer. Frequency scales keep their order.
export function orderedBehaviorOptions(question:BehaviorQuestion,seed:string):readonly BehaviorOption[]{
 if(question.kind==='frequency')return question.options;
 const hash=(value:string)=>{let n=2166136261;for(const c of value)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;};
 return [...question.options.filter(o=>o.value!==0)].sort((a,b)=>hash(`${seed}:${question.id}:${a.value}`)-hash(`${seed}:${question.id}:${b.value}`)).concat(question.options.filter(o=>o.value===0));
}
