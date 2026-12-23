/** Extract readable mail text without rendering sender-provided HTML. Keep block boundaries for labelled fields. */
export function mailHtmlText(value: string): string {
  return value.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|tr|section|article|h[1-6])\s*>/gi, "\n")
    .replace(/<\/(?:td|th)\s*>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ")
    .replace(/&#(x[\da-f]+|\d+);/gi, (entity, digits: string) => {
      const code = digits[0].toLowerCase() === "x" ? Number.parseInt(digits.slice(1), 16) : Number(digits);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : entity;
    })
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&")
    .replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function mailApplicationFields(...bodies: string[]): string {
  const lines = bodies.flatMap(body => body.normalize("NFKC").split(/\r\n?|\n/u))
    .map(line => line.trim()).filter(line => /^(?:平台投递|投递|应聘|申请)(?:岗位|职位)\s*:/u.test(line));
  return [...new Set(lines)].join("\n");
}
