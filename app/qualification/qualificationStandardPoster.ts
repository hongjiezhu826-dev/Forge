"use client";

import { WEB_FONT_FAMILY } from "../../lib/uiTypography";
import type { QualificationLevel, QualificationStandard, Requirement } from "./types";

const CARD_WIDTH = 700;
const CARD_GAP = 28;
const PAGE_MARGIN = 72;
const CARD_PADDING = 30;
const HEADER_TOP = 72;

type Palette = {
  accent: string;
  canvas: string;
  ink: string;
  line: string;
  muted: string;
  paper: string;
  subtle: string;
};

type PreparedRequirement = Requirement & {
  descriptionLines: string[];
  dimensionLines: string[];
  height: number;
  nameLines: string[];
};

type PreparedCapabilityGroup = {
  code: string;
  dimensionLines: string[];
  height: number;
  items: PreparedRequirement[];
};

type PreparedLevel = QualificationLevel & {
  capabilityGroups: PreparedCapabilityGroup[];
  contributions: PreparedRequirement[];
  differences: PreparedRequirement[];
  height: number;
  summaryLines: string[];
};

function paletteToken(styles: CSSStyleDeclaration | null, name: string, fallback: string) {
  return styles?.getPropertyValue(name).trim() || fallback;
}

function posterPalette(): Palette {
  const styles = typeof window === "undefined" ? null : window.getComputedStyle(document.documentElement);
  return {
    accent: paletteToken(styles, "--color-accent", "#EA580C"),
    canvas: paletteToken(styles, "--color-canvas", "#FFFFFF"),
    ink: paletteToken(styles, "--color-ink", "#111111"),
    line: paletteToken(styles, "--color-line", "#D6D6D2"),
    muted: paletteToken(styles, "--color-text-muted", "#777777"),
    paper: paletteToken(styles, "--color-surface", "#FFFFFF"),
    subtle: paletteToken(styles, "--color-surface-subtle", "#F4F4F2"),
  };
}

function setPosterFont(context: CanvasRenderingContext2D, weight: number, size: number) {
  context.font = `${weight} ${size}px ${WEB_FONT_FAMILY}`;
}

function posterTextLines(context: CanvasRenderingContext2D, value: string, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of (value || "—").split(/\r?\n/u)) {
    let line = "";
    for (const character of paragraph || "—") {
      const candidate = `${line}${character}`;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line = candidate;
      }
    }
    lines.push(line || "—");
  }
  return lines;
}

function drawPosterLines(context: CanvasRenderingContext2D, lines: string[], x: number, y: number, lineHeight: number) {
  lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight));
}

function formatPosterDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function prepareRequirement(
  context: CanvasRenderingContext2D,
  requirement: Requirement,
  widths: { description: number; dimension: number; name: number },
) {
  setPosterFont(context, 700, 20);
  const dimensionLines = posterTextLines(context, requirement.dimension || "未命名要求", widths.dimension);
  const nameLines = widths.name > 0
    ? posterTextLines(context, requirement.name || "待补充二级能力名称", widths.name)
    : [];
  setPosterFont(context, 500, 21);
  const descriptionLines = posterTextLines(context, requirement.description, widths.description);
  return {
    ...requirement,
    descriptionLines,
    dimensionLines,
    nameLines,
    height: Math.max(dimensionLines.length * 28, nameLines.length * 28, descriptionLines.length * 30) + 32,
  } satisfies PreparedRequirement;
}

function prepareCapabilityGroups(context: CanvasRenderingContext2D, requirements: Requirement[]) {
  const groups = new Map<string, { code: string; dimension: string; items: Requirement[] }>();
  requirements.forEach((requirement, index) => {
    const key = requirement.groupCode?.trim() || requirement.dimension.trim() || `capability-${index}`;
    const group = groups.get(key) ?? {
      code: requirement.groupCode?.trim() || "—",
      dimension: requirement.dimension || "未命名一级能力",
      items: [],
    };
    group.items.push(requirement);
    groups.set(key, group);
  });
  return [...groups.values()].map((group) => {
    setPosterFont(context, 700, 20);
    const dimensionLines = posterTextLines(context, group.dimension, 150);
    const items = group.items.map((item) => prepareRequirement(context, item, {
      description: 246,
      dimension: 150,
      name: 164,
    }));
    const itemsHeight = items.reduce((total, item) => total + item.height, 0);
    return {
      code: group.code,
      dimensionLines,
      items,
      height: Math.max(64, itemsHeight) + 18,
    } satisfies PreparedCapabilityGroup;
  });
}

function sectionHeight(items: Array<{ height: number }>) {
  return 58 + (items.length ? items.reduce((total, item) => total + item.height, 0) : 54) + 16;
}

function prepareLevel(context: CanvasRenderingContext2D, level: QualificationLevel) {
  setPosterFont(context, 500, 21);
  const summaryLines = posterTextLines(context, level.summary || "暂无等级摘要", CARD_WIDTH - CARD_PADDING * 2 - 124);
  const differences = level.requirements
    .filter((requirement) => requirement.category === "key-difference")
    .map((requirement) => prepareRequirement(context, requirement, { description: 424, dimension: 154, name: 0 }));
  const capabilityGroups = prepareCapabilityGroups(
    context,
    level.requirements.filter((requirement) => requirement.category === "key-capability"),
  );
  const contributions = level.requirements
    .filter((requirement) => requirement.category === "key-contribution")
    .map((requirement) => prepareRequirement(context, requirement, { description: 424, dimension: 154, name: 0 }));
  const headerHeight = 116 + summaryLines.length * 30;
  const height = headerHeight
    + sectionHeight(differences)
    + sectionHeight(capabilityGroups)
    + sectionHeight(contributions)
    + 24;
  return { ...level, capabilityGroups, contributions, differences, height, summaryLines } satisfies PreparedLevel;
}

function drawCardFrame(context: CanvasRenderingContext2D, palette: Palette, x: number, y: number, width: number, height: number) {
  context.fillStyle = palette.paper;
  context.fillRect(x, y, width, height);
  context.fillStyle = palette.line;
  context.fillRect(x, y, width, 2);
  context.fillRect(x, y + height - 2, width, 2);
  context.fillRect(x, y, 2, height);
  context.fillRect(x + width - 2, y, 2, height);
  context.fillStyle = palette.accent;
  context.fillRect(x, y, 8, height);
}

function drawSectionHeader(
  context: CanvasRenderingContext2D,
  palette: Palette,
  code: string,
  title: string,
  x: number,
  y: number,
  width: number,
) {
  context.fillStyle = palette.subtle;
  context.fillRect(x, y, width, 46);
  context.fillStyle = palette.accent;
  setPosterFont(context, 800, 17);
  context.fillText(code, x + 16, y + 30);
  context.fillStyle = palette.ink;
  setPosterFont(context, 700, 21);
  context.fillText(title, x + 58, y + 30);
  return y + 58;
}

function drawSimpleRequirements(
  context: CanvasRenderingContext2D,
  palette: Palette,
  requirements: PreparedRequirement[],
  x: number,
  y: number,
  emptyLabel: string,
) {
  if (!requirements.length) {
    context.fillStyle = palette.muted;
    setPosterFont(context, 500, 19);
    context.fillText(emptyLabel, x + 16, y + 30);
    return y + 54;
  }
  let cursorY = y;
  requirements.forEach((requirement, index) => {
    if (index > 0) {
      context.fillStyle = palette.line;
      context.fillRect(x + 16, cursorY, CARD_WIDTH - CARD_PADDING * 2 - 32, 1);
    }
    const rowTop = cursorY + 18;
    context.fillStyle = palette.muted;
    setPosterFont(context, 700, 14);
    context.fillText(requirement.code || "—", x + 16, rowTop + 15);
    context.fillStyle = palette.ink;
    setPosterFont(context, 700, 20);
    drawPosterLines(context, requirement.dimensionLines, x + 16, rowTop + 42, 28);
    setPosterFont(context, 500, 21);
    drawPosterLines(context, requirement.descriptionLines, x + 194, rowTop + 22, 30);
    cursorY += requirement.height;
  });
  return cursorY;
}

function drawCapabilityGroups(
  context: CanvasRenderingContext2D,
  palette: Palette,
  groups: PreparedCapabilityGroup[],
  x: number,
  y: number,
) {
  if (!groups.length) {
    context.fillStyle = palette.muted;
    setPosterFont(context, 500, 19);
    context.fillText("本等级暂无关键能力。", x + 16, y + 30);
    return y + 54;
  }
  let cursorY = y;
  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) {
      context.fillStyle = palette.line;
      context.fillRect(x + 16, cursorY, CARD_WIDTH - CARD_PADDING * 2 - 32, 1);
    }
    const groupTop = cursorY + 18;
    context.fillStyle = palette.muted;
    setPosterFont(context, 700, 14);
    context.fillText(group.code, x + 16, groupTop + 15);
    context.fillStyle = palette.ink;
    setPosterFont(context, 700, 20);
    drawPosterLines(context, group.dimensionLines, x + 16, groupTop + 42, 28);
    let itemY = cursorY;
    group.items.forEach((item, itemIndex) => {
      const itemTop = itemY + 18;
      if (itemIndex > 0) {
        context.fillStyle = palette.line;
        context.fillRect(x + 186, itemY, CARD_WIDTH - CARD_PADDING * 2 - 186, 1);
      }
      context.fillStyle = palette.muted;
      setPosterFont(context, 700, 14);
      context.fillText(item.code || "—", x + 186, itemTop + 15);
      context.fillStyle = palette.ink;
      setPosterFont(context, 700, 20);
      drawPosterLines(context, item.nameLines, x + 186, itemTop + 42, 28);
      setPosterFont(context, 500, 21);
      drawPosterLines(context, item.descriptionLines, x + 382, itemTop + 22, 30);
      itemY += item.height;
    });
    cursorY += group.height;
  });
  return cursorY;
}

function drawPreparedLevel(
  context: CanvasRenderingContext2D,
  palette: Palette,
  level: PreparedLevel,
  x: number,
  y: number,
  height: number,
) {
  drawCardFrame(context, palette, x, y, CARD_WIDTH, height);
  context.fillStyle = palette.accent;
  setPosterFont(context, 800, 42);
  context.fillText(level.level, x + CARD_PADDING, y + 58);
  context.fillStyle = palette.ink;
  setPosterFont(context, 700, 25);
  context.fillText(level.title || level.qualificationName || "任职资格等级", x + 150, y + 52);
  context.fillStyle = palette.muted;
  setPosterFont(context, 500, 21);
  drawPosterLines(context, level.summaryLines, x + 150, y + 86, 30);
  let cursorY = y + 116 + level.summaryLines.length * 30;
  const sectionX = x + CARD_PADDING;
  const sectionWidth = CARD_WIDTH - CARD_PADDING * 2;
  cursorY = drawSectionHeader(context, palette, "01", "关键差异", sectionX, cursorY, sectionWidth);
  cursorY = drawSimpleRequirements(context, palette, level.differences, sectionX, cursorY, "本等级暂无关键差异。") + 16;
  cursorY = drawSectionHeader(context, palette, "02", "关键能力", sectionX, cursorY, sectionWidth);
  cursorY = drawCapabilityGroups(context, palette, level.capabilityGroups, sectionX, cursorY) + 16;
  cursorY = drawSectionHeader(context, palette, "03", "关键贡献", sectionX, cursorY, sectionWidth);
  drawSimpleRequirements(context, palette, level.contributions, sectionX, cursorY, "本等级暂无关键贡献。");
}

export async function downloadQualificationStandardPoster(standard: QualificationStandard) {
  const canvas = document.createElement("canvas");
  const levels = standard.levels.length ? standard.levels : [{ level: "—", summary: "暂无任职资格等级", requirements: [] }];
  canvas.width = PAGE_MARGIN * 2 + levels.length * CARD_WIDTH + Math.max(0, levels.length - 1) * CARD_GAP;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法生成岗位任职资格一图流。");
  const palette = posterPalette();
  const preparedLevels = levels.map((level) => prepareLevel(context, level));

  setPosterFont(context, 800, 56);
  const titleLines = posterTextLines(context, standard.position || "待确认岗位", canvas.width - PAGE_MARGIN * 2 - 300);
  setPosterFont(context, 500, 24);
  const metaLines = posterTextLines(
    context,
    `${standard.jobFamily || "未归类中心 / 部门"}  ·  ${standard.version || "未命名版本"}`,
    canvas.width - PAGE_MARGIN * 2 - 300,
  );
  const cardsY = HEADER_TOP + 58 + titleLines.length * 66 + metaLines.length * 32 + 58;
  const cardHeight = Math.max(620, ...preparedLevels.map((level) => level.height));
  canvas.height = cardsY + cardHeight + 86;

  context.fillStyle = palette.canvas;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = palette.ink;
  context.fillRect(0, 0, canvas.width, 12);
  context.fillStyle = palette.accent;
  context.fillRect(0, 12, canvas.width, 8);

  context.fillStyle = palette.accent;
  setPosterFont(context, 700, 19);
  context.fillText("FORGE HR OS  /  岗位任职资格标准", PAGE_MARGIN, HEADER_TOP);
  context.fillStyle = palette.ink;
  setPosterFont(context, 800, 56);
  drawPosterLines(context, titleLines, PAGE_MARGIN, HEADER_TOP + 72, 66);
  context.fillStyle = palette.muted;
  setPosterFont(context, 500, 24);
  drawPosterLines(context, metaLines, PAGE_MARGIN, HEADER_TOP + 72 + titleLines.length * 66 + 8, 32);

  const statusText = standard.status === "published" ? "已发布标准" : standard.status === "draft" ? "草稿标准" : "已停用标准";
  context.fillStyle = palette.ink;
  context.fillRect(canvas.width - PAGE_MARGIN - 220, HEADER_TOP - 28, 220, 48);
  context.fillStyle = palette.paper;
  setPosterFont(context, 700, 19);
  context.textAlign = "center";
  context.fillText(statusText, canvas.width - PAGE_MARGIN - 110, HEADER_TOP + 4);
  context.textAlign = "left";

  preparedLevels.forEach((level, index) => {
    const x = PAGE_MARGIN + index * (CARD_WIDTH + CARD_GAP);
    drawPreparedLevel(context, palette, level, x, cardsY, cardHeight);
  });

  context.fillStyle = palette.muted;
  setPosterFont(context, 500, 18);
  context.fillText(
    `FORGE HR OS · 横向等级一图流 · ${preparedLevels.length} 个等级 · 更新于 ${formatPosterDate(standard.updatedAt)}`,
    PAGE_MARGIN,
    canvas.height - 38,
  );

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("一图流生成失败，请稍后重试。");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `FORGE-${(standard.position || "岗位任职资格").replace(/[\\/:*?"<>|]/gu, "_")}-任职资格一图流.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
