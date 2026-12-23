export function parseImportCsv(text: string): unknown[][] {
  const source = text.replace(/^\uFEFF/u, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') { cell += '"'; index += 1; }
      else if (character === '"') { quoted = false; closed = true; }
      else cell += character;
    } else if (character === "," || character === "\n" || character === "\r") {
      row.push(cell); cell = ""; closed = false;
      if (character !== ",") {
        rows.push(row); row = [];
        if (character === "\r" && source[index + 1] === "\n") index += 1;
      }
    } else if (character === '"') {
      if (cell || closed) throw new Error("CSV 引号位置无效，请检查文件。");
      quoted = true;
    } else {
      if (closed && !/\s/u.test(character)) throw new Error("CSV 引号后的内容无效，请检查文件。");
      if (!closed) cell += character;
    }
  }
  if (quoted) throw new Error("CSV 引号未闭合，请检查文件。");
  if (cell || row.length || closed) { row.push(cell); rows.push(row); }
  return rows;
}
export function prepareImportData(rows: unknown[][], mappedHeaders?: string[]) {
  const headers = (mappedHeaders ?? rows[0]?.map(String) ?? []).map((header) => header.trim());
  const errors: Array<{ row: number; message: string }> = [];
  if (!headers.length || headers.some((header) => !header)) errors.push({ row: 1, message: "字段名称不能为空" });
  if (new Set(headers.map((header) => header.toLowerCase())).size !== headers.length) errors.push({ row: 1, message: "字段名称不能重复" });
  const records: unknown[][] = [], recordRows: number[] = [], seen = new Set<string>();
  let skipped = 0, invalid = 0;
  for (const [index, row] of rows.slice(1).entries()) {
    if (row.every((cell) => !String(cell ?? "").trim())) { skipped += 1; continue; }
    const reasons = [];
    if (row.length > headers.length) reasons.push("字段数量超过表头");
    if (!String(row[0] ?? "").trim()) reasons.push("首列不能为空");
    if (reasons.length) { invalid += 1; errors.push({ row: index + 2, message: reasons.join("，") }); continue; }
    const normalized = headers.map((_, cellIndex) => row[cellIndex] ?? "");
    const key = JSON.stringify(normalized);
    if (seen.has(key)) { skipped += 1; continue; }
    seen.add(key); records.push(normalized); recordRows.push(index + 2);
  }
  return { records, recordRows, preview: records.slice(0, 20), errors, summary: { total: Math.max(0, rows.length - 1), valid: records.length, invalid, skipped, headers } };
}
