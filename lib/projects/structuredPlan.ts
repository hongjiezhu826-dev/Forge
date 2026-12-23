type SourceRow = Record<string, string>;
const headers: Record<string, string[]> = {
    milestone: ['里程碑', '里程碑名称', 'milestone'], task: ['关键任务', '任务', '任务名称', 'task'],
    owner: ['负责人', '责任人', 'owner'], startDate: ['开始日期', '开始时间', 'startdate'],
    dueDate: ['截止日期', '完成日期', '结束日期', 'duedate'], deliverable: ['交付物', '可检查结果', '验收标准', 'deliverable'],
    dependsOn: ['前置任务', '依赖任务', 'dependson'],
};
/** CSV quoting supports embedded delimiters, newlines and escaped quotes. */
function table(content: string, delimiter: string) {
    const rows: string[][] = [];
    let row: string[] = [], cell = '', quoted = false;
    for (let i = 0; i < content.length; i++) {
        const c = content[i];
        if (c === '"') {
            if (quoted && content[i + 1] === '"') {
                cell += '"';
                i++;
            }
            else
                quoted = !quoted;
        }
        else if (!quoted && c === delimiter) {
            row.push(cell.trim());
            cell = '';
        }
        else if (!quoted && (c === '\n' || c === '\r')) {
            if (c === '\r' && content[i + 1] === '\n')
                i++;
            row.push(cell.trim());
            if (row.some(Boolean))
                rows.push(row);
            row = [];
            cell = '';
        }
        else
            cell += c;
    }
    if (quoted)
        throw Error('表格引号未闭合，请检查文件。');
    row.push(cell.trim());
    if (row.some(Boolean))
        rows.push(row);
    return rows;
}
export function structuredPlanRows(material: {
    name: string;
    content: string;
}): SourceRow[] | null {
    // Excel extraction is flattened text, not escaped CSV; it must remain on the semantic path.
    const delimiter = /\.csv$/i.test(material.name) ? ',' : /\.tsv$/i.test(material.name) ? '\t' : null;
    if (!delimiter)
        return null;
    const rows = table(material.content.replace(/^\uFEFF/, ''), delimiter);
    let columns: string[] | null = null;
    let headerCells: string[] = [];
    const result: SourceRow[] = [];
    for (const cells of rows) {
        const mapped = cells.map(cell => Object.keys(headers).find(key => headers[key].includes(cell.toLowerCase().replace(/\s/g, ''))) ?? '');
        if (!columns && (mapped.includes('task') || mapped.includes('milestone'))) {
            columns = mapped;
            headerCells = cells;
            continue;
        }
        if (columns && cells.length === headerCells.length && cells.every((cell, index) => cell === headerCells[index]))
            continue;
        if (!columns)
            continue;
        const row = Object.fromEntries(columns.flatMap((key, i) => key ? [[key, cells[i] ?? '']] : []));
        if (row.task || row.milestone)
            result.push(row);
    }
    return result.length ? result : null;
}
