import { isEmployeeSalaryField } from "../../../db/employee/salaryFields.ts";

export type EmployeeImportRow = {
  sourceRow: number;
  employeeNo: string;
  name: string;
  centerName: string;
  departmentName: string;
  position: string;
  jobLevel: string;
  currentJobGrade: string;
  hireDate: string;
  employmentStatus: string;
  email: string;
  currentSalaryYuan?: string;
  salaryCurrency?: string;
  fixedSalaryYuan?: string;
  performanceSalaryYuan?: string;
  hasCommission?: string;
  qualificationLevel: string;
  qualificationResult: string;
  idpProgress: string;
};

type ImportColumn = {
  key: keyof Omit<EmployeeImportRow, "sourceRow">;
  heading: string;
  aliases: string[];
  required?: boolean;
};

export const EMPLOYEE_IMPORT_COLUMNS: ImportColumn[] = [
  { key: "employeeNo", heading: "工号*", aliases: ["工号", "员工编号", "员工编号*"], required: true },
  { key: "name", heading: "姓名*", aliases: ["姓名"], required: true },
  { key: "centerName", heading: "中心*", aliases: ["中心"], required: true },
  { key: "departmentName", heading: "部门*", aliases: ["部门"], required: true },
  { key: "position", heading: "岗位", aliases: [] },
  { key: "jobLevel", heading: "职等", aliases: ["当前职等"] },
  { key: "currentJobGrade", heading: "当前职级", aliases: ["职级"] },
  { key: "hireDate", heading: "入职时间", aliases: ["入职日期"] },
  { key: "employmentStatus", heading: "在职状态", aliases: ["状态"] },
  { key: "email", heading: "邮箱", aliases: ["电子邮箱"] },
  { key: "currentSalaryYuan", heading: "当前薪资（元）", aliases: ["当前薪资", "当前薪资(元)"] },
  { key: "salaryCurrency", heading: "币种", aliases: [] },
  { key: "fixedSalaryYuan", heading: "固薪（元）", aliases: ["固定薪酬（元）", "固薪"] },
  { key: "performanceSalaryYuan", heading: "绩效（元）", aliases: ["绩效薪酬（元）", "绩效"] },
  { key: "hasCommission", heading: "是否有提成", aliases: ["有无提成"] },
  { key: "qualificationLevel", heading: "认证等级", aliases: ["任职资格等级"] },
  { key: "qualificationResult", heading: "认证结果", aliases: ["任职资格结果"] },
  { key: "idpProgress", heading: "IDP完成度", aliases: ["IDP 完成度", "IDP进度"] },
];

const MAX_IMPORT_ROWS = 100;

function normalizeHeading(value: unknown) {
  return String(value ?? "").replace(/^\uFEFF/, "").trim().replace(/\s+/g, "").toLowerCase();
}

function cellText(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").trim();
}

function csvGrid(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (quoted) throw new Error("CSV 中存在未闭合的引号，请修正后重新导入。");
  return rows;
}

async function worksheetGrid(file: File): Promise<unknown[][]> {
  const extension = file.name.toLowerCase().split(".").pop();
  if (extension === "csv") return csvGrid(await file.text());
  if (extension !== "xlsx") throw new Error("仅支持使用下载模板填写后的 XLSX 或 CSV 文件。");
  try {
    const reader = await import("read-excel-file");
    return await reader.default(file);
  } catch {
    throw new Error(`“${file.name}”不是可读取的 XLSX 文件。请使用下载模板或另存为无密码的 XLSX 后再试。`);
  }
}

export async function parseEmployeeImportFile(file: File, canManageSalary: boolean): Promise<EmployeeImportRow[]> {
  if (!file.size) throw new Error("导入文件为空。");
  const grid = await worksheetGrid(file);
  const [header = [], ...dataRows] = grid;
  const headerMap = new Map<string, number>();
  header.forEach((value, index) => headerMap.set(normalizeHeading(value), index));
  const indexes = new Map<keyof Omit<EmployeeImportRow, "sourceRow">, number>();
  const missing = EMPLOYEE_IMPORT_COLUMNS.filter((column) => {
    const index = [column.heading, ...column.aliases].map(normalizeHeading).map((heading) => headerMap.get(heading)).find((value) => value !== undefined);
    if (index !== undefined) indexes.set(column.key, index);
    return column.required && index === undefined;
  });
  if (missing.length) throw new Error(`导入模板缺少必填列：${missing.map((item) => item.heading).join("、")}。请下载最新模板后填写。`);

  const allowedColumns = EMPLOYEE_IMPORT_COLUMNS.filter(column => canManageSalary || !isEmployeeSalaryField(column.key));
  const excludedColumns = canManageSalary ? [] : EMPLOYEE_IMPORT_COLUMNS.filter(column => isEmployeeSalaryField(column.key) && indexes.has(column.key));
  const rows = dataRows.flatMap((cells, index) => {
    if (excludedColumns.some(column => cellText(cells[indexes.get(column.key)!]))) {
      throw new Error(`第 ${index + 2} 行含薪资数据，当前账号不能导入。请使用当前账号的模板，仅保留有权维护的字段。`);
    }
    const values = Object.fromEntries(allowedColumns.map((column) => [
      column.key,
      cellText(cells[indexes.get(column.key) ?? -1]),
    ])) as Omit<EmployeeImportRow, "sourceRow">;
    return Object.values(values).some(Boolean) ? [{ sourceRow: index + 2, ...values }] : [];
  });
  if (!rows.length) throw new Error("模板中没有可导入的数据行。");
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`一次最多导入 ${MAX_IMPORT_ROWS} 名员工，请分批处理。`);
  return rows;
}

function escapeXml(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function columnName(index: number) {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function worksheetXml(rows: string[][]) {
  const body = rows.map((cells, rowIndex) => `<row r="${rowIndex + 1}">${cells.map((value, columnIndex) => `<c r="${columnName(columnIndex)}${rowIndex + 1}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export async function createEmployeeImportTemplate(canManageSalary: boolean) {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="员工档案导入模板" sheetId="1" r:id="rId1"/><sheet name="填写说明" sheetId="2" r:id="rId2"/></sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`);
  zip.file("xl/worksheets/sheet1.xml", worksheetXml([EMPLOYEE_IMPORT_COLUMNS.filter(column => canManageSalary || !isEmployeeSalaryField(column.key)).map(column => column.heading)]));
  zip.file("xl/worksheets/sheet2.xml", worksheetXml([
    ["填写说明", "内容"],
    ["必填字段", "工号、姓名、中心、部门。中心与部门必须与系统内已启用的组织名称完全一致。"],
    ["更新规则", "工号已存在时更新填写过的字段；空白的可选字段不会覆盖现有档案。回收站中的员工不会被自动恢复。"],
    ["职等与职级", "职等与当前职级独立维护，例如职等 M3、职级 P5。"],
    ["状态", "可填写：试用期、在职、离职/离岗；也可使用 probation、active、leave。"],
    ...(canManageSalary ? [["薪资", "当前薪资、固薪与绩效按元填写，是否有提成填写“是”或“否”。"]] : []),
    ["IDP", "IDP 完成度填写 0—100。"],
    ["权限", "仅 Owner、站点管理员与 HRVP 可以批量导入；其他账号按已授予的员工档案权限查看。"],
  ]));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

export async function downloadEmployeeImportTemplate(canManageSalary: boolean) {
  const blob = await createEmployeeImportTemplate(canManageSalary);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "FORGE_员工档案批量导入模板.xlsx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
