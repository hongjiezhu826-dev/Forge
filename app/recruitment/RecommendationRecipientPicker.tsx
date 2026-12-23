"use client";

import { useMemo, useState, type CSSProperties } from 'react';
import { Building2, ChevronDown, ChevronRight, UsersRound, X } from 'lucide-react';
import type { RecommendationDepartment, RecommendationRecipient } from '../../lib/recruitment/recommendationTypes';
import { Button, IconButton } from '../components/ui/Button';
import { ModalShell } from '../components/ui/Dialog';
import { Field } from '../components/ui/Field';
import { Checkbox } from '../components/ui/SelectionControls';

const ALL_SCOPE = '__all__';
const UNASSIGNED_SCOPE = '__unassigned__';

const nameOf = (person: RecommendationRecipient) => person.displayName.trim() || '姓名待同步';

type OrgIndex = {
  roots: RecommendationDepartment[];
  childrenByParent: Map<string, RecommendationDepartment[]>;
  byId: Map<string, RecommendationDepartment>;
  subtreeMembers: Map<string, Set<string>>;
  unassigned: RecommendationRecipient[];
  deptLabelForPerson: Map<string, string>;
  deptSearchTextForPerson: Map<string, string>;
};

function buildOrgIndex(departments: RecommendationDepartment[], recipients: RecommendationRecipient[]): OrgIndex {
  const byId = new Map(departments.map(dept => [dept.id, dept]));
  const childrenByParent = new Map<string, RecommendationDepartment[]>();
  const roots: RecommendationDepartment[] = [];

  for (const dept of departments) {
    if (dept.parentId && byId.has(dept.parentId) && dept.parentId !== dept.id) {
      const siblings = childrenByParent.get(dept.parentId);
      if (siblings) siblings.push(dept);
      else childrenByParent.set(dept.parentId, [dept]);
    } else {
      roots.push(dept);
    }
  }

  const directMembers = new Map<string, Set<string>>();
  const unassigned: RecommendationRecipient[] = [];
  const deptLabelForPerson = new Map<string, string>();
  const deptSearchTextForPerson = new Map<string, string>();

  const pathOf = (deptId: string): string => {
    const names: string[] = [];
    let current = deptId;
    const visited = new Set<string>();
    while (current && byId.has(current) && !visited.has(current)) {
      visited.add(current);
      const dept = byId.get(current)!;
      names.unshift(dept.name);
      current = dept.parentId;
    }
    return names.join(' / ');
  };

  for (const person of recipients) {
    const validDeptIds = (person.departmentIds ?? []).filter(id => byId.has(id));
    if (!validDeptIds.length) {
      unassigned.push(person);
      continue;
    }
    for (const deptId of validDeptIds) {
      let bucket = directMembers.get(deptId);
      if (!bucket) {
        bucket = new Set<string>();
        directMembers.set(deptId, bucket);
      }
      bucket.add(person.userId);
    }
    const shortNames = validDeptIds.map(id => byId.get(id)!.name);
    deptLabelForPerson.set(person.userId, shortNames.slice(0, 2).join('、') + (shortNames.length > 2 ? ` 等 ${shortNames.length} 个部门` : ''));
    deptSearchTextForPerson.set(person.userId, validDeptIds.map(pathOf).join(' ').toLocaleLowerCase());
  }

  const subtreeMembers = new Map<string, Set<string>>();
  const collectSubtree = (deptId: string, stack: Set<string>): Set<string> => {
    const cached = subtreeMembers.get(deptId);
    if (cached) return cached;
    const members = new Set<string>(directMembers.get(deptId) ?? []);
    if (stack.has(deptId)) return members;
    stack.add(deptId);
    for (const child of childrenByParent.get(deptId) ?? []) {
      for (const userId of collectSubtree(child.id, stack)) members.add(userId);
    }
    stack.delete(deptId);
    subtreeMembers.set(deptId, members);
    return members;
  };
  for (const dept of departments) collectSubtree(dept.id, new Set<string>());

  return { roots, childrenByParent, byId, subtreeMembers, unassigned, deptLabelForPerson, deptSearchTextForPerson };
}

export function RecommendationRecipientPicker({
  open,
  onClose,
  departments,
  recipients,
  selectedIds,
  onChangeSelected,
  directoryReady,
  maxSelected = 20,
}: {
  open: boolean;
  onClose: () => void;
  departments: RecommendationDepartment[];
  recipients: RecommendationRecipient[];
  selectedIds: string[];
  onChangeSelected: (next: string[]) => void;
  directoryReady: boolean;
  maxSelected?: number;
}) {
  const [query, setQuery] = useState('');
  const [activeScope, setActiveScope] = useState<string>(ALL_SCOPE);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const org = useMemo(() => buildOrgIndex(departments, recipients), [departments, recipients]);
  const hasTree = org.roots.length > 0;
  const effectiveScope = activeScope === ALL_SCOPE || activeScope === UNASSIGNED_SCOPE || org.byId.has(activeScope) ? activeScope : ALL_SCOPE;
  const trimmedQuery = query.trim().toLocaleLowerCase();
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const chosenPeople = useMemo(() => recipients.filter(person => selectedSet.has(person.userId)), [recipients, selectedSet]);

  const visibleRecipients = useMemo(() => {
    if (trimmedQuery) {
      return recipients.filter(person =>
        nameOf(person).toLocaleLowerCase().includes(trimmedQuery)
        || (org.deptSearchTextForPerson.get(person.userId) ?? '').includes(trimmedQuery),
      );
    }
    if (!hasTree || effectiveScope === ALL_SCOPE) return recipients;
    if (effectiveScope === UNASSIGNED_SCOPE) return org.unassigned;
    const allowed = org.subtreeMembers.get(effectiveScope);
    return allowed ? recipients.filter(person => allowed.has(person.userId)) : [];
  }, [trimmedQuery, recipients, org, hasTree, effectiveScope]);

  const scopeHeading = trimmedQuery
    ? '搜索结果'
    : !hasTree || effectiveScope === ALL_SCOPE
      ? '全部人员'
      : effectiveScope === UNASSIGNED_SCOPE
        ? '未分组人员'
        : org.byId.get(effectiveScope)?.name ?? '全部人员';

  const toggleRecipient = (userId: string, checked: boolean) => {
    if (checked) {
      if (selectedSet.has(userId) || selectedIds.length >= maxSelected) return;
      onChangeSelected([...selectedIds, userId]);
    } else {
      onChangeSelected(selectedIds.filter(id => id !== userId));
    }
  };

  const isExpanded = (deptId: string, depth: number) => {
    if (deptId in collapsed) return !collapsed[deptId];
    return depth === 0;
  };

  const toggleExpand = (deptId: string, depth: number) => {
    const currentlyExpanded = isExpanded(deptId, depth);
    setCollapsed(current => ({ ...current, [deptId]: currentlyExpanded }));
  };

  const renderTreeNodes = (nodes: RecommendationDepartment[], depth: number) => (
    <ul className="ros-recipient-tree-list" role={depth === 0 ? 'tree' : 'group'}>
      {nodes.map(dept => {
        const children = org.childrenByParent.get(dept.id) ?? [];
        const expanded = children.length > 0 && isExpanded(dept.id, depth);
        const count = org.subtreeMembers.get(dept.id)?.size ?? 0;
        const active = !trimmedQuery && effectiveScope === dept.id;
        return (
          <li key={dept.id} className="ros-recipient-tree-item" role="treeitem" aria-expanded={children.length ? expanded : undefined} aria-selected={active}>
            <div className="ros-recipient-tree-row" style={{ '--tree-depth': String(Math.min(depth, 5)) } as CSSProperties}>
              {children.length > 0 ? (
                <IconButton
                  size="small"
                  variant="quiet"
                  tooltip={false}
                  className="ros-recipient-tree-toggle"
                  label={`${expanded ? '收起' : '展开'} ${dept.name}`}
                  aria-expanded={expanded}
                  onClick={() => toggleExpand(dept.id, depth)}
                >
                  {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                </IconButton>
              ) : (
                <span className="ros-recipient-tree-spacer" aria-hidden="true" />
              )}
              <Button
                size="small"
                variant="quiet"
                className="ros-recipient-tree-btn"
                aria-pressed={active}
                onClick={() => { setQuery(''); setActiveScope(dept.id); }}
              >
                <span className="ros-recipient-tree-label">
                  <Building2 size={14} aria-hidden="true" />
                  <span className="ros-recipient-tree-name" title={dept.name}>{dept.name}</span>
                  <small className="ros-recipient-tree-count">{count}</small>
                </span>
              </Button>
            </div>
            {children.length > 0 && expanded && renderTreeNodes(children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <ModalShell
      open={open}
      size="lg"
      title="选择简历筛选人"
      description={`已选 ${selectedIds.length} / ${maxSelected} 位`}
      className="ros-recipient-picker-dialog"
      onClose={onClose}
      secondary={selectedIds.length > 0 ? <Button variant="quiet" onClick={() => onChangeSelected([])}>清空已选</Button> : undefined}
      primary={<Button variant="primary" onClick={onClose}>完成选择（{selectedIds.length} / {maxSelected}）</Button>}
    >
      <div className="ros-recipient-picker-search">
        <Field label="搜索筛选人">
          <input
            type="search"
            placeholder={hasTree ? '输入姓名或部门名称' : '输入姓名'}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </Field>
      </div>

      {chosenPeople.length > 0 && (
        <div className="ros-recipient-picker-chosen">
          <ul className="ros-recipient-selected-list" aria-label="已选简历筛选人">
            {chosenPeople.map(person => (
              <li key={person.userId} className="ros-recipient-chip">
                <span className="ros-recipient-chip__name">{nameOf(person)}</span>
                <IconButton
                  size="small"
                  variant="quiet"
                  tooltip={false}
                  className="ros-recipient-chip__remove"
                  label={`移除 ${nameOf(person)}`}
                  onClick={() => toggleRecipient(person.userId, false)}
                >
                  <X size={13} aria-hidden="true" />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={hasTree ? 'ros-recipient-picker-body has-org-tree' : 'ros-recipient-picker-body'}>
        {hasTree && (
          <nav className="ros-recipient-org-tree" aria-label="组织架构部门">
            <div className="ros-recipient-org-tree__head">组织架构</div>
            <div className="ros-recipient-org-tree__scroll">
              <div className="ros-recipient-tree-row ros-recipient-tree-row--root">
                <Button
                  size="small"
                  variant="quiet"
                  className="ros-recipient-tree-btn"
                  aria-pressed={!trimmedQuery && effectiveScope === ALL_SCOPE}
                  onClick={() => { setQuery(''); setActiveScope(ALL_SCOPE); }}
                >
                  <span className="ros-recipient-tree-label">
                    <UsersRound size={14} aria-hidden="true" />
                    <span className="ros-recipient-tree-name">全部人员</span>
                    <small className="ros-recipient-tree-count">{recipients.length}</small>
                  </span>
                </Button>
              </div>
              {renderTreeNodes(org.roots, 0)}
              {org.unassigned.length > 0 && (
                <div className="ros-recipient-tree-row ros-recipient-tree-row--root">
                  <Button
                    size="small"
                    variant="quiet"
                    className="ros-recipient-tree-btn"
                    aria-pressed={!trimmedQuery && effectiveScope === UNASSIGNED_SCOPE}
                    onClick={() => { setQuery(''); setActiveScope(UNASSIGNED_SCOPE); }}
                  >
                    <span className="ros-recipient-tree-label">
                      <UsersRound size={14} aria-hidden="true" />
                      <span className="ros-recipient-tree-name">未分组人员</span>
                      <small className="ros-recipient-tree-count">{org.unassigned.length}</small>
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </nav>
        )}

        <section className="ros-recipient-picker-list" aria-label="可选筛选人列表">
          <header className="ros-recipient-picker-list__head">
            <span>{scopeHeading}</span>
            <div>
              <small>{visibleRecipients.length} 人</small>
              {trimmedQuery && (
                <Button size="small" variant="quiet" onClick={() => setQuery('')}>清除搜索</Button>
              )}
            </div>
          </header>
          {visibleRecipients.length ? (
            <div className="ros-recipient-picker-list__scroll">
              {visibleRecipients.map(person => {
                const checked = selectedSet.has(person.userId);
                const deptLabel = org.deptLabelForPerson.get(person.userId) ?? '';
                return (
                  <div className="ros-recipient-row" key={person.userId}>
                    <Checkbox
                      label={nameOf(person)}
                      checked={checked}
                      disabled={!checked && selectedIds.length >= maxSelected}
                      onCheckedChange={checked => toggleRecipient(person.userId, checked)}
                    />
                    {deptLabel && <span className="ros-recipient-row__dept" title={deptLabel}>{deptLabel}</span>}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="ros-recipient-picker-empty">{recipients.length ? '没有匹配的筛选人。' : '暂无可选的企业成员。'}</p>
          )}
        </section>
      </div>

      {!directoryReady && (
        <p className="ros-recommendation-note ros-recipient-picker-note">
          企业通讯录待同步，当前仅显示已绑定的账号。
        </p>
      )}
    </ModalShell>
  );
}
