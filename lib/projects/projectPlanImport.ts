import type { ProjectAccountOption, ProjectDeliveryPlan, ProjectHub } from '../../app/projects/projectHubTypes';
import { structuredPlanRows } from './structuredPlan';
const text = (v: unknown, max = 4000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
function date(v: unknown) { const raw = text(v, 30); const match = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T00:00:00(?:\.000)?Z)?$/); if (!match)
    return ''; const s = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`; return !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s ? s : ''; }
export function normalizeImportedPlan(value: unknown, accounts?: ProjectAccountOption[]): ProjectDeliveryPlan {
    const raw = record(value), warnings: string[] = [];
    const owners = (v: unknown) => { const s = text(v, 200); if (!accounts || !s)
        return s; const exact = accounts.filter(a => a.username.toLowerCase() === s.toLowerCase() || a.displayName === s); if (exact.length === 1)
        return exact[0].username; const key = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); const normalized = key(s); const matches = exact.length ? exact : accounts.filter(a => key(a.username) === normalized || key(a.displayName) === normalized || (normalized.length >= 2 && (key(a.displayName).includes(normalized) || key(a.username).includes(normalized)))); if (matches.length === 1)
        return matches[0].username; warnings.push(`负责人「${s}」未能唯一匹配，请手动选择。`); return ''; };
    const rows = (v: unknown, max: number) => { if (v === undefined)
        return []; if (!Array.isArray(v) || v.length > max)
        throw Error(`单次导入最多 ${max} 项，请拆分文件。`); return v.map(record); };
    const dates = (r: Record<string, unknown>) => { let startDate = date(r.startDate), dueDate = date(r.dueDate); if ((r.startDate && !startDate) || (r.dueDate && !dueDate) || (startDate && dueDate && startDate > dueDate)) {
        warnings.push('部分日期无效或先后顺序有误，已留空等待确认。');
        startDate = '';
        dueDate = '';
    } return { startDate, dueDate }; };
    const milestones = rows(raw.milestones, 50).map((r, i) => { if (!text(r.title))
        throw Error('里程碑名称不能为空。'); return { id: text(r.id, 120) || `M${i + 1}`, title: text(r.title, 240), ...dates(r), owner: owners(r.owner), deliverable: text(r.deliverable) }; });
    const ids = new Set(milestones.map(m => m.id));
    if (ids.size !== milestones.length)
        throw Error('里程碑编号重复，请重新识别或拆分文件。');
    const actions = rows(raw.actions, 100).map(r => { if (!text(r.task))
        throw Error('任务名称不能为空。'); const milestoneId = text(r.milestoneId, 120); if (milestoneId && !ids.has(milestoneId))
        warnings.push('部分任务的里程碑未能匹配，已保留为未关联任务。'); return { task: text(r.task, 240), ...dates(r), owner: owners(r.owner), milestoneId: ids.has(milestoneId) ? milestoneId : '', dependsOn: Array.isArray(r.dependsOn) ? r.dependsOn.map(v => text(v, 240)).filter(Boolean) : [], deliverable: text(r.deliverable) }; });
    if (!milestones.length && !actions.length)
        throw Error('未识别出里程碑或项目任务，请检查材料内容。');
    return { rationale: text(raw.rationale), milestones, actions, assumptions: [...new Set([...(Array.isArray(raw.assumptions) ? raw.assumptions.map(v => text(v)).filter(Boolean) : []), ...warnings])] };
}
export function appendImportedPlan(project: ProjectHub, plan: ProjectDeliveryPlan, importId: string): ProjectHub {
    const milestoneIds = new Map(plan.milestones.map((m, i) => [m.id, `${importId}-m${i + 1}`]));
    const actionId = (i: number) => `${importId}-t${i + 1}`;
    const milestones = plan.milestones.map(m => ({ ...m, id: milestoneIds.get(m.id)!, status: 'planned' as const }));
    const actions = plan.actions.map((a, i) => ({
        ...a, id: actionId(i), milestoneId: milestoneIds.get(a.milestoneId) ?? '',
        dependsOn: a.dependsOn.map(name => {
            const indexes = plan.actions.flatMap((x, j) => x.task === name ? [j] : []);
            if (indexes.length !== 1) throw Error(`前置任务「${name}」无法唯一匹配，请核对任务名称。`);
            return actionId(indexes[0]);
        }),
        status: 'todo' as const, progress: 0, sourceType: 'ai-plan-import', sourceId: importId,
    }));
    const visited = new Set<string>(), visiting = new Set<string>();
    const checkDependency = (id: string) => {
        if (visiting.has(id)) throw Error('任务依赖存在循环，请核对前置任务后再保存。');
        if (visited.has(id)) return;
        visiting.add(id);
        actions.find(action => action.id === id)?.dependsOn.forEach(checkDependency);
        visiting.delete(id);
        visited.add(id);
    };
    actions.forEach(action => checkDependency(action.id));
    return { ...project, milestones: [...project.milestones, ...milestones.filter(m => !project.milestones.some(x => x.id === m.id))], actions: [...project.actions, ...actions.filter(a => !project.actions.some(x => x.id === a.id))] };
}
/** Explicit table cells take precedence over generated fields. */
export function reconcileImportedPlan(value: unknown, material: {
    name: string;
    content: string;
} | null, accounts: ProjectAccountOption[]): ProjectDeliveryPlan {
    const rows = material ? structuredPlanRows(material) : null;
    if (!rows)
        return normalizeImportedPlan(value, accounts);
    const names = [...new Set(rows.map(r => r.milestone).filter(Boolean))];
    const milestones = names.map((title, i) => {
        const children = rows.filter(r => r.milestone === title), explicit = children.find(r => !r.task);
        const owners = [...new Set(children.map(r => r.owner).filter(Boolean))];
        const starts = children.map(r => date(r.startDate)).filter(Boolean).sort();
        const ends = children.map(r => date(r.dueDate)).filter(Boolean).sort();
        return { id: `M${i + 1}`, title, owner: explicit?.owner ?? (owners.length === 1 ? owners[0] : ''), startDate: explicit?.startDate ?? starts[0] ?? '', dueDate: explicit?.dueDate ?? ends.at(-1) ?? '', deliverable: explicit?.deliverable ?? '' };
    });
    const actions = rows.filter(r => r.task).map(r => ({ task: r.task, owner: r.owner, startDate: r.startDate, dueDate: r.dueDate, deliverable: r.deliverable ?? '', milestoneId: milestones.find(m => m.title === r.milestone)?.id ?? '', dependsOn: (r.dependsOn ?? '').split(/[;；、]/).map(name => name.trim()).filter(Boolean) }));
    const plan = normalizeImportedPlan({ milestones, actions, rationale: '已按原始表格保留任务、负责人和日期；里程碑起止日期取所属任务的日期范围。' }, accounts);
    const missing = [...plan.milestones.map(m => ({ name: m.title, ...m })), ...plan.actions.map(a => ({ name: a.task, ...a }))].flatMap(r => {
        const fields = [!r.owner ? '负责人' : '', !r.startDate ? '开始日期' : '', !r.dueDate ? '截止日期' : ''].filter(Boolean);
        return fields.length ? [`「${r.name}」待确认：${fields.join('、')}。`] : [];
    });
    return { ...plan, assumptions: [...new Set([...plan.assumptions, ...missing])] };
}
