import { SaxesParser } from "saxes";

export type OfferTemplateSlot = {
  /** Exact text of one reviewed paragraph in the fixed source document. */
  paragraph: string;
  replacements: ReadonlyArray<{ from: string; to: string }>;
};

const digits = "零壹贰叁肆伍陆柒捌玖";
function fourDigits(value: number): string {
  const units = ["仟", "佰", "拾", ""];
  let result = "", zero = false;
  for (let place = 0; place < 4; place++) {
    const digit = Math.floor(value / 10 ** (3 - place)) % 10;
    if (!digit) { if (result) zero = true; continue; }
    if (zero) result += "零";
    result += digits[digit] + units[place];
    zero = false;
  }
  return result;
}

/** Canonical yuan input, without floating point rounding or guessed precision. */
export function amountInChinese(value: string): string {
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value)) throw new Error("薪资金额格式无效。");
  const [integer, fraction = ""] = value.split(".");
  const amount = Number(integer);
  const groups = [Math.floor(amount / 100000000), Math.floor(amount / 10000) % 10000, amount % 10000];
  let result = "", skipped = false;
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index];
    if (!group) { if (result) skipped = true; continue; }
    if (result && (skipped || group < 1000)) result += "零";
    result += fourDigits(group) + ["亿", "万", ""][index];
    skipped = false;
  }
  result = (result || "零") + "元";
  const [jiao, fen] = fraction.padEnd(2, "0");
  if (jiao === "0" && fen === "0") return result + "整";
  if (jiao !== "0") result += digits[Number(jiao)] + "角";
  else if (amount && fen !== "0") result += "零";
  if (fen !== "0") result += digits[Number(fen)] + "分";
  return result;
}

function validateXml(xml: string): void {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("模板包含不支持的 XML 声明。");
  const parser = new SaxesParser({ xmlns: false });
  parser.on("error", () => { throw new Error("模板 XML 无效。"); });
  parser.write('<root>' + xml.replace(/^\s*<\?xml[^?]*\?>/, "") + '</root>').close();
}
function decodeText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_match, entity: string) => {
    if (entity[0] === "#") return String.fromCodePoint(parseInt(entity.slice(entity[1] === "x" ? 2 : 1), entity[1] === "x" ? 16 : 10));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[entity];
  });
}
function encodeText(text: string): string {
  if (text.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error("模板填入内容无效。");
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function textNodes(paragraph: string) {
  let offset = 0;
  return [...paragraph.matchAll(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g)].map(match => {
    const text = decodeText(match[2]);
    const node = { match, text, start: offset, end: offset + text.length };
    offset += text.length;
    return node;
  });
}
function replaceOnce(paragraph: string, from: string, to: string): string {
  encodeText(to);
  const nodes = textNodes(paragraph), text = nodes.map(node => node.text).join("");
  const start = text.indexOf(from), end = start + from.length;
  if (!from || start < 0 || text.indexOf(from, start + 1) >= 0) throw new Error("模板字段缺失或重复，请核对固定模板。");
  let output = paragraph;
  // Work backwards so unchanged runs, properties and graphics retain their exact source bytes.
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index];
    if (node.end <= start || node.start >= end) continue;
    const prefix = node.text.slice(0, Math.max(0, start - node.start));
    const suffix = node.text.slice(Math.min(node.text.length, end - node.start));
    const replacement = prefix + (node.start <= start ? to : "") + suffix;
    const opening = node.match[1].replace(/\s+xml:space=(?:"[^"]*"|'[^']*')/, "").replace(/>$/, ' xml:space="preserve">');
    const position = node.match.index!;
    output = output.slice(0, position) + opening + encodeText(replacement) + node.match[3] + output.slice(position + node.match[0].length);
  }
  return output;
}

/** Changes reviewed text slots only; ZIP parts, drawings, formatting and sections stay intact. */
export function replaceOfferTemplateSlots(xml: string, slots: readonly OfferTemplateSlot[]): string {
  validateXml(xml);
  let output = xml;
  for (const slot of slots) {
    const matches = [...output.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].filter(match =>
      textNodes(match[0]).map(node => node.text).join("") === slot.paragraph);
    if (matches.length !== 1) throw new Error("模板段落缺失或重复，请核对固定模板。");
    const match = matches[0];
    if ((match[0].match(/<w:p(?:\s|>)/g) || []).length !== 1) throw new Error("模板字段位于复杂文本框中，需单独核对。");
    let paragraph = match[0];
    for (const replacement of slot.replacements) paragraph = replaceOnce(paragraph, replacement.from, replacement.to);
    output = output.slice(0, match.index!) + paragraph + output.slice(match.index! + match[0].length);
  }
  validateXml(output);
  return output;
}
