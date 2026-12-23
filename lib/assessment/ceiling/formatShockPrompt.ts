export type ShockContextBlock = {
  text: string;
  bullets?: string[];
};

export type FormattedShockPrompt = {
  contextBlocks: ShockContextBlock[];
  questionLead: string;
  questions: string[];
};

const QUESTION_LEAD_RE =
  /(?:所以想问|请针对以上[^：:\n]{0,12}(?:回答|说明)|请你?(?:回答|说明)|请问|需要你回答|请说明|请回答)\s*[：:]\s*/;

const INLINE_ARABIC_Q_RE = /(?:^|[\n。！？；;：:\s])(?:[（(]?([1-4])[）).、])\s*/g;
const INLINE_CN_Q_RE = /(?:^|[\n。！？；;：:\s])([一二三四])[、，,.）)]\s*/g;
const CN_NUM_ORDER: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4 };

function cleanMarkdownNoise(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/^#{1,4}\s+/gm, '')
    .trim();
}

function splitSequentialMarkers(
  text: string,
  pattern: RegExp,
  toIndex: (token: string) => number,
): { prefix: string; items: string[] } | null {
  const regex = new RegExp(pattern.source, pattern.flags);
  const matches: Array<{ idx: number; markerStart: number; contentStart: number; num: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const num = toIndex(m[1]);
    // 跳过匹配前缀里的标点/空白，定位到编号本身起始处
    const full = m[0];
    const tokenOffset = full.indexOf(m[1]);
    const leadChar = tokenOffset > 0 && /[（(]/.test(full[tokenOffset - 1]) ? tokenOffset - 1 : tokenOffset;
    const markerStart = m.index + leadChar;
    matches.push({
      idx: matches.length,
      markerStart,
      contentStart: m.index + full.length,
      num,
    });
  }
  if (matches.length < 2) return null;

  // 找到从 1 开始的连续递增序列（允许正文末尾匹配）
  for (let start = matches.length - 2; start >= 0; start--) {
    if (matches[start].num !== 1) continue;
    const seq = [matches[start]];
    let expected = 2;
    for (let j = start + 1; j < matches.length; j++) {
      if (matches[j].num === expected) {
        seq.push(matches[j]);
        expected += 1;
      }
    }
    if (seq.length >= 2) {
      const prefix = text.slice(0, seq[0].markerStart).trim();
      const items = seq.map((entry, idx) => {
        const end = idx + 1 < seq.length ? seq[idx + 1].markerStart : text.length;
        return text.slice(entry.contentStart, end).trim();
      });
      if (items.every(item => item.length >= 6)) {
        return { prefix, items };
      }
    }
  }
  return null;
}

function extractQuestions(cleaned: string): { contextText: string; questionLead: string; questions: string[] } {
  // 1. 优先识别显式引导语（如「请回答：」「请说明：」「所以想问：」）
  const leadMatch = QUESTION_LEAD_RE.exec(cleaned);
  if (leadMatch) {
    const beforeLead = cleaned.slice(0, leadMatch.index).trim();
    const leadText = leadMatch[0].trim();
    const afterLead = cleaned.slice(leadMatch.index + leadMatch[0].length).trim();

    const byArabic = splitSequentialMarkers(afterLead, INLINE_ARABIC_Q_RE, Number);
    if (byArabic && byArabic.items.length >= 2) {
      const mergedContext = [beforeLead, byArabic.prefix].filter(Boolean).join('\n\n');
      return { contextText: mergedContext, questionLead: leadText, questions: byArabic.items };
    }

    const byCn = splitSequentialMarkers(afterLead, INLINE_CN_Q_RE, t => CN_NUM_ORDER[t] ?? 0);
    if (byCn && byCn.items.length >= 2) {
      const mergedContext = [beforeLead, byCn.prefix].filter(Boolean).join('\n\n');
      return { contextText: mergedContext, questionLead: leadText, questions: byCn.items };
    }

    // 引导语后按换行或问号拆分多个问题
    const lines = afterLead
      .split(/\n+/)
      .map(l => l.replace(/^(?:[-•*]|\d+[.)）、]|（\d+）|\(\d+\)|[一二三四][、，.])\s*/, '').trim())
      .filter(Boolean);
    if (lines.length >= 2) {
      return { contextText: beforeLead, questionLead: leadText, questions: lines };
    }
  }

  // 2. 无显式引导语，但在全文中出现连续的 1）2）3） 或 一、二、三、 编号问题
  const arabicDirect = splitSequentialMarkers(cleaned, INLINE_ARABIC_Q_RE, Number);
  if (arabicDirect && arabicDirect.items.length >= 2 && arabicDirect.items.some(i => /[？?]$/.test(i))) {
    return {
      contextText: arabicDirect.prefix.replace(/[：:]\s*$/, '').trim(),
      questionLead: '请回答：',
      questions: arabicDirect.items,
    };
  }
  const cnDirect = splitSequentialMarkers(cleaned, INLINE_CN_Q_RE, t => CN_NUM_ORDER[t] ?? 0);
  if (cnDirect && cnDirect.items.length >= 2 && cnDirect.items.some(i => /[？?]$/.test(i))) {
    return {
      contextText: cnDirect.prefix.replace(/[：:]\s*$/, '').trim(),
      questionLead: '请回答：',
      questions: cnDirect.items,
    };
  }

  // 3. 无编号但末尾连续出现 2–4 个问句（典型无换行文字墙）
  const sentences = cleaned
    .split(/(?<=[。！？?])\s*|\n+/)
    .map(s => s.trim())
    .filter(Boolean);
  let trailingQuestions = 0;
  for (let i = sentences.length - 1; i >= 0; i--) {
    if (/[？?]$/.test(sentences[i])) {
      trailingQuestions += 1;
    } else {
      break;
    }
  }
  if (trailingQuestions >= 2 && trailingQuestions <= 4 && sentences.length > trailingQuestions) {
    const contextSentences = sentences.slice(0, sentences.length - trailingQuestions);
    const contextText = contextSentences.join('');
    if (contextText.length >= 30) {
      return {
        contextText,
        questionLead: '请针对以上变化回答：',
        questions: sentences.slice(sentences.length - trailingQuestions),
      };
    }
  }

  return { contextText: cleaned, questionLead: '', questions: [] };
}

function splitLongParagraph(paragraph: string): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];
  if (trimmed.length <= 50) return [trimmed];

  // 先在「初判回顾」与「反转新事实」的自然转折句号处拆开
  const pivotRe = /。(?=(?:但|然而|不过|试运行|现场|开场|结果|突然|刚开干|你刚|你按|方案刚|活动开场|矛盾集中在|更棘手的是))/;
  const pivotMatch = pivotRe.exec(trimmed);
  const parts: string[] = [];
  if (pivotMatch && pivotMatch.index >= 12 && trimmed.length - pivotMatch.index >= 25) {
    parts.push(trimmed.slice(0, pivotMatch.index + 1).trim());
    parts.push(trimmed.slice(pivotMatch.index + 1).trim());
  } else {
    parts.push(trimmed);
  }

  // 对仍然偏长（> 150 字）的段落，在靠近中段的句号处温和切分一次，避免大段视觉压迫
  const result: string[] = [];
  for (const part of parts) {
    if (part.length <= 150) {
      result.push(part);
      continue;
    }
    const target = Math.floor(part.length / 2);
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 35; i < part.length - 35; i++) {
      if (part[i] === '。') {
        const dist = Math.abs(i - target);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
    }
    if (bestIdx > 0) {
      result.push(part.slice(0, bestIdx + 1).trim());
      result.push(part.slice(bestIdx + 1).trim());
    } else {
      result.push(part);
    }
  }
  return result.filter(Boolean);
}

function parseContextBlocks(contextText: string): ShockContextBlock[] {
  const rawParagraphs = contextText
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean);

  const blocks: ShockContextBlock[] = [];
  for (const para of rawParagraphs) {
    // 识别事实段落中的 ①... ②...（③...）分点变化
    const firstCircle = para.indexOf('①');
    const secondCircle = para.indexOf('②');
    if (firstCircle >= 0 && secondCircle > firstCircle) {
      const leadPart = para.slice(0, firstCircle).trim();
      const bulletPart = para.slice(firstCircle);
      const bullets = bulletPart
        .split(/(?=[①②③④⑤])/)
        .map(item =>
          item
            .replace(/^[①②③④⑤]\s*/, '')
            .replace(/[；;]\s*$/, '')
            .trim(),
        )
        .filter(Boolean);
      const leadChunks = leadPart ? splitLongParagraph(leadPart) : [];
      if (leadChunks.length > 1) {
        for (let i = 0; i < leadChunks.length - 1; i++) {
          blocks.push({ text: leadChunks[i] });
        }
        blocks.push({ text: leadChunks[leadChunks.length - 1], bullets });
      } else {
        blocks.push({ text: leadChunks[0] ?? '', bullets });
      }
      continue;
    }

    for (const chunk of splitLongParagraph(para)) {
      blocks.push({ text: chunk });
    }
  }
  return blocks;
}

/**
 * 将前提反转题（含历史无换行 AI 文本与标准结构化文本）整理为清晰可读的「情境变化 + 问题清单」结构。
 */
export function formatShockPrompt(raw: string): FormattedShockPrompt {
  const cleaned = cleanMarkdownNoise(raw);
  if (!cleaned) return { contextBlocks: [], questionLead: '', questions: [] };

  const { contextText, questionLead, questions } = extractQuestions(cleaned);
  const contextBlocks = parseContextBlocks(contextText);
  return {
    contextBlocks,
    questionLead,
    questions,
  };
}
