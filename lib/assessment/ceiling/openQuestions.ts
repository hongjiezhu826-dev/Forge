export type CeilingOpenPartSpec = {
  key: string;
  label: string;
  prompt: string;
  placeholder: string;
  minLength: number;
  maxLength: number;
};

export type CeilingOpenQuestionSpec = {
  id: 'c1_obsession' | 'c2_falsified' | 'c3_resource_energy';
  title: string;
  subtitle: string;
  prompt: string;
  placeholder: string;
  minLength: number;
  /** 拆分式开放题的子输入框定义（如 c3_resource_energy） */
  parts?: readonly CeilingOpenPartSpec[];
  /** AI 自动追问超时或异常时的温和兜底追问 */
  fallbackFollowUpPrompt: string;
  /** 内部评分映射 */
  targetDimensions: readonly ('conceptual' | 'transfer' | 'calibration' | 'driveSlope')[];
};

export const CEILING_OPEN_QUESTIONS: readonly CeilingOpenQuestionSpec[] = [
  {
    id: 'c1_obsession',
    title: '无外压下的长期深挖',
    subtitle: '不限工作或业余，150–300 字讲清真实经过即可，重事实和瓶颈突破、不看文采',
    prompt:
      '抛开公司考核、KPI 和别人催促，过去几年里有没有一件事（业余爱好、副业、技术钻研、生活研究或顺手折腾的小项目都可以），是没人逼你、但你自己主动琢磨了很久并且明显越做越深的？请讲清楚：1）你最早是怎么迷上的？2）中间卡在什么具体瓶颈上，你是怎么一步步突破的？3）最后留下了什么拿得出手的成品、记录或自己总结的方法？（如果没有持续很久的事，也可以如实写最近一次让你主动深挖超过两周的事。）',
    placeholder: '可以写工作之外的真实投入，讲清最早怎么入坑、卡在什么具体瓶颈上怎么突破，以及最后留下的具体成品或方法（150–300 字即可）…',
    minLength: 80,
    fallbackFollowUpPrompt: '这件事里最让你卡壳、差点做不下去的一个具体瓶颈是什么？你最后换了什么办法绕过去，留下了什么可以拿出来复用的成品或方法？',
    targetDimensions: ['driveSlope', 'transfer'],
  },
  {
    id: 'c2_falsified',
    title: '一次高确信判断被事实推翻',
    subtitle: '《成长的斜率》经典探测题：重点看第一反应诚实度、认知转弯与新习惯落地',
    prompt:
      '回想一个你曾经非常笃定的看法或做法（关于做事方式、对人的判断、某个选择或经验规律都可以），但后来被事实证明完全错了或只对了一半。请讲清楚：1）当时是什么具体反例让你意识到不对的？2）你第一反应是先找理由辩解，还是很快推翻了旧看法？3）后来你具体改掉了哪条习惯或判断标准，在另一件事上有没有真正派上用场？',
    placeholder: '写清原本笃信什么、碰到什么具体打脸事实、当时真实第一反应怎么转弯，以及后来具体改掉哪条判断习惯并用在了哪件新事上（150–300 字即可）…',
    minLength: 80,
    fallbackFollowUpPrompt: '刚碰到这个反例时，你心里的第一反应是先替自己找理由，还是很快承认错了？后来你具体改掉了哪一条判断标准，在哪一件新事情里真正派上了用场？',
    targetDimensions: ['calibration', 'transfer'],
  },
  {
    id: 'c3_resource_energy',
    title: '极简资源破局与真实能量反差',
    subtitle: '分两项独立作答：先写缺资源破局，再对比“越干越有劲”与“擅长但掏空”两件具体事',
    prompt:
      '请分别回答下面两个问题：\n第一部分：讲一次手头缺预算、缺现成流程或缺人手，但你靠自己想办法硬摸出一条路的小经历（哪怕只是生活中的一次复杂安排）。\n第二部分：对比两件真实发生过的具体事——一件“做完反而更有精神、还想继续琢磨”，另一件“别人觉得你做得很溜，但你做完却只想逃离或很空虚”。这两件事在任务本身或环境条件上，最核心的差别是什么？',
    placeholder: '第一段写缺条件时的破局做法；第二段对比“越干越有电”和“擅长但很消耗”的两件具体事，点出最核心的环境/任务差别…',
    minLength: 100,
    parts: [
      {
        key: 'resourceBreakthrough',
        label: '第一部分：缺资源时的硬破局经历',
        prompt:
          '讲一次手头缺预算、缺现成流程或缺人手，但你靠自己想办法硬摸出一条路的小经历（哪怕只是生活中的一次复杂安排）：当时卡在什么硬限制？你用了什么绕路或替代办法？最后跑出了什么具体结果？',
        placeholder: '写清当时缺什么硬条件、你具体用什么低成本替代方案破局，以及最后拿到的实际结果（100–250 字即可）…',
        minLength: 40,
        maxLength: 2000,
      },
      {
        key: 'energyContrast',
        label: '第二部分：越干越有劲 vs 擅长但掏空的真实反差',
        prompt:
          '对比两件真实发生过的具体事：一件“做完反而更有精神、还想继续琢磨”，另一件“别人觉得你做得很溜，但你做完却只想逃离或很空虚”。请写出两件具体事例，并点出它们在任务本身或环境条件上最核心的差别。',
        placeholder: '分别举出一件“越干越有劲”和一件“擅长但越干越累”的具体事例，再点出最核心的任务/环境差别（100–250 字即可）…',
        minLength: 40,
        maxLength: 2000,
      },
    ],
    fallbackFollowUpPrompt: '能再具体举一件“别人觉得你做得很顺手，但你自己干完其实很掏空、不想再碰”的真实小事吗？它和你越做越有精神的那件事，最核心的差别在哪里？',
    targetDimensions: ['conceptual', 'driveSlope'],
  },
] as const;

export const CEILING_OPEN_QUESTION_MAP = new Map(CEILING_OPEN_QUESTIONS.map(q => [q.id, q]));

export type CeilingOpenAnswerLike = {
  answer?: string;
  subAnswers?: Record<string, string>;
};

/** 将拆分式开放题的子答案按清晰标题拼接成统一文本，供评卷模型、遥测与导出复用 */
export function composeOpenSubAnswers(
  spec: CeilingOpenQuestionSpec,
  subAnswers?: Readonly<Record<string, string>>,
): string {
  if (!spec.parts || !subAnswers) return '';
  const blocks: string[] = [];
  for (const part of spec.parts) {
    const val = (subAnswers[part.key] ?? '').trim();
    if (val) blocks.push(`【${part.label}】\n${val}`);
  }
  return blocks.join('\n\n');
}

/** 判断一道开放题是否满足最低可提交/可核验长度（同时兼容拆分双框与历史单框） */
export function isOpenAnswerReady(spec: CeilingOpenQuestionSpec, state?: CeilingOpenAnswerLike): boolean {
  if (!state) return false;
  if (spec.parts && state.subAnswers) {
    return spec.parts.every(part => (state.subAnswers?.[part.key]?.trim().length ?? 0) >= part.minLength);
  }
  return (state.answer?.trim().length ?? 0) >= 30;
}

export type OpenAnswerGapAssessment = {
  needsFollowUp: boolean;
  missingHints: string[];
};

/** 确定性开放题证据缺口检测：只在主回答简略或漏掉关键考察要素时自动触发 1 轮温和追问，证据齐备则免打扰直接通过 */
export function assessOpenAnswerGap(
  spec: CeilingOpenQuestionSpec,
  state?: CeilingOpenAnswerLike,
): OpenAnswerGapAssessment {
  const answer = (state?.answer ?? '').trim();
  const compactLen = answer.replace(/\s+/g, '').length;
  const missingHints: string[] = [];

  if (spec.id === 'c1_obsession') {
    if (compactLen < 120) {
      missingHints.push('整体经历偏简略，建议补清持续时间、中途瓶颈与最终结果');
    }
    if (!/(?:瓶颈|卡点|卡在|卡住|困难|难题|弯路|失败|报错|踩坑|试错|推翻|重构|调试|突破|攻克|解决)/.test(answer)) {
      missingHints.push('尚未写清中途遇到的具体瓶颈以及怎么绕过或突破');
    }
    if (!/(?:成品|作品|工具|系统|脚本|模板|文档|笔记|记录|手册|清单|方法|模型|框架|流程|指南|上线|跑通|总结|产出|沉淀|版本|方案)/.test(answer)) {
      missingHints.push('尚未写清最后留下的可检验成品、记录或沉淀方法');
    }
  } else if (spec.id === 'c2_falsified') {
    if (compactLen < 120) {
      missingHints.push('整体复盘偏简略，建议补清打脸事实、第一反应与后续落地验证');
    }
    if (!/(?:事实|数据|结果|反例|推翻|打脸|发现|验证|复盘|反馈|失败|出错|偏差|不对|错了|失效|崩|踩坑)/.test(answer)) {
      missingHints.push('尚未写清推翻原看法的具体客观反例或事实');
    }
    if (!/(?:第一反应|第一念头|辩解|找借口|找理由|不服|抵触|防御|硬撑|嘴硬|纠结|烦躁|震惊|羞愧|脸红|心态|内心|坦诚|承认|认账|转弯|冷静下来|复盘才|觉得自己)/.test(answer)) {
      missingHints.push('尚未写清刚看到反例时的真实第一反应（先找理由辩解还是很快推翻）');
    }
    if (!/(?:改掉|改成|建立|新增|习惯|标准|清单|规则|原则|底线)/.test(answer) || !/(?:另一次|另一件|另一场|另一回|新项目|后来帮|之后帮|半年后|之后在|后来在|复用|派上用场|再次用到|套用到|迁移)/.test(answer)) {
      missingHints.push('尚未写清后来具体改掉了哪条硬标准，以及在另一件事上是否真正派上用场');
    }
  } else if (spec.id === 'c3_resource_energy') {
    const sub = state?.subAnswers;
    const p1 = (sub?.resourceBreakthrough ?? '').trim();
    const p2 = (sub?.energyContrast ?? '').trim();
    if (sub) {
      if (p1.replace(/\s+/g, '').length < 65) {
        missingHints.push('第一部分（缺资源破局）偏简略，可补充硬限制条件、替代做法与实际结果');
      }
      if (p2.replace(/\s+/g, '').length < 70) {
        missingHints.push('第二部分（真实能量反差）偏简略，可补足两件具体事例与核心差别');
      }
    } else if (compactLen < 180) {
      missingHints.push('两段内容偏简略，可补足缺资源破局做法与两类能量反差具体事例');
    }
    const energyText = p2 || answer;
    if (!/(?:有精神|有劲|来电|兴奋|心流|上瘾|越做越|越干越|投入|顺手|爽|充沛|开心|成就感|热情)/.test(energyText)) {
      missingHints.push('尚未写出让你做完反而更有精神、还想继续琢磨的具体事例');
    }
    if (!/(?:掏空|逃离|空虚|很累|心累|消耗|厌烦|排斥|枯燥|煎熬|硬扛|应付|没意思|不想干|耗电|麻木|无力)/.test(energyText)) {
      missingHints.push('尚未写出“别人觉得擅长但自己做完很掏空/想逃离”的具体事例');
    }
    if (!/(?:差别|区别|不同|原因|本质|自主|控制|反馈|重复|创造|空间|边界|确定|意义|规则|单调|沟通|拉扯)/.test(energyText)) {
      missingHints.push('尚未点出这两类事在任务结构或环境条件上的最核心差别');
    }
  }

  return { needsFollowUp: missingHints.length > 0, missingHints };
}
