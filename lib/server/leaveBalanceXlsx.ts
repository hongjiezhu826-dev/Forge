import type JSZip from "jszip";
import { SaxesParser, type SaxesTagNS } from "saxes";
import { readOfficeZip } from "../projects/diff/zip";
import { DomainError, expectedHttpError } from "./httpErrors";

export const maxLeaveWorkbookBytes = 10 * 1024 * 1024;
export const maxLeaveSnapshotBytes = 16 * 1024 * 1024;
const maxRows = 10_000;
const maxColumns = 256;
const sheetNS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNS = "http://schemas.openxmlformats.org/package/2006/relationships";
const metadata = new Set(["姓名", "员工 User ID", "员工工号", "工号", "入职时间", "首次参加工作日期"]);

export type LeaveBalance = { type_name: string; unit: "day" | "hour"; balance: string | null };
export type LeaveBalanceRow = { feishuUserId: string; employeeNo: string; employeeName: string; balances: LeaveBalance[] };
type Cell = { kind: string; value: string };
type Category = { column: number; type_name: string; unit: LeaveBalance["unit"] };

function invalid(message = "请上传飞书假勤导出的完整 .xlsx 余额表。"): never {
  throw new DomainError({ code: "INVALID_LEAVE_BALANCE_XLSX", status: 400, publicMessage: message, reasonCode: "invalid_leave_balance_xlsx" });
}

async function readXml(zip: JSZip, path: string, handlers: {
  open?: (tag: SaxesTagNS, path: string) => void;
  close?: (path: string) => void;
  text?: (value: string, path: string) => void;
}) {
  const entry = zip.file(path);
  if (!entry) invalid();
  const parser = new SaxesParser({ xmlns: true });
  const tags: string[] = [];
  const text = (value: string) => handlers.text?.(value, tags.join("/"));
  parser.on("doctype", () => invalid("Excel 文件包含不允许的 XML 声明。"));
  parser.on("opentag", tag => {
    if (tags.length >= 32) invalid();
    tags.push(tag.local);
    handlers.open?.(tag, tags.join("/"));
  });
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", () => {
    handlers.close?.(tags.join("/"));
    tags.pop();
  });
  parser.write(await entry.async("string")).close();
}

function attr(tag: SaxesTagNS, name: string) {
  return tag.attributes[name]?.value ?? "";
}

async function worksheetPath(zip: JSZip) {
  const ids: string[] = [];
  await readXml(zip, "xl/workbook.xml", { open(tag, path) {
    if (tag.uri === sheetNS && path === "workbook/sheets/sheet") {
      if (attr(tag, "state") && attr(tag, "state") !== "visible") invalid();
      const relationship = Object.values(tag.attributes).find(item => item.uri === relationNS && item.local === "id");
      if (!relationship?.value) invalid();
      ids.push(relationship.value);
    }
  } });
  if (ids.length !== 1) invalid("余额表必须只有一个可见工作表。");
  const targets: string[] = [];
  await readXml(zip, "xl/_rels/workbook.xml.rels", { open(tag, path) {
    if (tag.uri !== packageNS || path !== "Relationships/Relationship") return;
    if (attr(tag, "TargetMode") && attr(tag, "TargetMode") !== "Internal") invalid();
    if (attr(tag, "Id") !== ids[0]) return;
    const target = attr(tag, "Target");
    if (attr(tag, "Type") !== relationNS + "/worksheet"
      || !/^(?:\/xl\/)?worksheets\/[A-Za-z0-9_.-]+\.xml$/u.test(target)) invalid();
    targets.push(target.startsWith("/") ? target.slice(1) : "xl/" + target);
  } });
  if (targets.length !== 1) invalid();
  return targets[0];
}

async function sharedStrings(zip: JSZip) {
  const strings: string[] = [];
  if (!zip.file("xl/sharedStrings.xml")) return strings;
  let value = "";
  await readXml(zip, "xl/sharedStrings.xml", {
    text(chunk, path) {
      if (path === "sst/si/t" || path === "sst/si/r/t") {
        value += chunk;
        if (value.length > 2048) invalid();
      }
    },
    close(path) {
      if (path === "sst/si") {
        strings.push(value);
        value = "";
      }
    },
  });
  return strings;
}

const formulaText = /^[\s\p{Cf}]*[=+@-]/u;
function columns(cells: Map<number, Cell>) {
  const width = Math.max(-1, ...cells.keys()) + 1;
  const names = Array.from({ length: width }, (_, index) => cells.get(index)?.value ?? "");
  if (names.includes("") || names.some(name => formulaText.test(name)) || new Set(names).size !== names.length) invalid();
  const userId = names.indexOf("员工 User ID");
  if (userId < 0) invalid("余额表缺少「员工 User ID」列。");
  const numberColumns = names.filter(name => name === "员工工号" || name === "工号");
  if (numberColumns.length > 1) invalid();
  const categories: Category[] = names.flatMap((name, column) => {
    if (metadata.has(name)) return [];
    const match = /^([^\p{Cc}()（）]{1,120})(?:\((天|小时)\)|（(天|小时)）)$/u.exec(name);
    if (!match || match[1] !== match[1].trim()) invalid("请核对假别列名及单位（天或小时）。");
    return [{ column, type_name: match[1], unit: (match[2] || match[3]) === "天" ? "day" : "hour" }];
  });
  if (!categories.length || new Set(categories.map(c => JSON.stringify([c.type_name, c.unit]))).size !== categories.length) invalid();
  const nonBalances = names.flatMap((name, index) => metadata.has(name) ? [index] : []);
  return { userId, width, employeeNo: names.indexOf(numberColumns[0]), employeeName: names.indexOf("姓名"), categories, nonBalances };
}

function amount(value = "") {
  if (value === "" || value === "-") return null;
  const match = /^[+-]?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,3}))?$/u.exec(value);
  if (value.length > 40 || !match || !(match[1] || match[2])) invalid("余额列只能填写数字、空值或横线。");
  const fraction = match[2] ?? "";
  const digits = match[1] + fraction;
  if (!/[1-9]/u.test(digits)) return "0";
  const scale = fraction.length - (digits.length - digits.replace(/0+$/u, "").length) - Number(match[3] ?? 0);
  const number = Number(value);
  if (scale > 6 || !Number.isFinite(number) || Math.abs(number) > 1_000_000) invalid("余额数值超出允许范围。");
  return number.toFixed(Math.max(0, scale));
}

const rowPath = "worksheet/sheetData/row";
const cellPath = rowPath + "/c";
async function rowsFromSheet(zip: JSZip, path: string, shared: string[]): Promise<LeaveBalanceRow[]> {
  const rows: LeaveBalanceRow[] = [];
  const owners = new Set<string>(), rowNumbers = new Set<string>();
  const cells = new Map<number, Cell>();
  const encoder = new TextEncoder();
  let outputBytes = 512;
  let column = -1, rowNumber = "", cell: Cell = { kind: "", value: "" };
  let schema: ReturnType<typeof columns> | undefined;
  await readXml(zip, path, {
    open(tag, path) {
      if (path === "worksheet" && tag.uri !== sheetNS) invalid();
      if (tag.local === "f") invalid("余额表不能包含 Excel 公式。");
      if (tag.local === "mergeCell") invalid("余额表不能包含合并单元格。");
      if (path === rowPath) {
        rowNumber = attr(tag, "r");
        if (!/^[1-9]\d{0,4}$/u.test(rowNumber) || Number(rowNumber) > maxRows + 1 || rowNumbers.has(rowNumber)) invalid();
        rowNumbers.add(rowNumber);
      }
      if (path === cellPath) {
        const address = /^([A-Z]{1,3})([1-9]\d{0,4})$/u.exec(attr(tag, "r"));
        if (!address || address[2] !== rowNumber) invalid();
        column = [...address[1]].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        if (column >= maxColumns || cells.has(column)) invalid();
        cell = { kind: attr(tag, "t") || "n", value: "" };
        if (!["n", "s", "str", "inlineStr"].includes(cell.kind)) invalid();
      }
    },
    text(chunk, path) {
      if ((cell.kind === "inlineStr" && (path === cellPath + "/is/t" || path === cellPath + "/is/r/t"))
        || (cell.kind !== "inlineStr" && path === cellPath + "/v")) {
        cell.value += chunk;
        if (cell.value.length > 2048) invalid();
      }
    },
    close(path) {
      if (path === cellPath) {
        if (cell.kind === "s") {
          if (!/^\d{1,7}$/u.test(cell.value) || Number(cell.value) >= shared.length) invalid();
          cell.value = shared[Number(cell.value)];
        }
        cells.set(column, cell);
      }
      if (path !== rowPath) return;
      if (!schema) {
        if (rowNumber !== "1") invalid();
        schema = columns(cells);
      } else if ([...cells.values()].some(entry => entry.value !== "")) {
        for (const [index, entry] of cells) {
          if (entry.value && (index >= schema.width || (schema.nonBalances.includes(index) && formulaText.test(entry.value)))) invalid();
        }
        const owner = cells.get(schema.userId);
        if (!owner || owner.kind === "n" || !/^[A-Za-z0-9][A-Za-z0-9_.@-]{0,127}$/u.test(owner.value)
          || /^(?:ou_|on_)/u.test(owner.value)) invalid("请使用飞书导出的员工 User ID，不能用 Open ID 或 Union ID。");
        if (owners.has(owner.value)) invalid("余额表包含重复的员工 User ID。");
        owners.add(owner.value);
        const balances = schema.categories.map(({ column, type_name, unit }) => ({ type_name, unit, balance: amount(cells.get(column)?.value) }));
        outputBytes += encoder.encode(JSON.stringify(owner.value) + ":" + JSON.stringify(balances) + ",").length;
        if (outputBytes > maxLeaveSnapshotBytes) invalid("余额快照超过机器人可读取的大小。");
        rows.push({
          feishuUserId: owner.value,
          employeeNo: cells.get(schema.employeeNo)?.value.trim() ?? "",
          employeeName: cells.get(schema.employeeName)?.value.trim() ?? "",
          balances,
        });
      }
      cells.clear();
    },
  });
  if (!rows.length) invalid("余额表没有员工记录。");
  return rows;
}

export async function parseLeaveBalanceXlsx(bytes: ArrayBuffer) {
  if (bytes.byteLength > maxLeaveWorkbookBytes) throw expectedHttpError("payload_too_large");
  try {
    const zip = await readOfficeZip(bytes, {
      entries: 100, entryBytes: 20 * 1024 * 1024, inflatedBytes: 40 * 1024 * 1024, ratio: 250, units: (maxRows + 1) * maxColumns,
    });
    if (Object.values(zip.files).some(entry => /[:\p{Cc}]|externalLinks|vbaProject/iu.test(entry.name)
      || (typeof entry.unixPermissions === "number" && (entry.unixPermissions & 0o170000) === 0o120000))) invalid();
    return await rowsFromSheet(zip, await worksheetPath(zip), await sharedStrings(zip));
  } catch (error) {
    if (error instanceof DomainError) throw error;
    invalid();
  }
}
