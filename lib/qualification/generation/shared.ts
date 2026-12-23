import type { Material } from "../../../app/qualification/types";

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function text(value: unknown, fallback = "", max = 4_000) {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : fallback;
}

export function stringList(value: unknown, maxItems = 20, maxLength = 2_000) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(item, "", maxLength)).filter(Boolean))].slice(0, maxItems);
}

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase();
}

export function stableId(prefix: string, ...parts: string[]) {
  return `${prefix}-${stableHash(parts.join("|"))}`;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function normalizeMaterial(value: unknown, index: number): Material {
  const item = record(value);
  const objectKey = text(item.objectKey, "", 600);
  const rawStatus = text(item.status, "needs-review", 30);
  const status: Material["status"] = rawStatus === "ready" || rawStatus === "failed" ? rawStatus : "needs-review";
  const excerpt = text(item.excerpt ?? item.content, "", 80_000);
  const analysisStatus: Material["analysisStatus"] = item.analysisStatus === "ready" || (item.analysisStatus !== "unreadable" && Boolean(excerpt)) ? "ready" : "unreadable";
  return {
    id: text(item.id, stableId("QMAT", String(index), text(item.name)), 100),
    name: text(item.name, `材料${index + 1}`, 240),
    size: Math.max(0, Math.round(Number(item.size) || 0)),
    type: text(item.type ?? item.mimeType, "application/octet-stream", 160),
    status,
    excerpt,
    analysisStatus,
    extractedChars: Math.max(0, Math.min(80_000, Number(item.extractedChars) || excerpt.length)),
    ...(objectKey ? { objectKey } : {}),
    uploadedAt: text(item.uploadedAt, new Date().toISOString(), 40),
  };
}

export function materialList(value: unknown) {
  return Array.isArray(value) ? value.slice(0, 30).map(normalizeMaterial) : [];
}

function workspaceItems(input: Record<string, unknown>, key: "employees" | "standards" | "reviews") {
  const workspace = record(input.workspace);
  return Array.isArray(workspace[key]) ? workspace[key] : [];
}

export function selectedRecord(input: Record<string, unknown>, directKeys: string[], collection: "employees" | "standards" | "reviews", idKey: string) {
  for (const key of directKeys) {
    const candidate = record(input[key]);
    if (Object.keys(candidate).length) return candidate;
  }
  const id = text(input[idKey], "", 120);
  const candidate = workspaceItems(input, collection).find((item) => text(record(item).id, "", 120) === id);
  return record(candidate);
}

export function sourceFragments(input: Record<string, unknown>) {
  const employee = selectedRecord(input, ["employee", "profile"], "employees", "employeeId");
  const sources: string[] = [
    text(input.text, "", 80_000),
    text(input.content, "", 80_000),
    text(input.excerpt, "", 80_000),
    text(employee.summary, "", 12_000),
    ...stringList(employee.experiences, 20, 4_000),
    ...stringList(employee.achievements, 20, 4_000),
    ...stringList(employee.certifications, 20, 1_000),
  ];
  const values = [input.materials, input.attachments, employee.materials];
  for (const value of values) {
    if (!Array.isArray(value)) continue;
    for (const material of value.slice(0, 20)) {
      const item = record(material);
      sources.push(text(item.name, "", 240), text(item.excerpt ?? item.content, "", 80_000));
    }
  }
  return sources.filter(Boolean);
}

export function sourceText(input: Record<string, unknown>) {
  return sourceFragments(input).join("\n").slice(0, 120_000);
}

/** 扫描已接收的材料片段识别 L1–L5 信号，沿用模型输入和页面预览各自的长度限制。 */
export function sourceLevelFragments(input: Record<string, unknown>) {
  const employee = selectedRecord(input, ["employee", "profile"], "employees", "employeeId");
  const rawText = (value: unknown) => typeof value === "string" ? value : "";
  const rawList = (value: unknown, maxItems: number) => Array.isArray(value)
    ? value.slice(0, maxItems).map(rawText).filter(Boolean)
    : [];
  const sources: string[] = [
    rawText(input.text),
    rawText(input.content),
    rawText(input.excerpt),
    rawText(employee.summary),
    ...rawList(employee.experiences, 20),
    ...rawList(employee.achievements, 20),
    ...rawList(employee.certifications, 20),
  ];
  for (const value of [input.materials, input.attachments, employee.materials]) {
    if (!Array.isArray(value)) continue;
    for (const material of value.slice(0, 20)) {
      const item = record(material);
      sources.push(rawText(item.name), rawText(item.excerpt), rawText(item.content));
    }
  }
  return sources.filter(Boolean);
}

export function evidenceLines(value: string) {
  return [...new Set(value
    .split(/[\r\n。；;]+/)
    .map((item) => item.replace(/^[-*•\d.、\s]+/, "").trim())
    .filter((item) => item.length >= 6 && item.length <= 500))]
    .slice(0, 40);
}
