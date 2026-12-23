import { DomainError } from "../../lib/server/httpErrors";
import type { AbilityImportRow, CsvRow, Employee, Grade, Readiness } from "./internalTypes";
export type Input = Record<string, unknown>;
export function invalid(message: string): never {
  throw new DomainError({
    code: "INVALID_REQUEST",
    status: 400,
    publicMessage: message,
    reasonCode: "invalid_review"
  });
}
export function field(b: Input, k: string, required = true, max = 2000): string {
  const raw = b[k] ?? "";
  if (typeof raw !== "string" || raw.length > max || required && !raw.trim()) invalid("请检查必填项及文字长度。");
  return raw.trim();
}
export function date(b: Input, k: string, required = true) {
  const v = field(b, k, required, 10);
  if (!v) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) invalid("日期无效。");
  return v;
}
export function bands(b: Input, k: string) {
  const v = b[k];
  if (!Array.isArray(v) || v.length !== 3 || v.some(x => typeof x !== "string" || !x.trim() || x.length > 180) || new Set(v.map(x => x.trim())).size !== 3) invalid("请填写三个不同的档位说明。");
  return v.map(x => x.trim() as string);
}
export function grade(b: Input): Grade {
  if (![b.performance, b.potential].every(value => typeof value === "number" || typeof value === "string" && /^[1-3]$/.test(value))) invalid("两轴均须选择一至三档。");
  const vals = [Number(b.performance), Number(b.potential)];
  if (vals.some(x => ![1, 2, 3].includes(x))) invalid("两轴均须选择一至三档。");
  return [vals[0], vals[1]];
}
export function readiness(b: Input): Readiness {
  const v = field(b, "readiness");
  if (v !== "pending" && v !== "developing" && v !== "ready") invalid("请选择准备度。");
  return v;
}
export const csvHeader = "工号,原始等级,考核期间,来源,证据日期,绩效档";
function cells(text: string): string[][] {
  const rows: string[][] = [],
    row: string[] = [];
  let cell = "",
    quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quote && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quote = !quote;
    } else if (!quote && c === ',') {
      row.push(cell.trim());
      cell = "";
    } else if (!quote && (c === '\r' || c === '\n')) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push([...row]);
      row.length = 0;
      cell = "";
    } else cell += c;
  }
  if (quote) invalid("CSV 引号未闭合。");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
export function previewCsv(csv: string, employees: Employee[]): CsvRow[] {
  const [header, ...rows] = cells(csv.replace(/^\uFEFF/, ""));
  if (header?.join(",") !== csvHeader || !rows.length || rows.length > 500) invalid("请使用页面提供的六列表头，每批最多 500 行。");
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row[0], (counts.get(row[0]) ?? 0) + 1);
  return rows.map(([employeeNo, raw, period, source, when, bandText, ...extra], i) => {
    const employee = employees.find(e => e.employeeNo === employeeNo),
      band = Number(bandText);
    let issue = "";
    if (!employeeNo) issue = "缺少工号";else if (!employee) issue = "工号不在本期名单";else if (counts.get(employeeNo) !== 1) issue = "工号重复";else if (!raw || !period || !source || extra.length || !when || !Number.isFinite(Date.parse(when)) || new Date(when).toISOString().slice(0, 10) !== when) issue = "缺少或无效的材料信息";else if (![1, 2, 3].includes(band)) issue = "档位无法换算";
    return {
      row: i + 2,
      employeeNo,
      employeeId: employee?.id ?? "",
      name: employee?.name ?? "",
      issue,
      warning: employee && employees.some(other => other.id !== employee.id && other.name === employee.name) ? "同名员工，请按工号核实" : "",
      material: {
        raw,
        period,
        source,
        date: when,
        band
      }
    };
  });
}

export function previewAbilityCsv(csv: string, employees: Employee[]): AbilityImportRow[] {
  const [header, ...rows] = cells(csv.replace(/^\uFEFF/u, ""));
  const numbered = header?.join(",") === "工号,姓名,能力,潜力";
  if ((!numbered && header?.join(",") !== "姓名,能力,潜力") || !rows.length || rows.length > 500)
    invalid("请使用“姓名,能力,潜力”表头，遇到同名可在首列增加工号。每批可导入 1 至 500 行。");
  const byNumber = new Map(employees.map(employee => [employee.employeeNo, employee]));
  const byName = new Map<string, Employee[]>();
  for (const employee of employees) {
    const name = employee.name.trim();
    byName.set(name, [...(byName.get(name) ?? []), employee]);
  }
  function score(value = "", axis: string) {
    const label = value.normalize("NFKC").replace(new RegExp(axis+"$","u"), "");
    return /^[123]$/u.test(label) ? Number(label) : ["低","中","高"].indexOf(label)+1;
  }
  const result = rows.map((row, index): AbilityImportRow => {
    const [employeeNo, name, ability, potential] = numbered ? row : ["", ...row];
    const matches = byName.get(name) ?? [];
    const employee = numbered ? byNumber.get(employeeNo) : matches.length === 1 ? matches[0] : undefined;
    const grade: Grade = [score(ability,"能力"), score(potential,"潜力")];
    let issue = "";
    if (row.length !== header.length || !name || (numbered && !employeeNo)) issue = "列数不符或缺少姓名、工号";
    else if (!numbered && matches.length > 1) issue = "本期有同名员工，请在首列补充工号";
    else if (!employee || employee.name.trim() !== name) issue = "姓名或工号与本期名单不符";
    else if (grade.includes(0)) issue = "能力和潜力各填 1、2、3 或低、中、高";
    return { row:index+2, employeeId:employee?.id ?? "", employeeNo:employee?.employeeNo || employeeNo, name, grade:issue ? null : grade, issue };
  });
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const row of result) {
    if (row.employeeId && seen.has(row.employeeId)) duplicates.add(row.employeeId);
    seen.add(row.employeeId);
  }
  for (const row of result) if (!row.issue && duplicates.has(row.employeeId)) row.issue = "同一员工重复出现";
  return result;
}
