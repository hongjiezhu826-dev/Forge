import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const APP_DIRECTORY = path.join(REPOSITORY, "app");
const BASELINE_PATH = path.join(REPOSITORY, "tests", "fixtures", "design-system-baseline.json");
const TOKENS_PATH = "app/design-system/tokens.css";
const LEGACY_PATH = "app/design-system/legacy.css";
const DESIGN_SYSTEM_PREFIX = "app/design-system/";
const APPROVED_PALETTE_HEX = new Set([
  // 1. 亚麻暖灰外壳与纯白画布体系
  "#f4f1ea", "#ffffff", "#faf8f4", "#ece7dc", "#e5dfd3",
  // 2. 石墨炭黑文字阶梯
  "#1c1917", "#57534e", "#68625b", "#a8a29e",
  // 3. 暖灰线条与控件边框
  "#e7e2d8", "#d6cfc2", "#bdb5a6",
  // 4. 陶土橙品牌主色体系
  "#c24d18", "#9e390e", "#7f2d0a", "#fbf0ea", "#f6dfd2",
  // 5. 禁用态
  "#efeae0", "#9c9488", "#ded8cb",
  // 6. 暖调语义色
  "#15803d", "#ecfdf3", "#b45309", "#fef8ec",
  "#be123c", "#fff1f2", "#1d4ed8", "#eff6ff",
  "#6d28d9", "#f5f3ff",
  // 7. 人物头像低饱和实色
  "#b85d35", "#4d7c68", "#4b6b8a", "#6e5a8a", "#9a6b32", "#3f7a7c",
]);
const APPROVED_PALETTE_RGB = new Set([...APPROVED_PALETTE_HEX].map(hex => [1, 3, 5]
  .map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16)).join(",")));
const ARRAY_FIELDS = ["rootTokens", "rawColors", "layoutMotion"];
const NUMBER_FIELDS = ["important", "transitionAll"];
const LAYOUT_PROPERTY_PATTERN = /\b(?:width|height|margin(?:-(?:top|right|bottom|left))?|padding(?:-(?:top|right|bottom|left))?|top|right|bottom|left)\b/giu;
const SEMANTIC_ALIAS_PATTERN = /^var\(\s*--(?:color|space|type|line|radius|shadow|z|motion|ease)-[a-z0-9-]+\s*\)$/iu;

function normalizePath(value) {
  return value.replaceAll("\\", "/");
}

function stripComments(source) {
  let output = "";
  let quote = "";
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];
    if (quote) {
      output += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      output += character;
      continue;
    }
    if (character === "/" && next === "*") {
      index += 2;
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        output += source[index] === "\n" ? "\n" : " ";
        index += 1;
      }
      if (index < source.length) {
        output += "  ";
        index += 1;
      }
      continue;
    }
    output += character;
  }
  return output;
}

function declarationFromSegment(segment, contexts) {
  const separator = segment.indexOf(":");
  if (separator <= 0) return null;
  const property = segment.slice(0, separator).trim().toLowerCase();
  const value = segment.slice(separator + 1).trim();
  if (!/^(?:--[a-z0-9_-]+|-?[a-z][a-z0-9_-]*)$/iu.test(property) || !value) return null;
  return { property, value, contexts };
}

function collectDeclarations(source, onBlock) {
  const css = stripComments(source);
  const declarations = [];
  const frames = [{ header: "", contexts: [], segmentStart: 0 }];
  let quote = "";
  let escaped = false;
  let parentheses = 0;

  const collect = (frame, end) => {
    if (frame.contexts.length === 0) return;
    const declaration = declarationFromSegment(css.slice(frame.segmentStart, end), frame.contexts);
    if (declaration) declarations.push(declaration);
  };

  for (let index = 0; index < css.length; index += 1) {
    const character = css[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") {
      parentheses += 1;
      continue;
    }
    if (character === ")" && parentheses > 0) {
      parentheses -= 1;
      continue;
    }
    if (parentheses > 0) continue;

    const frame = frames.at(-1);
    if (character === "{") {
      const header = css.slice(frame.segmentStart, index).trim();
      const contexts = [...frame.contexts, header];
      onBlock?.(contexts);
      frames.push({
        header,
        contexts,
        segmentStart: index + 1,
      });
      continue;
    }
    if (character === ";") {
      collect(frame, index);
      frame.segmentStart = index + 1;
      continue;
    }
    if (character === "}" && frames.length > 1) {
      collect(frame, index);
      frames.pop();
      frames.at(-1).segmentStart = index + 1;
    }
  }
  return declarations;
}

function rawColors(value) {
  const matches = [];
  for (const match of value.matchAll(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])/giu)) {
    matches.push(match[0].toLowerCase());
  }
  for (const match of value.matchAll(/\b(?:rgb|rgba|hsl|hsla)\([^)]*\)/giu)) {
    matches.push(match[0].toLowerCase().replace(/\s+/gu, " "));
  }
  return matches;
}

function layoutProperties(value) {
  return [...value.matchAll(LAYOUT_PROPERTY_PATTERN)].map((match) => match[0].toLowerCase());
}

function isRootContext(contexts) {
  return contexts.some((context) => /(^|[\s,>+~])?:root\b/iu.test(context));
}

function isHoverContext(contexts) {
  return contexts.some((context) => /:hover\b/iu.test(context));
}

function isKeyframeContext(contexts) {
  return contexts.some((context) => /^@(?:-webkit-)?keyframes\b/iu.test(context.trim()));
}

export function auditCss(source) {
  const report = {
    rootTokens: [],
    rawColors: [],
    important: 0,
    transitionAll: 0,
    layoutMotion: [],
  };
  const layoutMotion = new Set();
  for (const declaration of collectDeclarations(source)) {
    if (isRootContext(declaration.contexts) && declaration.property.startsWith("--")) {
      report.rootTokens.push(declaration.property);
    }
    report.rawColors.push(...rawColors(declaration.value));
    if (/!\s*important\b/iu.test(declaration.value)) report.important += 1;
    if (
      (declaration.property === "transition" || declaration.property === "transition-property")
      && /(^|[\s,])all(?=$|[\s,])/iu.test(declaration.value)
    ) {
      report.transitionAll += 1;
    }
    if (declaration.property === "transition" || declaration.property === "transition-property") {
      for (const property of layoutProperties(declaration.value)) layoutMotion.add(property);
    }
    if (
      (isHoverContext(declaration.contexts) || isKeyframeContext(declaration.contexts))
      && layoutProperties(declaration.property).includes(declaration.property)
    ) {
      layoutMotion.add(declaration.property);
    }
  }
  report.layoutMotion = [...layoutMotion].sort();
  return report;
}

async function readCssSources(paths, options = {}) {
  const root = path.resolve(options.root ?? REPOSITORY);
  const entries = await Promise.all(paths.map(async (filePath) => {
    const absolute = path.resolve(filePath);
    const relative = normalizePath(path.relative(root, absolute));
    if (!relative || relative.startsWith("../") || path.isAbsolute(relative)) {
      throw new Error(`CSS audit path escapes its root: ${filePath}`);
    }
    return [relative, await readFile(absolute, "utf8")];
  }));
  return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right, "en")));
}

function reportsFor(sources) {
  return Object.fromEntries(Object.entries(sources).map(([file, source]) => [file, auditCss(source)]));
}

export async function auditFiles(paths, options = {}) {
  return reportsFor(await readCssSources(paths, options));
}

function addedMultisetValues(current, baseline) {
  const allowance = new Map();
  for (const value of baseline) allowance.set(value, (allowance.get(value) ?? 0) + 1);
  const added = [];
  for (const value of current) {
    const remaining = allowance.get(value) ?? 0;
    if (remaining > 0) allowance.set(value, remaining - 1);
    else if (!added.includes(value)) added.push(value);
  }
  return added;
}

function emptyReport() {
  return { rootTokens: [], rawColors: [], important: 0, transitionAll: 0, layoutMotion: [] };
}

export function compareAuditReports(current, baseline) {
  const issues = [];
  for (const file of Object.keys(current).sort((left, right) => left.localeCompare(right, "en"))) {
    const report = current[file] ?? emptyReport();
    const allowance = baseline[file] ?? emptyReport();
    for (const field of ARRAY_FIELDS) {
      if (file === TOKENS_PATH && (field === "rootTokens" || field === "rawColors")) continue;
      const added = addedMultisetValues(report[field] ?? [], allowance[field] ?? []);
      if (added.length) issues.push(`${file}: ${field} added or increased: ${added.join(", ")}`);
    }
    for (const field of NUMBER_FIELDS) {
      const value = Number(report[field] ?? 0);
      const maximum = Number(allowance[field] ?? 0);
      if (value > maximum) issues.push(`${file}: ${field} increased from ${maximum} to ${value}`);
    }
  }
  return issues;
}

function expandedHex(value) {
  const lower = value.toLowerCase();
  if (/^#[0-9a-f]{3}$/u.test(lower)) return `#${[...lower.slice(1)].map((digit) => `${digit}${digit}`).join("")}`;
  if (/^#[0-9a-f]{4}$/u.test(lower)) return `#${[...lower.slice(1, 4)].map((digit) => `${digit}${digit}`).join("")}`;
  if (/^#[0-9a-f]{8}$/u.test(lower)) return lower.slice(0, 7);
  return lower;
}

function paletteTokenLiteral(value) {
  if (value.startsWith("#")) return APPROVED_PALETTE_HEX.has(expandedHex(value));
  if (/^rgba?\(/iu.test(value)) {
    const channels = value.match(/-?(?:\d+\.?\d*|\.\d+)/gu)?.slice(0, 3).map(Number);
    return channels?.length === 3 && APPROVED_PALETTE_RGB.has(channels.join(","));
  }
  return false;
}

export function validatePrototypePalette(report) {
  const issues = [];
  for (const [file, values] of Object.entries(report).sort(([left], [right]) => left.localeCompare(right, "en"))) {
    if (file === TOKENS_PATH) {
      for (const literal of [...new Set(values.rawColors)].filter((value) => !paletteTokenLiteral(value))) {
        issues.push(`${file}: token palette contains unsupported literal ${literal}`);
      }
      continue;
    }
    if (values.rawColors.length) {
      issues.push(`${file}: page CSS must use semantic color tokens instead of raw literals (${[...new Set(values.rawColors)].join(", ")})`);
    }
  }
  return issues;
}

export function validateLegacyAliases(source, allowlistedTokens) {
  const allowed = new Set(allowlistedTokens);
  const issues = [];
  const seen = new Set();
  for (const declaration of collectDeclarations(source)) {
    if (!isRootContext(declaration.contexts) || !declaration.property.startsWith("--")) {
      issues.push(`legacy.css may contain only :root custom-property aliases (${declaration.property})`);
      continue;
    }
    if (!allowed.has(declaration.property)) {
      issues.push(`legacy alias ${declaration.property} is not allowlisted`);
    }
    if (!SEMANTIC_ALIAS_PATTERN.test(declaration.value)) {
      issues.push(`legacy alias ${declaration.property} must be exactly one var(--semantic-token) reference`);
    }
    if (seen.has(declaration.property)) issues.push(`legacy alias ${declaration.property} is duplicated`);
    seen.add(declaration.property);
  }
  return issues.sort((left, right) => {
    const leftToken = left.match(/--[a-z0-9-]+/iu)?.[0] ?? left;
    const rightToken = right.match(/--[a-z0-9-]+/iu)?.[0] ?? right;
    const tokenOrder = [...allowlistedTokens, ...seen].indexOf(leftToken) - [...allowlistedTokens, ...seen].indexOf(rightToken);
    return tokenOrder || left.localeCompare(right, "en");
  });
}

export function validateParadigmGuardrails(sourcesByFile) {
  const issues = [];
  for (const [file, source] of Object.entries(sourcesByFile)) {
    const rules = new Map();
    const declarations = collectDeclarations(source, (contexts) => {
      const header = contexts.at(-1);
      if (header.startsWith("@")) return;
      // Attribute values can contain commas and class-like strings.
      const selector = header.replace(/\[(?:[^\]"']|"[^"]*"|'[^']*')*\]/gu, "[attr]");
      if (/(?<!\\)\.td-heading-tag(?![\w-])/u.test(selector)) {
        issues.push(file + ": retired .td-heading-tag selector in " + header);
      }
      rules.set(contexts, { selector, properties: new Map() });
    });
    for (const { contexts, property, value } of declarations) {
      const key = property === "background" ? "background-color" : property;
      rules.get(contexts)?.properties.set(key, value.replace(/\s*!\s*important\s*$/iu, "").trim());
    }
    for (const [contexts, { selector, properties }] of rules) {
      const routeRule = !normalizePath(file).startsWith(DESIGN_SYSTEM_PREFIX);
      const topLevel = contexts.slice(0, -1).every((context) => context.startsWith("@") && !/^@scope\b/iu.test(context));
      // Split only top-level selector lists, never commas inside functional pseudo-classes.
      let depth = 0;
      let start = 0;
      for (let index = 0; index <= selector.length; index++) {
        const char = selector[index];
        if (char === "(") depth++;
        if (char === ")") depth--;
        if (depth || (char !== "," && index !== selector.length)) continue;
        const branch = selector.slice(start, index).trim();
        start = index + 1;
        if (routeRule && topLevel && properties.has("margin-left") && /^\.(?:personal-intake|password-form)(?::[\w-]+)*$/u.test(branch)) {
          issues.push(file + ": unscoped " + branch + " sets margin-left");
          break;
        }
      }
      const brand = /^var\(\s*--(?:forge|hr-brand)\s*\)$/u;
      const dark = /^var\(\s*--(?:ink|black|hr-text)\s*\)$/u;
      if (dark.test(properties.get("color")) && brand.test(properties.get("background-color"))) {
        issues.push(file + ": dark text on a brand background in " + selector);
      }
    }
  }
  return issues;
}

async function listCssFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listCssFiles(target));
    else if (entry.isFile() && entry.name.endsWith(".css")) files.push(target);
  }
  return files.sort((left, right) => left.localeCompare(right, "en"));
}

function validateDesignSystemFiles(report) {
  const issues = [];
  for (const [file, values] of Object.entries(report)) {
    if (!file.startsWith(DESIGN_SYSTEM_PREFIX) || file === TOKENS_PATH) continue;
    if (values.rawColors.length) issues.push(`${file}: canonical design-system CSS cannot contain raw colors`);
    if (values.important) issues.push(`${file}: canonical design-system CSS cannot contain !important`);
    if (values.transitionAll) issues.push(`${file}: canonical design-system CSS cannot contain transition: all`);
    if (values.layoutMotion.length) issues.push(`${file}: canonical design-system CSS cannot animate layout properties`);
  }
  return issues;
}

async function readBaseline() {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(BASELINE_PATH, "utf8"));
  } catch {
    throw new Error("Design-system baseline is missing or invalid; run --write-baseline and inspect it.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Design-system baseline must be a per-file object.");
  }
  for (const file of Object.keys(parsed)) {
    if (!/^app\/(?:[^/]+\/)*[^/]+\.css$/u.test(file)) {
      throw new Error(`Design-system baseline contains an invalid path: ${file}`);
    }
  }
  return parsed;
}

async function runCli(argument) {
  const files = await listCssFiles(APP_DIRECTORY);
  const sources = await readCssSources(files);
  const report = reportsFor(sources);
  if (argument === "--write-baseline") {
    await mkdir(path.dirname(BASELINE_PATH), { recursive: true });
    await writeFile(BASELINE_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    process.stdout.write(`Wrote ${normalizePath(path.relative(REPOSITORY, BASELINE_PATH))} for ${files.length} CSS files.\n`);
    return;
  }
  if (argument !== "--check") {
    throw new Error("Usage: node scripts/audit-design-system.mjs --check|--write-baseline");
  }
  const baseline = await readBaseline();
  const issues = [
    ...validateParadigmGuardrails(sources),
    ...compareAuditReports(report, baseline),
    ...validatePrototypePalette(report),
    ...validateDesignSystemFiles(report),
  ];
  if (report[LEGACY_PATH]) {
    issues.push(...validateLegacyAliases(
      sources[LEGACY_PATH],
      baseline[LEGACY_PATH]?.rootTokens ?? [],
    ).map((issue) => `${LEGACY_PATH}: ${issue}`));
  }
  if (issues.length) throw new Error(`Design-system debt check failed:\n${issues.map((issue) => `- ${issue}`).join("\n")}`);
  process.stdout.write(`Design-system debt check passed for ${files.length} CSS files.\n`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv[2]).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
