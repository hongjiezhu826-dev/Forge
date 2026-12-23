import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const STRICT_BUTTON_DIRECTORIES = [
  "app/talent-map",
  "app/qualification",
  "app/probation",
  "app/workbench",
  "app/quickstart",
  "app/rookie",
  "app/method",
  "app/profile/hr-bot",
  "app/profile/assessment",
  "app/knowledge",
  "app/operations",
  "app/admin/hr-bot-leave-balances",
  "app/login",
];

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const APP_DIRECTORY = path.join(REPOSITORY, "app");
const UI_PRIMITIVE_DIRECTORY = "app/components/ui";
const UI_PRIMITIVES = path.join(REPOSITORY, UI_PRIMITIVE_DIRECTORY);
const BASELINE_PATH = path.join(REPOSITORY, "tests", "fixtures", "native-button-baseline.json");

function strictDirectoryFor(file) {
  return STRICT_BUTTON_DIRECTORIES.find((directory) => file.startsWith(`${directory}/`));
}

async function listTsxFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory() && target !== UI_PRIMITIVES) files.push(...await listTsxFiles(target));
    else if (entry.isFile() && entry.name.endsWith(".tsx")) files.push(target);
  }
  return files;
}

function countNativeButtons(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  let count = 0;

  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      && ts.isIdentifier(node.tagName)
      && node.tagName.text === "button"
    ) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  }

  visit(tree);
  return count;
}

async function readBaseline() {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, "utf8"));
  if (!baseline || typeof baseline !== "object" || Array.isArray(baseline)) {
    throw new Error("原生按钮基线必须是以文件路径为键、按钮数量为值的对象。");
  }
  for (const [file, count] of Object.entries(baseline)) {
    if (
      !/^app\/(?:[^/\\]+\/)*[^/\\]+\.tsx$/u.test(file)
      || file.startsWith(`${UI_PRIMITIVE_DIRECTORY}/`)
      || strictDirectoryFor(file)
      || !Number.isSafeInteger(count)
      || count <= 0
    ) {
      throw new Error(`原生按钮基线条目无效（${file}）。只登记尚未清零的业务文件及其正整数数量。`);
    }
  }
  return baseline;
}

async function runCli(argument) {
  if (argument !== "--check") {
    throw new Error("用法：node scripts/audit-native-buttons.mjs --check");
  }

  const baseline = await readBaseline();
  const files = await listTsxFiles(APP_DIRECTORY);
  const counts = await Promise.all(files.map(async (absolute) => {
    const file = path.relative(REPOSITORY, absolute).replaceAll("\\", "/");
    return [file, countNativeButtons(file, await readFile(absolute, "utf8"))];
  }));
  counts.sort(([left], [right]) => left.localeCompare(right, "en"));

  const strictCounts = new Map(STRICT_BUTTON_DIRECTORIES.map((directory) => [directory, 0]));
  const issues = [];
  let legacyFiles = 0;
  let legacyButtons = 0;

  for (const [file, count] of counts) {
    const directory = strictDirectoryFor(file);
    if (directory) {
      strictCounts.set(directory, strictCounts.get(directory) + count);
    } else if (count > 0) {
      legacyFiles += 1;
      legacyButtons += count;
    }

    const maximum = directory ? 0 : (baseline[file] ?? 0);
    if (count > maximum) {
      issues.push(`- ${file} 实际 ${count} 处，允许 ${maximum} 处。`);
    }
  }

  const baselineCounts = Object.values(baseline);
  const baselineTotal = baselineCounts.reduce((total, count) => total + count, 0);
  process.stdout.write([
    `已扫描 ${files.length} 个 TSX 文件。`,
    ...[...strictCounts].map(([directory, count]) => `- ${directory}：${count} 处`),
    `旧域现存 ${legacyButtons} 处原生按钮，分布于 ${legacyFiles} 个文件。`,
    `旧域基线登记 ${baselineTotal} 处原生按钮，分布于 ${baselineCounts.length} 个文件。`,
  ].join("\n") + "\n");

  if (issues.length) {
    throw new Error([
      "原生按钮门禁未通过。请改用 app/components/ui/Button 或 app/components/ui/CardButton。",
      ...issues,
    ].join("\n"));
  }
  process.stdout.write("原生按钮门禁通过，新增 0 处。\n");
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv[2]).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
