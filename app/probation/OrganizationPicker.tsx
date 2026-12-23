"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, ChevronRight, Folder, Search } from "lucide-react";
import type {
  ProbationOrganizationData,
  ProbationOrganizationDepartment,
} from "../../lib/probation/orgTypes";
import type { CaseOptions, PersonOption } from "../../lib/probation/types";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { caseManagers, personLabel, timestamp, useResource } from "./shared";

type Department = {
  id: string;
  label: string;
  path: string;
  ancestors: string[];
};
type Recipient = {
  value: string;
  name: string;
  detail: string;
  departmentIds: string[];
  local: boolean;
};
const collator = new Intl.Collator("zh-CN", { numeric: true });

function departmentTree(records: ProbationOrganizationDepartment[]) {
  const sorted = [...records].sort((a, b) => a.id.localeCompare(b.id));
  const recordsById = new Map(sorted.map((row) => [row.id, row]));
  const labels = new Map(
    sorted.map((row, i) => [
      row.id,
      row.name ||
        (row.leaderName
          ? row.leaderName + "负责的部门"
          : "部门分支 " + (i + 1)),
    ]),
  );
  const byId = new Map<string, Department>();
  const children = new Map<string, Department[]>();
  for (const row of sorted) {
    const seen = new Set<string>([row.id]);
    const ancestors: string[] = [];
    let parent = recordsById.get(row.parentId);
    while (parent && !seen.has(parent.id)) {
      ancestors.unshift(parent.id);
      seen.add(parent.id);
      parent = recordsById.get(parent.parentId);
    }
    // 上级关系存在循环时，仍可直接选择该部门。
    if (parent) ancestors.length = 0;
    const department = {
      id: row.id,
      label: labels.get(row.id)!,
      ancestors,
      path: [...ancestors, row.id].map((id) => labels.get(id)).join(" / "),
    };
    byId.set(row.id, department);
    const parentId = ancestors.at(-1) ?? "";
    const siblings = children.get(parentId) ?? [];
    siblings.push(department);
    children.set(parentId, siblings);
  }
  for (const siblings of children.values())
    siblings.sort((a, b) => collator.compare(a.label, b.label));
  return { byId, children };
}

export function useProbationOrganization(
  employeeId: string | undefined,
  refreshKey = "",
) {
  const resource = useResource<ProbationOrganizationData>(
    employeeId
      ? "/api/probation-organization?employeeId=" +
          encodeURIComponent(employeeId)
      : null,
    refreshKey,
  );
  const available = resource.data?.available === true;
  const tree = useMemo(
    () => departmentTree(available ? resource.data!.departments : []),
    [available, resource.data],
  );
  return { ...resource, available, tree };
}
type Organization = ReturnType<typeof useProbationOrganization>;

export function OrganizationStatus({
  organization,
}: {
  organization: Organization;
}) {
  const { data, error, available, refresh } = organization;
  if (!data && !error) return <p role="status">正在读取飞书组织架构…</p>;
  const observedAt = data?.observedAt
    ? timestamp(new Date(data.observedAt * 1000).toISOString())
    : "";
  if (!available) {
    const message = error
      ? "飞书组织架构读取失败。"
      : observedAt
        ? "飞书组织架构已过期，上次同步于 " + observedAt + "。"
        : "飞书组织架构尚未同步。";
    return (
      <div className="pb-directory-status" role="status">
        <span>{message}可从 Forge 已有账号中选择。</span>
        <Button type="button" onClick={refresh}>
          重新读取
        </Button>
      </div>
    );
  }
  return (
    <div className="pb-directory-status" role="status">
      <span>飞书组织架构{observedAt && " · 同步于 " + observedAt}</span>
      {!data!.people.length && (
        <span>当前可见范围内暂无可选的飞书成员，可使用 Forge 已有账号。</span>
      )}
    </div>
  );
}

export function recipientOptions(
  organization: Organization,
  options: CaseOptions | undefined,
  employee: CaseOptions["employees"][number] | undefined,
  excludedIds: string[] = [],
): Recipient[] {
  if (!options || !employee) return [];
  const excluded = new Set([
    ...excludedIds,
    employee.employeeUserId,
    organization.data?.employeeLocalUserId,
    ...(organization.data?.employeeLocalUserIds ?? []),
  ]);
  const accounts = caseManagers(options).filter(person => !excluded.has(person.id));
  const eligible = new Set(accounts.map(person => person.id));
  const directoryPeople = organization.available
    ? organization.data!.people
    : [];
  const linked = new Set(directoryPeople.map((p) => p.localUserId));
  const directory: Recipient[] = [];
  for (const person of directoryPeople) {
    if (person.localUserId && !eligible.has(person.localUserId)) continue;
    const paths = new Set(
      person.departmentIds
        .map((id) => organization.tree.byId.get(id)?.path)
        .filter(Boolean),
    );
    directory.push({
      value: "feishu:" + person.id,
      name: person.name,
      detail: [...paths].join("、") || "部门未提供",
      departmentIds: person.departmentIds,
      local: false,
    });
  }
  const local = accounts
    .filter(p => !linked.has(p.id))
    .map((p: PersonOption) => ({
      value: p.id,
      name: personLabel(p, false),
      detail: personLabel(p) === personLabel(p, false) ? "" : "@" + p.username,
      departmentIds: [],
      local: true,
    }));
  return [
    ...directory.sort(
      (a, b) =>
        collator.compare(a.name, b.name) ||
        collator.compare(a.detail, b.detail),
    ),
    ...local,
  ];
}

export function DirectoryBrowser({ choices, selected, organization, choose, input }: {
  choices: Recipient[];
  selected?: Recipient;
  organization: Organization;
  choose: (value: string) => void;
  input: RefObject<HTMLInputElement | null>;
}) {
  const { byId, children } = organization.tree;
  const selectedDepartment = selected?.departmentIds.find(id => byId.has(id));
  const [query, setQuery] = useState("");
  const [departmentId, setDepartmentId] = useState(selectedDepartment ?? "");
  const [local, setLocal] = useState(
    selected?.local ?? (choices.length > 0 && choices.every((p) => p.local)),
  );
  const [expanded, setExpanded] = useState(() => new Set(selectedDepartment ? byId.get(selectedDepartment)?.ancestors : []));
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }); }, [input]);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const visible = choices.filter((person) => {
    if (terms.length) {
      const text = (person.name + " " + person.detail).toLocaleLowerCase();
      return terms.every((term) => text.includes(term));
    }
    if (local) return person.local;
    return departmentId && person.departmentIds.some(
      id => id === departmentId || byId.get(id)?.ancestors.includes(departmentId),
    );
  });
  const heading = terms.length ? "搜索结果" : local ? "Forge 已有账号" : byId.get(departmentId)?.label;

  function browse(id: string, isLocal: boolean) {
    setQuery("");
    setLocal(isLocal);
    setDepartmentId(id);
  }
  function branches(parentId: string): ReactNode {
    return children.get(parentId)?.map((department) => {
      const hasChildren = children.has(department.id);
      const isOpen = expanded.has(department.id);
      return (
        <li key={department.id}>
          <Button
            type="button"
            aria-pressed={
              !local && !terms.length && departmentId === department.id
            }
            aria-expanded={hasChildren ? isOpen : undefined}
            onClick={() => {
              browse(department.id, false);
              if (hasChildren)
                setExpanded((current) => {
                  const next = new Set(current);
                  if (isOpen && departmentId === department.id)
                    next.delete(department.id);
                  else next.add(department.id);
                  return next;
                });
            }}
          >
            {hasChildren ? (
              isOpen ? (
                <ChevronDown aria-hidden="true" size={16} />
              ) : (
                <ChevronRight aria-hidden="true" size={16} />
              )
            ) : (
              <Folder aria-hidden="true" size={16} />
            )}
            {department.label}
          </Button>
          {hasChildren && isOpen && <ul>{branches(department.id)}</ul>}
        </li>
      );
    });
  }
  return (
    <div className="pb-directory-content">
      <div className="pb-directory-search ui-search-field">
        <Search size={16} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          aria-label="搜索姓名或部门"
          placeholder="搜索姓名或部门"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="pb-directory-browser">
        <nav aria-label="主管来源" className="pb-department-list">
          <ul>{branches("")}</ul>
          {choices.some((p) => p.local) && (
            <Button
              type="button"
              aria-pressed={!terms.length && local}
              onClick={() => browse("", true)}
            >
              Forge 已有账号
            </Button>
          )}
        </nav>
        <section className="pb-directory-people" aria-label="可选人员">
          {heading && <h3>{heading} · {visible.length} 人</h3>}
          {visible.length ? (
            <ul>
              {visible.map((p) => (
                <li key={p.value}>
                  <Button
                    type="button"
                    aria-pressed={p.value === selected?.value}
                    onClick={() => choose(p.value)}
                  >
                    <span>
                      <strong>{p.name}</strong>
                      <small>
                        {[p.local && "Forge 账号", p.detail]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    {p.value === selected?.value && (
                      <Check size={18} aria-hidden="true" />
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {terms.length
                ? "没有找到匹配的人员。请核对姓名或部门名称。"
                : heading ? "当前范围内没有可选人员。" : "选择部门或搜索姓名。"}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

export function OrganizationPicker({
  label,
  name,
  choices,
  selected,
  organization,
  onChange,
  onBrowse,
  triggerRef,
}: {
  label: string;
  name: "manager";
  choices: Recipient[];
  selected?: Recipient;
  organization: Organization;
  onChange: (value: string) => void;
  onBrowse?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const placeholder = "请选择主管";
  if (!organization.available)
    return (
      <div className="pb-directory-field">
        <label>
          {label}
          <ChoiceSelect
            aria-label={label}
            name={name}
            required
            placeholder={placeholder}
            value={selected?.value ?? ""}
            onValueChange={onChange}
            disabled={!organization.data && !organization.error}
            options={[
              { value: "", label: placeholder },
              ...choices.map((p) => ({
                value: p.value,
                label: [p.name, p.detail].filter(Boolean).join(" · "),
              })),
            ]}
          />
        </label>
        {!!(organization.data || organization.error) && !choices.length && (
          <small>暂无可选的 Forge 账号。</small>
        )}
      </div>
    );
  return (
    <div className="pb-directory-field">
      <span id={id + "-label"}>{label}</span>
      <Button
        type="button"
        className="pb-directory-trigger"
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={id + "-label " + id + "-value"}
        onClick={onBrowse ?? (() => setOpen(true))}
      >
        <span id={id + "-value"}>
          {selected?.name ?? placeholder}
          {selected && (
            <small>
              {[selected.local && "Forge 账号", selected.detail]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <input type="hidden" name={name} value={selected?.value ?? ""} />
      <DialogPresence>{open && (
        <ModalShell open title={"选择" + label} className="pb-directory-dialog" initialFocusRef={input}
          onClose={() => setOpen(false)}>
          <DirectoryBrowser input={input} choices={choices} selected={selected} organization={organization}
            choose={value => { onChange(value); setOpen(false); }}/>
        </ModalShell>
      )}</DialogPresence>
    </div>
  );
}
