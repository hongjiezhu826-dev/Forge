"use client";

import { ToneInput } from "../../../vendor/tone/ui/input";
import { DateInput } from "../../components/ui/DateInput";
import { tenantFetch as fetch } from "../../../lib/client/tenantFetch";

import { FormEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Plus, Search, UserRound } from "lucide-react";

import type { AccountManagementEntry } from "../../auth/singleUserAuth";
import { canonicalUserRole, hasOwnerPermissions } from "../../auth/roles";
import type {
  EmployeeChangeRequest,
  EmployeeGovernanceSnapshot,
  EmployeeRecord,
} from "../../../db/employeeGovernance";
import type { OrganizationDirectory } from "../../../db/organizationDirectory";
import type { EmployeeReviewLocation } from "../../../db/talentMap/internalTypes";
import type { EmployeeProbationTarget } from "../../../lib/probation/types";
import { EmployeeIntakeHandoff } from "./EmployeeIntakeHandoff";
import { useDialogs } from "../../components/DialogProvider";
import { employeeRecyclePurgeDeadline, isEmployeeRecyclePurgeDue } from "../../../db/employee/recyclePolicy";
import { includesEmployeeSalary } from "../../../db/employee/salaryFields";
import { downloadEmployeeImportTemplate, parseEmployeeImportFile } from "./employeeImport";
import { ActionBar } from "../../components/ui/ActionBar";
import { Button } from "../../components/ui/Button";
import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { UpdatedValue } from "../../components/ui/UpdatedValue";
import { EmptyState } from "../../components/ui/EmptyState";
import { Field } from "../../components/ui/Field";
import { InlineNotice } from "../../components/ui/InlineNotice";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { Pagination } from "../../components/ui/Pagination";
import { PersonAvatar } from "../../components/ui/PersonAvatar";
import { SplitPaneWorkspace } from "../../components/ui/SplitPaneWorkspace";
import { StatusTag } from "../../components/ui/StatusTag";
import { Tab, Tabs } from "../../components/ui/Tabs";
import { useSiteMotion } from "../../components/ui/Motion";
import { ForgeSealMark, ForgeStampButton, HoverTrackList, OdometerNumber } from "../../components/ui/motion/primitives";
import { transitionContent } from "../../../lib/client/contentTransitions";
import { EmployeeArchive, ManualArchiveEditor, BusinessRecord } from "./EmployeeArchive";
import { archiveEventLabels, archiveStatusLabel, changedEmployeeFields, employeeFieldLabels } from "./archiveFields";
import { useUnsavedProjectGuard } from "../../projects/useUnsavedProjectGuard";

type Tab = "directory" | "approvals" | "trash" | "scopes";
type EditorMode = { kind: "new" } | { kind: "edit"; employee: EmployeeRecord } | null;
type ArchiveDirectory = EmployeeGovernanceSnapshot & { reviewLocations?: EmployeeReviewLocation[]; probationTargets?: EmployeeProbationTarget[] };
type ReviewContext = { canManageSalary: boolean; reviewLocations: EmployeeReviewLocation[]; search: string; page: number };

const directoryChange = "forge-employee-directory-location";
function readDirectoryLocation(search: string) {
  const params = new URLSearchParams(search);
  return { query: params.get("q") ?? "", requestedId: params.get("employeeId"), page: Number(params.get("page")) };
}
function subscribeToDirectory(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(directoryChange, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(directoryChange, notify);
  };
}
function updateDirectory(fields: { employeeId?: string; q?: string; page?: number }) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, String(value));
    else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, "", url);
  window.dispatchEvent(new Event(directoryChange));
}

const statusLabels: Record<string, string> = { probation: "试用期", active: "在职", leave: "离职/离岗" };

function EmploymentStatus({ status }: { status: EmployeeRecord["employmentStatus"] }) {
  return <StatusTag className="employee-status" status={status === "active" ? "success" : status === "probation" ? "warning" : "neutral"}>
    {statusLabels[status] || archiveStatusLabel(status)}
  </StatusTag>;
}

function archiveEmployeeNumber(employee: EmployeeRecord) {
  return employee.rosterNumber?.value ?? employee.employeeNo;
}

function archiveNumberLabel(employee: EmployeeRecord) {
  const roster = employee.rosterNumber;
  if (!roster) return employee.employeeNo ? `工号 ${employee.employeeNo}` : "工号未记录";
  if (!roster.value) return "花名册工号未填";
  return `花名册工号 ${roster.value}${roster.verified ? "" : "（待核对）"}`;
}

function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
}

function moneyLabel(cents: number | null, currency: string) {
  if (cents === null) return "未设置";
  try { return new Intl.NumberFormat("zh-CN", { style: "currency", currency: currency || "CNY" }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)}（${currency}，币种待核对）`; }
}

async function api(method: string, body?: Record<string, unknown>, query = "") {
  const response = await fetch(`/api/admin/employees${query}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json() as Record<string, unknown> & { error?: string };
  if (!response.ok) {
    if (response.status === 409 && data.code !== "EMPLOYEE_ARCHIVE_ROSTER_MANAGED" && data.code !== "EMPLOYEE_ARCHIVE_ROSTER_FIELDS") {
      throw new Error("档案已被他人更新或来源记录已变化。已保留本次输入，请核对最新档案后重新提交。");
    }
    throw new Error(data.error || "员工档案治理操作失败。");
  }
  return data;
}

export function EmployeeGovernanceWorkspace({
  accounts,
  currentUser,
  initialData,
  initialSearch = "",
  organization,
}: {
  accounts: AccountManagementEntry[];
  currentUser: { userId: string; username: string };
  initialData: ArchiveDirectory;
  initialSearch?: string;
  organization: OrganizationDirectory;
}) {
  const dialogs = useDialogs();
  const motion = useSiteMotion();
  const inspectorRef = useRef<HTMLElement>(null);
  const tabRegionRef = useRef<HTMLDivElement>(null);
  const searchHintId = useId();
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<Tab>("directory");
  const location = useSyncExternalStore(subscribeToDirectory, () => window.location.search, () => initialSearch);
  const { query, requestedId, page } = readDirectoryLocation(location);
  const selectedId = requestedId || data.employees[0]?.id || "";
  const [directoryPreviewId, setDirectoryPreviewId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorMode>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);

  async function leaveEditor(next: () => void) {
    if (working) return;
    if (editorDirty && !(await dialogs.confirm({ title: "放弃未保存的修改？", description: "本次输入尚未保存到员工档案。", confirmLabel: "放弃修改" }))) return;
    setEditorDirty(false); next();
  }

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return data.employees;
    return data.employees.filter((employee) => [
      employee.name, archiveEmployeeNumber(employee), employee.email, employee.centerName,
      employee.departmentName, employee.position, employee.jobLevel, employee.currentJobGrade,
      employee.qualificationLevel,
    ].join(" ").toLowerCase().includes(needle));
  }, [data.employees, query]);
  const selected = filtered.find((employee) => employee.id === selectedId) ?? null;
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const selectedPage = Math.max(1, Math.floor(filtered.findIndex(employee => employee.id === selectedId) / pageSize) + 1);
  const currentPage = Math.min(Number.isSafeInteger(page) && page > 0 ? page : selectedPage, pageCount);
  const visibleEmployees = useMemo(() => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize), [currentPage, filtered]);
  useLayoutEffect(() => {
    const list = tabRegionRef.current?.querySelector(".ui-split-pane__list");
    if (list) list.scrollTop = 0;
  }, [currentPage]);

  const centers = useMemo(() => {
    const centerMap = new Map<string, { key: string; name: string; departments: Map<string, { key: string; name: string; employees: EmployeeRecord[] }> }>();
    for (const employee of visibleEmployees) {
      const centerKey = employee.centerId || `name:${employee.centerName || "未归类中心"}`;
      const center = centerMap.get(centerKey) ?? { key: centerKey, name: employee.centerName || "未归类中心", departments: new Map() };
      const departmentKey = employee.departmentId || `name:${employee.departmentName || "未归类部门"}`;
      const department = center.departments.get(departmentKey) ?? { key: departmentKey, name: employee.departmentName || "未归类部门", employees: [] };
      department.employees.push(employee);
      center.departments.set(departmentKey, department);
      centerMap.set(centerKey, center);
    }
    return [...centerMap.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  }, [visibleEmployees]);

  async function refresh(preferredId?: string) {
    const response = await fetch("/api/admin/employees", { cache: "no-store" });
    const next = await response.json() as ArchiveDirectory & { error?: string };
    if (!response.ok) throw new Error(next.error || "员工档案刷新失败。");
    setData(next);
    if (preferredId && next.employees.some(employee => employee.id === preferredId)) updateDirectory({ employeeId: preferredId });
    if (!next.access.canView || (editor?.kind === "new" && !next.access.canCreate) || (editor?.kind === "edit" && !next.employees.some((employee) => employee.id === editor.employee.id))) { setEditor(null); setEditorDirty(false); }
  }

  async function perform(key: string, task: () => Promise<void>, message: string, rethrow = false) {
    setWorking(key); setError(""); setNotice("");
    try { await task(); setNotice(message); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "员工档案治理操作失败。"); if (rethrow) throw cause; }
    finally { setWorking(""); }
  }

  async function revokeHrbpScope(id: string) {
    const scope = data.scopes.find((item) => item.id === id);
    const currentAccount = accounts.find((account) => account.userId === currentUser.userId);
    if (scope && hasOwnerPermissions(currentAccount?.role) && scope.username === currentUser.username) {
      const confirmed = await dialogs.confirm({
        title: "撤销本人的历史 HRBP 授权？",
        description: `将撤销稳定中心“${scope.centerName}”与稳定部门“${scope.departmentName}”的历史 HRBP 授权。`,
        confirmLabel: "确认撤销",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    await perform(`scope:${id}`, async () => {
      await api("PATCH", { action: "revoke_scope", id });
      setData((current) => ({ ...current, scopes: current.scopes.filter((item) => item.id !== id) }));
    }, "HRBP 部门范围已撤销。");
  }

  function toggle(key: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function remove(employee: EmployeeRecord) {
    const confirmed = await dialogs.confirm({
      title: `将“${employee.name}”移入员工回收站？`,
      description: "移入后可在回收站恢复。",
      confirmLabel: "移入回收站",
      tone: "danger",
    });
    if (!confirmed) return;
    await perform(`delete:${employee.id}`, async () => {
      await api("DELETE", undefined, `?id=${encodeURIComponent(employee.id)}`);
      await refresh();
    }, "员工档案已移入回收站。");
  }

  async function purge(employee: EmployeeRecord) {
    const confirmed = await dialogs.confirm({
      title: `彻底删除“${employee.name}”档案？`,
      description: "此操作会永久删除员工档案及其变更记录，且无法恢复。",
      confirmLabel: "彻底删除",
      tone: "danger",
    });
    if (!confirmed) return;
    await perform(`purge:${employee.id}`, async () => {
      await api("PATCH", { action: "purge", id: employee.id });
      await refresh();
    }, "员工档案已彻底删除。");
  }

  async function purgeAllEmployees() {
    const purgeableEmployees = data.trash.filter((employee) => isEmployeeRecyclePurgeDue(employee.deletedAt, new Date()));
    if (!purgeableEmployees.length) return;
    const confirmed = await dialogs.confirm({
      title: `彻底删除 ${purgeableEmployees.length} 份员工档案？`,
      description: "仅清空已满 30 天保留期的档案，操作无法恢复。",
      confirmLabel: "一键清空",
      tone: "danger",
    });
    if (!confirmed) return;
    setWorking("purge:all"); setError(""); setNotice("");
    let successCount = 0;
    let failureCount = 0;
    try {
      for (const employee of purgeableEmployees) {
        try {
          await api("PATCH", { action: "purge", id: employee.id });
          successCount += 1;
        } catch {
          failureCount += 1;
        }
      }
      await refresh();
      if (successCount) setNotice(`已彻底删除 ${successCount} 份到期员工档案。`);
      if (failureCount) setError(`${failureCount} 份员工档案未能删除，已继续保留，请刷新后重试。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "员工档案治理操作失败。");
    } finally {
      setWorking("");
    }
  }

  async function importEmployeeFile(file: File) {
    setWorking("bulk-import"); setError(""); setNotice("");
    try {
      const rows = await parseEmployeeImportFile(file, data.access.canManageSalary);
      const confirmed = await dialogs.confirm({
        title: `导入 ${rows.length} 名员工档案？`,
        description: "将按工号新增或更新在职员工档案。",
        confirmLabel: "确认导入",
      });
      if (!confirmed) return;
      const result = await api("POST", { action: "bulk_import", rows });
      const summary = result.summary as { created?: number; updated?: number; total?: number } | undefined;
      await refresh();
      setNotice(`已导入 ${summary?.total ?? rows.length} 名员工：新增 ${summary?.created ?? 0}，更新 ${summary?.updated ?? 0}。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "员工档案导入失败。");
    } finally {
      setWorking("");
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  const visibleRequests = data.access.canManageSalary ? data.requests : data.requests.filter(request => !includesEmployeeSalary(request.patch));
  const pending = visibleRequests.filter((request) => request.status === "pending").length;
  const canCreate = data.access.canCreate && !data.access.rosterManaged;
  const canImport = canCreate && data.access.canEditDirectly;
  const canDownloadTemplate = canCreate;
  const mobileProfile = editor || (requestedId && directoryPreviewId !== requestedId);
  const detailId = editor?.kind === "edit" ? editor.employee.id : selectedId;
  const reviewContext: ReviewContext = {
    canManageSalary: data.access.canManageSalary,
    reviewLocations: data.reviewLocations?.filter(record => record.employeeId === detailId) ?? [],
    search: query, page: currentPage,
  };
  const tabs: Array<{ id: Tab; label: string; count: number; visible: boolean }> = [
    { id: "directory", label: "员工档案", count: data.employees.length, visible: true },
    { id: "approvals", label: data.access.canApprove ? "Owner 审批" : "我的申请", count: pending, visible: data.access.canApprove || data.access.canSubmitChanges },
    { id: "trash", label: "员工回收站", count: data.trash.length, visible: data.access.canRestore },
    { id: "scopes", label: "部门权限范围", count: data.scopes.length + data.managerScopes.length, visible: data.access.canManageScopes },
  ];

  return <section className="employee-console" data-motion-scope="employees">
    <Tabs contentTransition={false} className="employee-tabs ui-tabs--underline" label="员工档案治理模块" onValueChange={(value) => {const animate=motion.enabled&&motion.getInputMode()==='pointer';void leaveEditor(() => transitionContent({kind:"tab",direction:tabs.findIndex(item=>item.id===value)>=tabs.findIndex(item=>item.id===tab)?1:-1,region:()=>tabRegionRef.current,enabled:animate,reducedMotion:motion.reducedMotion,update:()=>{setTab(value as Tab);setEditor(null);}}));}} value={tab}>{tabs.filter((item) => item.visible).map((item) => <Tab key={item.id} value={item.id}><span>{item.label}</span><b className="ui-tab__count"><OdometerNumber value={item.count} /></b></Tab>)}</Tabs>
    {error && !editor && <p className="employee-feedback is-error" role="alert">{error}</p>}
    {notice && <p className="employee-feedback is-success" role="status">{notice}</p>}
    {data.access.legacyReadOnly && <InlineNotice className="employee-warning" title="当前为只读权限" tone="warning">可查看 {data.access.legacyBusinessUnits.join("、")}，请联系负责人重新分配中心与部门范围。</InlineNotice>}
    {data.access.departmentManagerReadOnly && <InlineNotice className="employee-warning" title="部门经理 · 授权部门只读">可查看授权部门员工档案，不可修改。</InlineNotice>}
    <div ref={tabRegionRef} data-motion-region="tab" className="employee-tab-region">{tab === "directory" && <SplitPaneWorkspace
      className={mobileProfile ? "employee-directory-layout employee-directory-layout--profile" : "employee-directory-layout"}
      sidebarWidth={312}
      sidebarHeader={<header className="employee-directory-head">
        <div className="employee-directory-top">
          <div className="employee-directory-title">
            <h2>组织目录</h2>
            <span aria-label={query ? `筛选 ${filtered.length} 人，共授权 ${data.employees.length} 人` : `授权范围 ${data.employees.length} 人`}><OdometerNumber value={filtered.length} /></span>
          </div>
          {(canCreate || canImport || canDownloadTemplate) && <div className="employee-directory-actions" role="group" aria-label="组织目录操作">
            {canCreate && <Button size="small" variant="primary" disabled={Boolean(working)} icon={<Plus size={15} />} onClick={() => void leaveEditor(() => setEditor({ kind: "new" }))}>新建档案</Button>}
            {(canImport || canDownloadTemplate) && <Menu className="employee-directory-more" label="组织目录更多操作" portal triggerContent={<Ellipsis size={15} aria-hidden="true" />}>
              {canImport && <MenuItem disabled={Boolean(working)} onSelect={() => importInputRef.current?.click()}>导入员工</MenuItem>}
              {canDownloadTemplate && <MenuItem onSelect={() => void downloadEmployeeImportTemplate(data.access.canManageSalary)}>下载模板</MenuItem>}
            </Menu>}
          </div>}
        </div>
        <div className="employee-search">
          <span className="sr-only" id={searchHintId}>按姓名、工号、岗位、职等或职级搜索员工</span>
          <Field label={<span className="sr-only">搜索</span>}>
            <ToneInput aria-label="搜索" aria-describedby={searchHintId} leadingIcon={<Search aria-hidden="true" size={16} />}
              onChange={event => updateDirectory({ q: event.target.value, page: 1 })} placeholder="姓名、工号或岗位"
              title="按姓名、工号、岗位、职等或职级搜索员工" value={query} />
          </Field>
        </div>
        {canImport && <input accept=".xlsx,.csv" aria-label="选择员工档案导入文件" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importEmployeeFile(file);
        }} ref={importInputRef} type="file" />}
      </header>}
      sidebar={<div className="employee-tree" data-motion-scope="employee-directory" data-motion-region="page">
          {centers.map((center) => {
            const centerCollapsed = collapsed.has(`c:${center.key}`);
            const total = [...center.departments.values()].reduce((sum, item) => sum + item.employees.length, 0);
            return <section className="employee-center" key={center.key}>
              <Button aria-expanded={!centerCollapsed} className="employee-center-toggle" icon={centerCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />} onClick={() => toggle(`c:${center.key}`)} variant="quiet"><span>{center.name}</span><b>本页 {total} 人</b></Button>
              {!centerCollapsed && [...center.departments.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN")).map((department) => {
                const departmentCollapsed = collapsed.has(`d:${center.key}:${department.key}`);
                return <section className="employee-department" key={department.key}>
                  <Button aria-expanded={!departmentCollapsed} className="employee-department-toggle" icon={departmentCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />} onClick={() => toggle(`d:${center.key}:${department.key}`)} variant="quiet"><span>{department.name}</span><b>本页 {department.employees.length} 人</b></Button>
                  {!departmentCollapsed && <HoverTrackList className="employee-rows" itemSelector=".employee-row">{department.employees.sort((a, b) =>
                    a.name.localeCompare(b.name, "zh-CN") || archiveEmployeeNumber(a).localeCompare(archiveEmployeeNumber(b), "zh-CN") || a.id.localeCompare(b.id)
                  ).map(employee => <Button
                    aria-pressed={selectedId === employee.id}
                    className={selectedId === employee.id ? "employee-row is-selected" : "employee-row"}
                    key={employee.id}
                    onClick={event => {
                      const source = event.currentTarget;
                      void leaveEditor(() => {
                        if (employee.id === requestedId && !editor && directoryPreviewId !== requestedId) return;
                        transitionContent({
                          kind: "detail", direction: 1, region: () => inspectorRef.current,
                          enabled: motion.enabled && motion.getInputMode() === "pointer", reducedMotion: motion.reducedMotion,
                          source, title: source.querySelector<HTMLElement>("strong,b"), targetTitle: () => inspectorRef.current?.querySelector("h2") ?? null,
                          update: () => {
                            setDirectoryPreviewId(null);
                            updateDirectory({ employeeId: employee.id, page: currentPage });
                            setEditor(null);
                            if (window.matchMedia?.("(max-width: 767px)").matches) requestAnimationFrame(() => inspectorRef.current?.focus());
                          },
                        });
                      });
                    }}
                    variant="quiet">
                    <PersonAvatar name={employee.name} size="sm" />
                    <span className="employee-row-copy">
                      <span className="employee-row-name"><b title={employee.name}>{employee.name}</b><EmploymentStatus status={employee.employmentStatus} /></span>
                      <small>{[employee.rosterNumber ? archiveNumberLabel(employee) : employee.employeeNo, employee.position || "岗位待补充", employee.jobLevel && `职等 ${employee.jobLevel}`, employee.currentJobGrade].filter(Boolean).join(" · ")}</small>
                    </span>
                  </Button>)}</HoverTrackList>}
                </section>;
              })}
            </section>;
          })}
          {!centers.length && <div className="employee-empty"><p>{data.access.rosterManaged
            ? query ? `当前可查看的花名册中没有匹配“${query}”的员工。` : "当前授权范围内暂无花名册员工。"
            : query ? `“${query}”没有匹配的员工档案。` : "当前授权范围暂无员工档案。"}</p>{query && <Button onClick={() => updateDirectory({ q: "", page: 1 })}>清除筛选</Button>}</div>}
      </div>}
      sidebarFooter={<Pagination label="员工档案分页" contentTransition="entry" onPageChange={page => updateDirectory({ page })} page={currentPage} pageCount={pageCount} summary={<>共 {filtered.length} 人</>} total={filtered.length} />}
      detail={<aside ref={inspectorRef} className="employee-inspector" data-motion-region="detail" tabIndex={-1}>
        {!editor && requestedId && <Button className="employee-back-to-directory" icon={<ChevronLeft size={16} />} size="small" variant="quiet" onClick={() => transitionContent({
          kind: "detail", direction: -1, region: () => tabRegionRef.current?.querySelector(".ui-split-pane__sidebar") ?? null,
          enabled: motion.enabled && motion.getInputMode() === "pointer", reducedMotion: motion.reducedMotion,
          update: () => {
            setDirectoryPreviewId(requestedId);
            requestAnimationFrame(() => {
              const row = tabRegionRef.current?.querySelector<HTMLElement>('.employee-row[aria-pressed="true"]');
              (row ?? tabRegionRef.current?.querySelector<HTMLInputElement>(".employee-search input"))?.focus();
            });
          },
        })}>返回组织目录</Button>}
        {editor ? <EmployeeEditor reviewContext={reviewContext} key={editor.kind === "edit" ? editor.employee.id : "new"} employee={editor.kind === "edit" ? editor.employee : null} latestEmployee={editor.kind === "edit" ? data.employees.find((employee) => employee.id === editor.employee.id) ?? null : null} organization={organization} requestApproval={!data.access.canEditDirectly} saving={Boolean(working)} onDirtyChange={setEditorDirty} onCancel={() => { setEditor(null); setEditorDirty(false); }} onReload={() => refresh(editor.kind === "edit" ? editor.employee.id : undefined)} onSave={(patch, reason) => perform("save", async () => {
          if (editor.kind === "new") {
            const created = await api("POST", { action: "create", employee: patch });
            const id = (created.employee as { id?: string } | undefined)?.id;
            await refresh(id);
          } else {
            await api("PATCH", { action: "update", id: editor.employee.id, patch, reason, expectedVersion: editor.employee.version });
            await refresh(editor.employee.id);
          }
          setEditor(null); setEditorDirty(false);
        }, editor.kind === "new" ? "员工档案已建立。" : data.access.canEditDirectly ? "员工档案已更新。" : "变更已提交 Owner 审批。", true)} />
          : selected ? <EmployeeDetail employee={selected} intake={<EmployeeIntakeHandoff key={selected.id} employee={selected} directory={organization}
              target={data.probationTargets?.find(target => target.employeeId === selected.id)} busy={Boolean(working)}
              onSave={data.access.canEditDirectly ? patch => perform("intake", async () => {
                await api("PATCH", { action:"update", id:selected.id, patch, reason:"补入职资料", expectedVersion:selected.version });
                await refresh(selected.id);
              }, "入职资料已保存。", true) : undefined} />} {...reviewContext} audit={data.audit.filter((event) => event.employeeId === selected.id)} pendingRequest={visibleRequests.find((request) => request.employeeId === selected.id && request.status === "pending")} canDelete={data.access.canDelete} canEdit={data.access.canEditDirectly || data.access.canSubmitChanges} working={Boolean(working)} onDelete={() => void remove(selected)} onEdit={() => setEditor({ kind: "edit", employee: selected })} />
            : requestedId && !data.employees.some(employee => employee.id === requestedId) ? <p className="employee-empty">{data.access.rosterManaged ? "当前可查看的花名册中找不到这份档案。" : "该员工档案不存在或不在当前授权范围。"}</p>
            : <EmptyState icon={<UserRound size={26} strokeWidth={1.6} />} variant="empty" title="选择一份员工档案" />}
      </aside>}
    />}

    {tab === "approvals" && <ApprovalQueue requests={visibleRequests} employees={data.employees} audit={data.audit} organization={organization} canApprove={data.access.canApprove} working={working} onReview={(request, decision, note) => perform(`review:${request.id}`, async () => { await api("PATCH", { action: "review", id: request.id, decision, note }); await refresh(request.employeeId); }, decision === "approved" ? "档案变更已批准并写入。" : "档案变更已驳回。")} />}
    {tab === "trash" && <EmployeeTrash canPurge={data.access.canDelete} employees={data.trash} working={working} onPurge={purge} onPurgeAll={purgeAllEmployees} onRestore={(employee) => perform(`restore:${employee.id}`, async () => { await api("PATCH", { action: "restore", id: employee.id }); await refresh(employee.id); }, "员工档案已手动恢复。")}/>}
    {tab === "scopes" && <div className="employee-governance-stack">{data.scopes.length > 0 && <section className="employee-panel">
      <header><h2>历史 HRBP 授权</h2></header>
      <ScopeList scopes={data.scopes} working={working} onRevoke={revokeHrbpScope} />
    </section>}<ScopeManager accounts={accounts} scopes={data.managerScopes} organization={organization} working={working} onGrant={(userId, centerId, departmentId) => perform("manager-scope:grant", async () => { await api("POST", { action: "grant_manager_scope", userId, centerId, departmentId }); await refresh(); }, "部门经理资料范围已分配。") } onRevoke={(id) => perform(`manager-scope:${id}`, async () => { await api("PATCH", { action: "revoke_manager_scope", id }); setData((current) => ({ ...current, managerScopes: current.managerScopes.filter((item) => item.id !== id) })); }, "部门经理资料范围已撤销。")}/></div>}</div>
  </section>;
}

function EmployeeDetail({ employee, canManageSalary, intake, reviewLocations, search, page, audit, pendingRequest, canDelete, canEdit, working, onDelete, onEdit }: {
  employee: EmployeeRecord;
  canManageSalary: boolean;
  intake?: React.ReactNode;
  reviewLocations: EmployeeReviewLocation[];
  search: string;
  page: number;
  audit: EmployeeGovernanceSnapshot["audit"];
  pendingRequest?: EmployeeChangeRequest;
  canDelete: boolean;
  canEdit: boolean;
  working: boolean;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const organizationLabel = [employee.centerName, employee.departmentName].filter(Boolean).join(" / ");
  const identityLine = [archiveNumberLabel(employee), employee.departmentName, employee.position || "岗位待补充"].filter(Boolean).join(" · ");
  const assignment = [
    { label: "中心 / 部门", value: organizationLabel },
    { label: "入职时间", value: employee.hireDate ? <time dateTime={employee.hireDate}>{dateLabel(employee.hireDate)}</time> : null },
    { label: "邮箱", value: employee.email },
  ];
  const compensation = [
    ...(canManageSalary ? [
      { label: "当前薪资", value: employee.currentSalary === null ? "" : moneyLabel(employee.currentSalary, employee.salaryCurrency) },
      { label: "固薪", value: employee.fixedSalary === null ? "" : moneyLabel(employee.fixedSalary, employee.salaryCurrency) },
      { label: "绩效", value: employee.performanceSalary === null ? "" : moneyLabel(employee.performanceSalary, employee.salaryCurrency) },
    ] : []),
    { label: "职等", value: employee.jobLevel },
    { label: "当前职级", value: employee.currentJobGrade },
  ];
  const hasCompensation = (canManageSalary && employee.hasCommission) || compensation.some(fact => fact.value);
  return <article className="employee-detail">
    <div className="employee-detail-heading">
      <header>
        <PersonAvatar name={employee.name} size="lg" />
        <div className="employee-detail-identity">
          <div className="employee-detail-name"><h2><UpdatedValue className="record-change-value" value={employee.id}>{employee.name}</UpdatedValue></h2><EmploymentStatus status={employee.employmentStatus} /></div>
          <p>{identityLine}</p>
          {employee.updatedAt && <small>更新于 {dateLabel(employee.updatedAt)}</small>}
        </div>
      </header>
      {(canEdit || canDelete) && <div className="employee-detail-actions">
        {canEdit && <Button variant="secondary" size="small" disabled={working} onClick={onEdit}>编辑档案</Button>}
        {canDelete && <Menu className="employee-detail-more" label="档案操作" portal triggerContent={<Ellipsis size={18} aria-hidden="true" />}>
          <MenuItem disabled={working} tone="danger" onSelect={onDelete}>移入回收站</MenuItem>
        </Menu>}
      </div>}
      {pendingRequest && <p className="employee-pending">存在待 Owner 审批的变更 · {dateLabel(pendingRequest.createdAt)}</p>}
    </div>
    <section><h3>任职概览</h3>
      {assignment.some(fact => fact.value) && <dl>{assignment.filter(fact => fact.value).map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {assignment.some(fact => !fact.value) && <p className="employee-muted">待补充 · {assignment.filter(fact => !fact.value).map(fact => fact.label).join("、")}</p>}
    </section>
    <section><h3>{canManageSalary ? "薪酬与职级" : "职等与职级"}</h3>
      {hasCompensation ? <>
        <dl>{compensation.filter(fact => fact.value).map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {canManageSalary && <div><dt>是否有提成</dt><dd>{employee.hasCommission ? "是" : "否"}</dd></div>}
        </dl>
        {compensation.some(fact => !fact.value) && <p className="employee-muted">待补充 · {compensation.filter(fact => !fact.value).map(fact => fact.label).join("、")}</p>}
      </> : <p className="employee-muted">{canManageSalary ? "薪资、职等和职级待补充 · 无提成" : "职等和职级待补充"}</p>}
    </section>
    {intake}
    <EmployeeArchive employee={employee} reviewLocations={reviewLocations} search={search} page={page} />
    <section><h3>最近审计</h3>{audit.length ? <ol className="employee-audit">{audit.slice(0, 8).map((event) => <li key={event.id}><b>{archiveEventLabels[event.action] || "档案变更"}</b><span>{event.actorUsername} · {dateLabel(event.createdAt)}</span><small>{event.detail}</small></li>)}</ol> : <p className="employee-muted">暂无审计记录。</p>}</section>
  </article>;
}

type Draft = {
  employeeNo: string; name: string; email: string; centerId: string; departmentId: string; position: string; jobLevel: string;
  hireDate: string; employmentStatus: EmployeeRecord["employmentStatus"]; salaryYuan: string; salaryCurrency: string; fixedSalaryYuan: string; performanceSalaryYuan: string; hasCommission: "yes" | "no";
  currentJobGrade: string; qualificationLevel: string; qualificationResult: string;
  idpProgress: string; reason: string;
};

function draftFrom(employee: EmployeeRecord | null): Draft {
  return {
    employeeNo: employee ? archiveEmployeeNumber(employee) : "", name: employee?.name ?? "", email: employee?.email ?? "",
    centerId: employee?.centerId ?? "", departmentId: employee?.departmentId ?? "", position: employee?.position ?? "", jobLevel: employee?.jobLevel ?? "",
    hireDate: employee?.hireDate ?? "", employmentStatus: employee?.employmentStatus ?? "active",
    salaryYuan: employee?.currentSalary === null || employee?.currentSalary === undefined ? "" : String(employee.currentSalary / 100),
    salaryCurrency: employee?.salaryCurrency ?? "CNY", fixedSalaryYuan: employee?.fixedSalary === null || employee?.fixedSalary === undefined ? "" : String(employee.fixedSalary / 100), performanceSalaryYuan: employee?.performanceSalary === null || employee?.performanceSalary === undefined ? "" : String(employee.performanceSalary / 100), hasCommission: employee?.hasCommission ? "yes" : "no",
    currentJobGrade: employee?.currentJobGrade ?? "", qualificationLevel: employee?.qualificationLevel ?? "",
    qualificationResult: employee?.qualificationResult ?? "", idpProgress: String(employee?.idpProgress ?? 0),
    reason: "",
  };
}

function salaryCents(raw: string, label: string) {
  if (raw === "") return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`请输入有效的${label}。`);
  return Math.round(amount * 100);
}

function EmployeeEditor({ employee, latestEmployee, reviewContext, organization, requestApproval, saving, onCancel, onReload, onSave, onDirtyChange }: {
  employee: EmployeeRecord | null;
  latestEmployee: EmployeeRecord | null;
  reviewContext: ReviewContext;
  organization: OrganizationDirectory;
  requestApproval: boolean;
  saving: boolean;
  onCancel: () => void;
  onReload: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (patch: Record<string, unknown>, reason: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => draftFrom(employee));
  const [error, setError] = useState("");
  const [history, setHistory] = useState(employee?.qualificationHistory ?? []);
  const [materials, setMaterials] = useState(employee?.qualificationMaterials ?? []);
  const [plan, setPlan] = useState(employee?.idpPlan ?? null);
  const [latestLoaded, setLatestLoaded] = useState(false);
  const rosterManaged = Boolean(employee?.rosterNumber);
  const qualificationLinked = Boolean(employee?.qualificationEmployeeId);
  const planLinked = qualificationLinked || Boolean(employee?.idpPlan?.id || employee?.idpPlan?.source);
  const originalDraft = draftFrom(employee);
  const dirty = JSON.stringify(draft) !== JSON.stringify(originalDraft) || JSON.stringify(history) !== JSON.stringify(employee?.qualificationHistory ?? []) || JSON.stringify(materials) !== JSON.stringify(employee?.qualificationMaterials ?? []) || JSON.stringify(plan) !== JSON.stringify(employee?.idpPlan ?? null);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useUnsavedProjectGuard(dirty, "员工档案有未保存修改，离开后将丢失。确定离开？");
  const dialogs = useDialogs();
  async function cancel() {
    if (dirty && !(await dialogs.confirm({ title: "放弃未保存的修改？", description: "本次输入尚未保存到员工档案。", confirmLabel: "放弃修改" }))) return;
    onCancel();
  }
  const centers = organization.centers.filter((item) => item.status === "active");
  const departments = organization.departments.filter((item) => item.status === "active" && item.centerId === draft.centerId);
  const set = (key: keyof Draft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      const next: Record<string, unknown> = {
        ...(!rosterManaged && { employeeNo: draft.employeeNo, name: draft.name, centerId: draft.centerId, departmentId: draft.departmentId,
          position: draft.position, hireDate: draft.hireDate, employmentStatus: draft.employmentStatus }),
        email: draft.email, jobLevel: draft.jobLevel, currentJobGrade: draft.currentJobGrade,
        ...(reviewContext.canManageSalary && {
          currentSalary: salaryCents(draft.salaryYuan, "当前薪资"), fixedSalary: salaryCents(draft.fixedSalaryYuan, "固薪"),
          performanceSalary: salaryCents(draft.performanceSalaryYuan, "绩效"), salaryCurrency: draft.salaryCurrency,
          hasCommission: draft.hasCommission === "yes",
        }),
        ...(!qualificationLinked ? { qualificationLevel: draft.qualificationLevel, qualificationResult: draft.qualificationResult, qualificationHistory: history, qualificationMaterials: materials } : {}),
        ...(!planLinked ? { idpProgress: Number(draft.idpProgress), idpPlan: plan } : {}),
      };
      const patch = employee ? changedEmployeeFields(employee, next) : next;
      if (!Object.keys(patch).length) { setError("尚未修改档案内容。"); return; }
      await onSave(patch, draft.reason);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "档案内容格式不正确。"); }
  }
  const focusHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);

  return <form className="employee-editor" onSubmit={submit}>
    <header><div><p>{employee ? `${archiveNumberLabel(employee)}` : "人工维护档案"}</p><h2 ref={focusHeading} tabIndex={-1}>{employee ? `编辑 ${employee.name}` : "建立员工档案"}</h2></div><Button disabled={saving} onClick={() => void cancel()}>关闭</Button></header>
    <div className="employee-editor-body">
    {error && <p className="employee-feedback is-error" role="alert">{error}</p>}
    {error.includes("档案已被他人更新") && <div className="employee-conflict"><Button disabled={saving} onClick={() => void onReload().then(() => setLatestLoaded(true)).catch((cause) => setError(cause instanceof Error ? cause.message : "最新档案加载失败。"))}>加载最新档案</Button>{latestLoaded && latestEmployee && <details open><summary>最新档案</summary><EmployeeDetail {...reviewContext} employee={latestEmployee} audit={[]} canDelete={false} canEdit={false} working={false} onDelete={() => undefined} onEdit={() => undefined} /></details>}</div>}
    <fieldset><legend>基本任职</legend>
      <div className="employee-form-grid">
        <label>姓名<input onChange={e => set("name", e.target.value)} readOnly={rosterManaged} required value={draft.name} /></label>
        {employee?.rosterNumber
          ? <label>花名册工号<input readOnly value={employee.rosterNumber.value || "未填"} /></label>
          : <label>工号<input onChange={e => set("employeeNo", e.target.value)} value={draft.employeeNo} /></label>}
        <label>邮箱<input onChange={e => set("email", e.target.value)} type="email" value={draft.email} /></label>
        <label>入职时间<DateInput onValueChange={dateValue => set("hireDate", dateValue)} readOnly={rosterManaged} type="date" value={draft.hireDate} /></label>
        {rosterManaged && employee ? <>
          <label>中心<input readOnly value={employee.centerName || "未填"} /></label>
          <label>部门<input readOnly value={employee.departmentName || "未填"} /></label>
        </> : <>
          <label>中心<ChoiceSelect aria-label="中心" onValueChange={next => setDraft(current => ({ ...current, centerId: next, departmentId: "" }))} placeholder="请选择中心" required value={draft.centerId} options={[{ value: "", label: "请选择中心" }, ...centers.map(item => ({ value: item.id, label: item.label }))]} /></label>
          <label>部门<ChoiceSelect aria-label="部门" onValueChange={next => set("departmentId", next)} placeholder="请选择部门" required value={draft.departmentId} options={[{ value: "", label: "请选择部门" }, ...departments.map(item => ({ value: item.id, label: item.label }))]} /></label>
        </>}
        <label>岗位<input onChange={e => set("position", e.target.value)} readOnly={rosterManaged} value={draft.position} /></label>
        <label>职等<input onChange={e => set("jobLevel", e.target.value)} placeholder="如：M5 / P6" value={draft.jobLevel} /></label>
        <label>在职状态<ChoiceSelect aria-label="在职状态" disabled={rosterManaged} onValueChange={next => set("employmentStatus", next)} value={draft.employmentStatus} options={[
          { value: "probation", label: "试用期" },
          { value: "active", label: "在职" },
          { value: "leave", label: "离职/离岗" },
          ...(!statusLabels[draft.employmentStatus] ? [{ value: draft.employmentStatus, label: archiveStatusLabel(draft.employmentStatus) }] : []),
        ]} /></label>
      </div>
    </fieldset>
    <fieldset><legend>{reviewContext.canManageSalary ? "薪酬与能力" : "职级与能力"}</legend><div className="employee-form-grid">{reviewContext.canManageSalary && <><label>当前薪资（元）<input min="0" onChange={(e) => set("salaryYuan", e.target.value)} step="0.01" type="number" value={draft.salaryYuan} /></label><label>币种<input onChange={(e) => set("salaryCurrency", e.target.value.toUpperCase())} value={draft.salaryCurrency} /></label><label>固薪（元）<input min="0" onChange={(e) => set("fixedSalaryYuan", e.target.value)} step="0.01" type="number" value={draft.fixedSalaryYuan} /></label><label>绩效（元）<input min="0" onChange={(e) => set("performanceSalaryYuan", e.target.value)} step="0.01" type="number" value={draft.performanceSalaryYuan} /></label><label>是否有提成<ChoiceSelect aria-label="是否有提成" onValueChange={(next) => set("hasCommission", next === "yes" ? "yes" : "no")} value={draft.hasCommission} options={[{ value: "no", label: "否" }, { value: "yes", label: "是" }]} /></label></>}<label>当前职级<input onChange={(e) => set("currentJobGrade", e.target.value)} value={draft.currentJobGrade} /></label>{!qualificationLinked && <><label>认证等级<input onChange={(e) => set("qualificationLevel", e.target.value)} value={draft.qualificationLevel} /></label><label>认证结果<ChoiceSelect aria-label="认证结果" onValueChange={(next) => set("qualificationResult", next)} placeholder="未记录" value={draft.qualificationResult} options={[{ value: "", label: "未记录" }, { value: "pending", label: "待确认" }, { value: "pass", label: "通过" }, { value: "conditional", label: "有条件通过" }, { value: "not-pass", label: "未通过" }, ...(draft.qualificationResult && !["pending","pass","conditional","not-pass"].includes(draft.qualificationResult) ? [{ value: draft.qualificationResult, label: archiveStatusLabel(draft.qualificationResult) }] : [])]} /></label></>}{!planLinked && <label>IDP 完成度（%）<input max="100" min="0" onChange={(e) => set("idpProgress", e.target.value)} type="number" value={draft.idpProgress} /></label>}</div></fieldset>
    <ManualArchiveEditor employee={employee} history={history} materials={materials} plan={plan} onHistory={setHistory} onMaterials={setMaterials} onPlan={setPlan} />
    {requestApproval && <label className="employee-reason">提交依据<textarea onChange={(e) => set("reason", e.target.value)} placeholder="说明事实依据、变更原因与相关材料" required rows={4} value={draft.reason} /></label>}
    </div>
    <footer><ActionBar surface="footer"
      secondary={<Button disabled={saving} onClick={() => void cancel()}>取消</Button>}
      primary={<Button variant="primary" loading={saving} type="submit">{requestApproval ? "提交 Owner 审批" : "保存档案"}</Button>}
    /></footer>
  </form>;
}

function ApprovalValue({ field, value, organization, currency }: { field: string; value: unknown; organization: OrganizationDirectory; currency: string }) {
  if (value === undefined) return <>提交时原值未保留</>;
  if (["currentSalary", "fixedSalary", "performanceSalary"].includes(field)) return <>{moneyLabel(value === null ? null : Number(value), currency)}</>;
  if (field === "centerId" || field === "departmentId") return <>{(field === "centerId" ? organization.centers : organization.departments).find((item) => item.id === value)?.label || "原组织已停用或未匹配"}</>;
  if (field === "employmentStatus") return <>{statusLabels[value as keyof typeof statusLabels] || archiveStatusLabel(value)}</>;
  if (field === "qualificationResult") return <>{archiveStatusLabel(value)}</>;
  if (typeof value === "object") return <BusinessRecord value={value} />;
  return <>{value === "" ? "未记录" : typeof value === "boolean" ? value ? "是" : "否" : String(value)}</>;
}

function ApprovalQueue({ requests, employees, audit, organization, canApprove, working, onReview }: { requests: EmployeeChangeRequest[]; employees: EmployeeRecord[]; audit: EmployeeGovernanceSnapshot["audit"]; organization: OrganizationDirectory; canApprove: boolean; working: string; onReview: (request: EmployeeChangeRequest, decision: "approved" | "rejected", note: string) => Promise<void> }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const ordered = [...requests].sort((a, b) => (a.status === "pending" ? -1 : 1) - (b.status === "pending" ? -1 : 1) || b.createdAt.localeCompare(a.createdAt));
  return <section className="employee-panel"><header><h2>{canApprove ? "Owner 审批队列" : "我的变更申请"}</h2></header><div className="employee-request-list">{ordered.map((request) => {
    const current = employees.find((item) => item.id === request.employeeId);
    const candidates = audit.filter((event) => event.employeeId === request.employeeId && event.action === "submit_change" && event.actorUsername === request.requestedBy && event.createdAt === request.createdAt && event.beforeSnapshot.version === request.baseVersion && Object.keys(request.patch).every((key) => JSON.stringify(event.afterSnapshot[key]) === JSON.stringify((request.patch as Record<string, unknown>)[key])));
    const before = candidates.length === 1 ? candidates[0].beforeSnapshot : current?.version === request.baseVersion ? current as unknown as Record<string, unknown> : {};
    const stale = !current || current.version !== request.baseVersion;
    return <article key={request.id} className="employee-request-card"><ForgeSealMark visible={request.status === "approved"} animated={false} text="已核准 · 归档" /><div className="employee-request-title"><span className={"is-" + request.status}>{({ pending: "待审批", approved: "已批准", rejected: "已驳回" })[request.status]}</span><div><h3>{request.employeeName || "员工档案"}</h3><p>提交人 {request.requestedBy} · {dateLabel(request.createdAt)}</p></div></div><p>提交依据：{request.reason || "未填写依据"}</p>
      <div className="employee-comparison-wrap"><table className="employee-comparison" aria-label="档案变更比较"><thead><tr><th scope="col">字段</th><th scope="col">原值</th><th scope="col">新值</th></tr></thead><tbody>{Object.entries(request.patch).filter(([key]) => key in employeeFieldLabels).map(([key, value]) => <tr key={key}><th scope="row">{employeeFieldLabels[key]}</th><td><ApprovalValue field={key} value={before[key]} currency={String(before.salaryCurrency || current?.salaryCurrency || "CNY")} organization={organization} /></td><td><ApprovalValue field={key} value={value} currency={String(request.patch.salaryCurrency || before.salaryCurrency || "CNY")} organization={organization} /></td></tr>)}</tbody></table></div>
      {canApprove && request.status === "pending" && <div className="employee-review">{request.rosterFieldsLocked && <p className="employee-feedback">此申请包含飞书花名册维护的字段，请在花名册中修改。</p>}{stale && <p className="employee-feedback is-error">档案已更新，请核对后重新提交。</p>}<label>审批意见（可选）<textarea onChange={(event) => setNotes((previous) => ({ ...previous, [request.id]: event.target.value }))} rows={2} value={notes[request.id] || ""}/></label><Button variant="danger" disabled={Boolean(working)} onClick={() => void onReview(request, "rejected", notes[request.id] || "")}>驳回</Button><ForgeStampButton label="批准并写入" ariaLabel="批准并写入" stampedLabel="已落章写入" sealText="批" allowClickConfirm loading={working === `review:${request.id}`} disabled={Boolean(working) || stale || request.rosterFieldsLocked} onConfirm={() => onReview(request, "approved", notes[request.id] || "")} /></div>}{request.status !== "pending" && <small>由 {request.reviewedBy || "未记录"} 于 {dateLabel(request.reviewedAt)} 处理 · {request.reviewNote || "无备注"}</small>}</article>;
  })}{!ordered.length && <p className="employee-empty">暂无变更申请。</p>}</div></section>;
}

export function EmployeeTrash({ canPurge = true, employees, now = new Date(), working, onPurge, onPurgeAll, onRestore }: { canPurge?: boolean; employees: EmployeeRecord[]; now?: Date; working: string; onPurge: (employee: EmployeeRecord) => Promise<void> | void; onPurgeAll?: () => Promise<void> | void; onRestore: (employee: EmployeeRecord) => Promise<void> }) {
  const purgeableCount = employees.filter((employee) => isEmployeeRecyclePurgeDue(employee.deletedAt, now)).length;
  return <section className="employee-panel"><header className="employee-trash-heading"><div><h2>员工回收站</h2></div>{onPurgeAll && <Button disabled={!canPurge || !purgeableCount || Boolean(working)} onClick={() => void onPurgeAll()} variant="danger">一键清空</Button>}</header><div className="employee-trash-list">{employees.map((employee) => {
    const deadline = employeeRecyclePurgeDeadline(employee.deletedAt); const purgeDue = isEmployeeRecyclePurgeDue(employee.deletedAt, now);
    const purgeLabel = `彻底删除 ${employee.name}`;
    return <article key={employee.id}><PersonAvatar name={employee.name} size="sm" /><div><h3>{employee.name}</h3><p>{employee.centerName} / {employee.departmentName} · {employee.position}</p><small>{dateLabel(employee.deletedAt)} · {employee.deletedBy}</small>{!purgeDue && <small>30 天保留期结束后可彻底删除{deadline ? `（${dateLabel(deadline.toISOString())}）` : ""}。</small>}</div><div className="employee-trash-actions"><Button disabled={Boolean(working)} onClick={() => void onRestore(employee)}>恢复档案</Button><Button aria-label={purgeLabel} variant="danger" disabled={!canPurge || !purgeDue || Boolean(working)} onClick={() => void onPurge(employee)} title={!purgeDue ? "30 天保留期结束后可彻底删除" : "彻底删除"}>彻底删除</Button></div></article>;
  })}{!employees.length && <p className="employee-empty">回收站为空。</p>}</div></section>;
}

type ScopeListProps = {
  scopes: (EmployeeGovernanceSnapshot["scopes"][number] | EmployeeGovernanceSnapshot["managerScopes"][number])[];
  working: string;
  onRevoke: (id: string) => Promise<void>;
};

function ScopeList({ scopes, working, onRevoke }: ScopeListProps) {
  return <div className="employee-scope-list">{scopes.map(scope => <article key={scope.id}>
    <div><b>@{scope.username}</b><span>{scope.centerName} / {scope.departmentName}</span>
      <small>授权人 {scope.assignedBy} · {dateLabel(scope.updatedAt)}</small>
    </div>
    <Button variant="danger" disabled={Boolean(working)} onClick={() => void onRevoke(scope.id)}>撤销</Button>
  </article>)}</div>;
}

function ScopeManager({ accounts, scopes, organization, working, onGrant, onRevoke }: ScopeListProps & {
  accounts: AccountManagementEntry[];
  organization: OrganizationDirectory;
  onGrant: (userId: string, centerId: string, departmentId: string) => Promise<void>;
}) {
  const [userId, setUserId] = useState("");
  const [centerId, setCenterId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const eligible = accounts.filter(account => account.status === "active" && ["owner", "department_manager"].includes(canonicalUserRole(account.role)));
  const owner = eligible.some(account => account.userId === userId && canonicalUserRole(account.role) === "owner");
  const centers = organization.centers.filter(item => item.status === "active");
  const departments = organization.departments.filter(item => item.status === "active" && item.centerId === centerId);
  return <section className="employee-panel">
    <header><h2>经理范围授权</h2></header>
    <form className="employee-scope-form" onSubmit={event => { event.preventDefault(); void onGrant(userId, centerId, departmentId); }}>
      <label>账号<ChoiceSelect aria-label="账号" onValueChange={next => { setUserId(next); setDepartmentId(""); }} placeholder="选择账号" required value={userId} options={[{ value: "", label: "选择账号" }, ...eligible.map(item => ({ value: item.userId, label: `${item.displayName || item.username} · @${item.username}` }))]} /></label>
      <label>中心<ChoiceSelect aria-label="中心" onValueChange={next => { setCenterId(next); setDepartmentId(""); }} placeholder="选择中心" required value={centerId} options={[{ value: "", label: "选择中心" }, ...centers.map(item => ({ value: item.id, label: item.label }))]} /></label>
      {!owner && <label>部门<ChoiceSelect aria-label="部门" onValueChange={setDepartmentId} placeholder="选择部门" required value={departmentId} options={[{ value: "", label: "选择部门" }, ...departments.map(item => ({ value: item.id, label: item.label }))]} /></label>}
      <Button variant="primary" disabled={Boolean(working)} type="submit">分配范围</Button>
    </form>
    <ScopeList scopes={scopes} working={working} onRevoke={onRevoke} />
    {!scopes.length && <p className="employee-empty">尚未分配部门经理资料范围。</p>}
  </section>;
}
