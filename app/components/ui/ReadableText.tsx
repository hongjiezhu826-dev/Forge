import "./readable-text.css";

type Item = { marker: string; body: string };
type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "blank"; text: string }
  | { kind: "ol" | "ul"; items: Item[] };

const titles = "岗位职责|工作职责|主要职责|岗位使命|核心职责|职责描述|任职要求|任职资格|岗位要求|能力要求|加分项|优先条件|薪资福利|福利待遇";
const numberPattern = String.raw`(?:[（(]\d{1,2}[）)]|\d{1,2}(?:[、）)]|[.．](?=[ \t]|\p{Script=Han})))`;
const headingPattern = String.raw`(?:[一二三四五六七八九十]+、)?(?:${titles})`;
const startsList = new RegExp(String.raw`^[ \t]*${numberPattern}`, "u");
const sectionTitle = new RegExp(
  String.raw`(?:^|(?<=[。！？；;]))[ \t]*${headingPattern}(?:[ \t]*[：:][ \t]*|[ \t]*(?=${numberPattern}|$))`
  + String.raw`|(?<=[ \t])(${headingPattern})[ \t]*[：:]?[ \t]*(?=${numberPattern})`, "gu",
);
const numbered = new RegExp(String.raw`(?:^|(?<=[ \t。！？；;]))(${numberPattern})[ \t]*`, "gu");
const bullet = /^[ \t]*[•·—*-][ \t]+/u;

export function readableTextBlocks(text: string) {
  const blocks: Block[] = [];
  function addItem(kind: "ol" | "ul", marker: string, body: string) {
    const last = blocks.at(-1);
    if (last?.kind === kind) last.items.push({ marker, body });
    else blocks.push({ kind, items: [{ marker, body }] });
  }

  function addLine(line: string, ending: string) {
    if (!line.trim()) {
      if (line || ending) blocks.push({ kind: "blank", text: line + ending });
      return;
    }
    const bulletMarker = bullet.exec(line);
    if (bulletMarker) {
      addItem("ul", bulletMarker[0], line.slice(bulletMarker[0].length) + ending);
      return;
    }

    // An inline number only continues a list that started at the beginning of this segment.
    let ordinal: number | undefined;
    let start = 0;
    let bodyStart = 0;
    for (const match of line.matchAll(numbered)) {
      if (ordinal === undefined && line.slice(0, match.index).trim()) break;
      const next = Number(match[1].match(/\d+/u)![0]);
      if (ordinal !== undefined) {
        if (next !== ordinal + 1) continue;
        addItem("ol", line.slice(start, bodyStart), line.slice(bodyStart, match.index));
        start = match.index;
      }
      ordinal = next;
      bodyStart = match.index + match[0].length;
    }
    if (ordinal !== undefined) addItem("ol", line.slice(start, bodyStart), line.slice(bodyStart) + ending);
    else blocks.push({ kind: "paragraph", text: line + ending });
  }

  let inSection = false;
  for (const match of text.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/gu)) {
    const [, line, ending] = match;
    let start = 0;
    for (const heading of line.matchAll(sectionTitle)) {
      const preceding = line.slice(start, heading.index);
      // A space alone separates headings only inside an explicitly headed, numbered list.
      if (heading[1] && !(inSection && startsList.test(preceding))) continue;
      addLine(preceding, "");
      start = heading.index + heading[0].length;
      inSection = true;
      blocks.push({ kind: "heading", text: heading[0] + (start === line.length ? ending : "") });
    }
    if (!start || start < line.length) addLine(line.slice(start), ending);
  }
  return blocks;
}

export function ReadableText({ text, steps = false }: { text: string; steps?: boolean }) {
  return <div className={steps ? "ui-readable-text ui-readable-text--steps" : "ui-readable-text"}>
    {readableTextBlocks(text).map((block, index) => {
      if (block.kind === "heading") return <strong role="heading" aria-level={4} className="ui-readable-text__heading" key={index}>{block.text}</strong>;
      if (block.kind === "paragraph") return <p className="ui-readable-text__paragraph" key={index}>{block.text}</p>;
      if (block.kind === "blank") return <div className="ui-readable-text__blank" key={index}>{block.text}</div>;
      const List = block.kind;
      return <List key={index} role="list">{block.items.map((item, i) =>
        <li key={i}><span className="ui-readable-text__marker">{item.marker}</span><span>{item.body}</span></li>)}</List>;
    })}
  </div>;
}
