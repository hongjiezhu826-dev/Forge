const nonBodyElements = new Set(["head", "title", "script", "style", "noscript", "template", "iframe", "object", "svg"]);
const rawTextElements = new Set(["script", "style", "title", "iframe", "noscript"]);
const blockElements = new Set(["br", "h1", "h2", "h3", "h4", "h5", "h6", "p", "div", "section", "article", "header", "footer", "li", "tr", "blockquote", "pre", "hr", "dt", "dd"]);
const entities: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntity(_: string, name: string): string {
  if (name[0] !== "#") return entities[name];
  const hex = name[1].toLowerCase() === "x";
  const value = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
  return value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff) ? "\ufffd" : String.fromCodePoint(value);
}

export function extractHtmlTextOnServer(rawHtml: string): string {
  // Scan the original string once. Keep quoted attributes and raw-text contents out of the text stream.
  const tags = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  const hidden: string[] = [];
  const parts: string[] = [];
  let start = 0;
  for (let match = tags.exec(rawHtml); match; match = tags.exec(rawHtml)) {
    if (!hidden.length) parts.push(rawHtml.slice(start, match.index));
    const name = match[2]?.toLowerCase();
    const closing = match[1] === "/";
    if (!closing && rawTextElements.has(name)) {
      const end = new RegExp("</" + name + "\\s*>", "ig");
      end.lastIndex = tags.lastIndex;
      tags.lastIndex = end.exec(rawHtml) ? end.lastIndex : rawHtml.length;
    } else if (nonBodyElements.has(name)) {
      if (closing) {
        if (hidden.at(-1) === name) hidden.pop();
      } else if (!(name === "svg" && match[0].endsWith("/>"))) hidden.push(name);
    } else if (!closing && name === "body" && hidden.at(-1) === "head") {
      hidden.pop();
    } else if (!hidden.length) {
      if (blockElements.has(name)) parts.push("\n");
      else if (closing && (name === "td" || name === "th")) parts.push("\t");
    }
    start = tags.lastIndex;
  }
  if (!hidden.length) parts.push(rawHtml.slice(start));
  return parts.join("")
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#\d+|#[xX][\da-fA-F]+);/g, decodeEntity)
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n").map((line) => line.trimEnd()).filter(Boolean).join("\n")
    .trim();
}
