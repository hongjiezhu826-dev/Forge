"use client";

import {
  BookOpen, BriefcaseBusiness, ChevronDown, ClipboardCheck, Copy, FileText,
  GraduationCap, Handshake, Layers3, ListChecks, Network, Plane, ScrollText, UsersRound, type LucideIcon,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { CardButton } from "../components/ui/CardButton";
import { Button } from "../components/ui/Button";
import { ReadableText, readableTextBlocks } from "../components/ui/ReadableText";
import "./position-description.css";

type Entry = { text: string; body: string };
type Section = { kind: "map" | "requirements"; title: string; entries: Entry[] };
type Part = Section | { kind: "prose"; text: string };
type Block = ReturnType<typeof readableTextBlocks>[number];

function originalBlock(block: Block) {
  return "items" in block ? block.items.map(item => item.marker + item.body).join("") : block.text;
}

function sectionKind(title: string): Section["kind"] | undefined {
  const name = title.trim().replace(/^[一二三四五六七八九十]+、|[：:]$/gu, "").trim();
  if (/^(?:岗位职责|工作职责|主要职责|核心职责|职责描述)$/u.test(name)) return "map";
  if (/^(?:任职要求|任职资格|岗位要求|能力要求)$/u.test(name)) return "requirements";
}

function jobSections(text: string) {
  // A recruitment profile can contain serialized metadata instead of a JD narrative.
  if (/^\s*[[{]/u.test(text)) return null;
  const groups: { heading: string; body: Block[] }[] = [{ heading: "", body: [] }];
  for (const block of readableTextBlocks(text)) {
    if (block.kind === "heading") groups.push({ heading: block.text, body: [] });
    else groups[groups.length - 1].body.push(block);
  }
  const parts: Part[] = [];
  function addProse(original: string) {
    if (original.trim()) parts.push({ kind: "prose", text: original });
  }
  for (const { heading, body } of groups) {
    const kind = sectionKind(heading);
    const first = body.findIndex(block => "items" in block);
    if (!kind || first < 0) {
      addProse(heading + body.map(originalBlock).join(""));
      continue;
    }
    addProse(body.slice(0, first).map(originalBlock).join(""));
    // After free prose resumes, another list may describe a different topic.
    const nextParagraph = body.findIndex((block, index) => index > first && block.kind === "paragraph");
    const end = nextParagraph < 0 ? body.length : nextParagraph;
    const entries = body.slice(first, end).flatMap(block => "items" in block
      ? block.items.map(item => ({ text: item.marker + item.body, body: item.body })) : []);
    parts.push({ kind, title: heading.trim(), entries });
    addProse(body.slice(end).map(originalBlock).join(""));
  }
  return parts.some(part => part.kind !== "prose") ? parts : null;
}

const dutyTopics: [RegExp, LucideIcon][] = [
  [/人事政策|制度建设|政策执行/u, ScrollText],
  [/员工关系|劳动关系|客户关系/u, UsersRound],
  [/人才培养|培训组织|培训/u, BookOpen],
  [/人才盘点|团队建设|梯队建设/u, Network],
  [/专项工作|项目管理/u, BriefcaseBusiness],
  [/质量管理|质量检验|质量控制|数据分析/u, ClipboardCheck],
  [/客户开发|商务谈判|采购管理/u, Handshake],
];

function excerpt(body: string) {
  const first = body.trim().split(/[。；;，,\n]/u)[0];
  const characters = Array.from(first || body.trim());
  return characters.length > 18 ? characters.slice(0, 18).join("") + "…" : characters.join("");
}

function requirementLabel(body: string): [string, LucideIcon] {
  const degree = body.trim().match(/^(?:大专|本科|硕士|博士|中专|专科)(?:及以上)?(?:学历)?(?=[，,、。]|$)/u)?.[0];
  if (degree) {
    const experience = body.match(/\d+(?:\s*[-–—至]\s*\d+)?\s*年(?:左右|及以上|以上)?/u)?.[0];
    return [[degree, experience].filter(Boolean).join(" · "), GraduationCap];
  }
  const practice = body.match(/(?:至少)?\s*\d+(?:\s*[-–—至]\s*\d+)?\s*项(?:的)?(?:扎实)?实操经验/u)?.[0];
  if (practice) return [practice, ClipboardCheck];
  if (/外派|出差/u.test(body)) return [excerpt(body), Plane];
  if (/沟通|协调/u.test(body)) return [excerpt(body), Handshake];
  return [excerpt(body), ListChecks];
}

function labelFor(kind: Section["kind"], body: string): [string, LucideIcon] {
  if (kind === "requirements") return requirementLabel(body);
  for (const [pattern, Icon] of dutyTopics) {
    const match = body.match(pattern);
    if (match) return [match[0], Icon];
  }
  return [excerpt(body), Layers3];
}

function PositionSection({ section }: { section: Section }) {
  const id = useId();
  const [selected, setSelected] = useState<number | null>(null);
  return <div className="ui-position-description__section" role="group" aria-labelledby={id}>
    <header><strong role="heading" aria-level={4} id={id}>{section.title}</strong><span>{section.entries.length} 项</span></header>
    <div className={"ui-position-description__" + section.kind}>
      {section.entries.map((entry, index) => {
        const [label, Icon] = labelFor(section.kind, entry.body);
        return <CardButton key={index} aria-expanded={selected === index} aria-controls={id + "-detail"}
          onClick={() => setSelected(selected === index ? null : index)}>
          <span className="ui-position-description__icon"><Icon size={18} aria-hidden="true" /></span>
          <span>{label}</span><ChevronDown className="ui-position-description__chevron" size={12} aria-hidden="true" />
        </CardButton>;
      })}
    </div>
    <div className="ui-position-description__detail" id={id + "-detail"} hidden={selected === null}>
      {selected !== null && section.entries[selected].text}
    </div>
  </div>;
}

export function PositionDescription({ text, children }: { text: string; children?: ReactNode }) {
  const sections = jobSections(text);
  return sections ? <PositionOverview key={text} text={text} sections={sections} /> : (children ?? <ReadableText text={text} />);
}

export function RecruitmentPositionDescription({ summary, profile }: { summary: string; profile: string }) {
  const primary = summary?.trim() ? summary : profile;
  if (!profile?.trim() || profile === primary) return <PositionDescription text={primary} />;
  const sections = jobSections(profile);
  if (sections) return <div className="ui-position-description-fields">
    {!profile.includes(summary.trim()) && <ReadableText text={summary} />}
    <PositionOverview key={profile} text={profile} sections={sections} />
  </div>;
  return <div className="ui-position-description-fields">
    <PositionDescription text={summary} />
    <details className="ui-position-description-fields__supplement"><summary>查看完整岗位资料</summary><ReadableText text={profile} /></details>
  </div>;
}

function PositionOverview({ text, sections }: { text: string; sections: Part[] }) {
  const [copyNotice, setCopyNotice] = useState("");
  async function copyOriginal() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyNotice("已复制全文");
    } catch {
      setCopyNotice("复制失败，请选中下方原文复制。");
    }
  }
  return <div className="ui-position-description">
    {sections.map((section, i) => section.kind === "prose" ? <ReadableText key={i} text={section.text} />
      : <PositionSection key={i} section={section} />)}
    <details className="ui-position-description__original">
      <summary><FileText size={16} aria-hidden="true" />查看岗位说明全文<ChevronDown size={15} aria-hidden="true" /></summary>
      <div className="ui-position-description__copy">
        <Button variant="quiet" size="small" icon={<Copy size={14} />} onClick={() => void copyOriginal()}>复制原文</Button>
        <span role="status">{copyNotice}</span>
      </div>
      <ReadableText text={text} />
    </details>
  </div>;
}
