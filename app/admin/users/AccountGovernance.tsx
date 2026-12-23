"use client";

import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { tenantFetch as fetch } from "../../../lib/client/tenantFetch";

import { activeUserRole, canonicalUserRole, ROLE_DISPLAY_LABELS } from "../../auth/roles";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, Eye, Trash2, X } from "lucide-react";

import type { AccountManagementEntry, UserRole } from "../../auth/singleUserAuth";
import {
  KnowledgeGovernanceWorkspace,
  type KnowledgeGovernanceData,
} from "../../knowledge/governance/KnowledgeGovernanceWorkspace";
import type { OrganizationDirectory, OrganizationOption, OrganizationOptionKind } from "../../../db/organizationDirectory";
import type { EmployeeHrbpScope, EmployeeManagerScope } from "../../../db/employeeGovernance";
import type { AccountTombstoneEntry } from "../../../db/accountLifecycle";
import { useDialogs } from "../../components/DialogProvider";
import { ActionBar } from "../../components/ui/ActionBar";
import { Button, ButtonLink, IconButton } from "../../components/ui/Button";
import { DataTable, type DataTableColumn } from "../../components/ui/DataTable";
import { DialogPresence, FormDialog } from "../../components/ui/Dialog";
import { Disclosure } from "../../components/ui/Disclosure";
import { Field } from "../../components/ui/Field";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { Pagination } from "../../components/ui/Pagination";
import { PersonAvatar } from "../../components/ui/PersonAvatar";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatusTag } from "../../components/ui/StatusTag";
import { Tab, Tabs } from "../../components/ui/Tabs";
import { HoverTrackList, MorphActionButton, OdometerNumber } from "../../components/ui/motion/primitives";
import { useTransientToast } from "../../components/ui/useTransientToast";
import { AdministrationSettings } from "./AdministrationSettings";
import { AssessmentGovernance } from "./AssessmentGovernance";

const sensitivityLabels: Record<string, string> = { normal: "普通", sensitive: "敏感", "highly-sensitive": "高度敏感" };
const visibilityLabels: Record<string, string> = { personal: "个人可见", project: "项目可见", shared: "全员共享" };
const accountStatusLabels: Record<string, string> = { pending: "待审核", active: "已启用", disabled: "已停用", deleted: "已删除" };

export type GovernanceAttachment = { id: string; ownerUsername: string; originalName: string; contentType: string; size: number; sensitivity: string; visibility: string; sourceModule: string; sourceId: string; projectId: string; extractionStatus: string; createdAt: string; updatedAt: string; };
type GovernanceTab = "accounts" | "attachments" | "internal" | "knowledge" | "assessments" | "administration";
type CredentialAction = {
  username: string;
  action: "approve" | "rotate_credential";
  role?: UserRole;
};

function formatSize(size: number) { if (!Number.isFinite(size) || size <= 0) return "—"; return size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${Math.round(size / 1024)} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`; }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : date.toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" }); }

export function AccountGovernance({ canAssignHrvp, canManageAccounts, canManageAdministration = false, canReviewAssessments = false, canReleaseUsernames, currentUsername, initialAttachments, initialAccounts, initialKnowledge, initialManagerScopes, initialOrganization, initialTab, initialTombstones }: { canAssignHrvp: boolean; canManageAccounts: boolean; canManageAdministration?: boolean; canReviewAssessments?: boolean; canReleaseUsernames: boolean; currentUsername: string; initialAttachments: GovernanceAttachment[]; initialAccounts: AccountManagementEntry[]; initialHrbpScopes?: EmployeeHrbpScope[]; initialKnowledge: KnowledgeGovernanceData; initialManagerScopes: EmployeeManagerScope[]; initialOrganization: OrganizationDirectory; initialTab: GovernanceTab; initialTombstones: AccountTombstoneEntry[]; }) {
  const dialogs = useDialogs();
  const [accounts, setAccounts] = useState(initialAccounts);
  const [tombstones, setTombstones] = useState(initialTombstones);
  const [draftRoles, setDraftRoles] = useState<Record<string, UserRole | "">>(Object.fromEntries(initialAccounts.map((account) => [account.username, account.status === "pending" ? "" : activeUserRole(account.role)])));
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  useTransientToast(error, "error", { key: "account-governance-error" });
  const [activeTab, setActiveTab] = useState<GovernanceTab>((!canReviewAssessments && initialTab === "assessments") || (!canManageAccounts && initialTab === "accounts") || (!canManageAdministration && initialTab === "administration") ? "attachments" : initialTab);
  const [attachments, setAttachments] = useState(initialAttachments);
  const [attachmentQuery, setAttachmentQuery] = useState("");
  const [organization, setOrganization] = useState(initialOrganization);
  const [managerScopes, setManagerScopes] = useState(initialManagerScopes);
  const [managerScopeDrafts, setManagerScopeDrafts] = useState<Record<string, { centerId: string; departmentId: string }>>(Object.fromEntries(initialAccounts.map((account) => [account.username, { centerId: "", departmentId: "" }])));
  const [credentialAction, setCredentialAction] = useState<CredentialAction | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [credentialError, setCredentialError] = useState("");
  const credentialFormId = useId();
  const credentialDescriptionId = useId();
  const credentialErrorId = useId();
  const credentialPasswordRef = useRef<HTMLInputElement>(null);
  const credentialSubmittingRef = useRef(false);
  const credentialSuccessFocusUsernameRef = useRef("");
  const credentialSuccessTargetsRef = useRef(new Map<string, HTMLButtonElement>());

  const registerCredentialSuccessTarget = useCallback((username: string, target: HTMLButtonElement | null) => {
    if (target) credentialSuccessTargetsRef.current.set(username, target);
    else credentialSuccessTargetsRef.current.delete(username);
  }, []);

  useEffect(() => {
    const username = credentialSuccessFocusUsernameRef.current;
    if (!username || credentialAction || working) return;
    const target = credentialSuccessTargetsRef.current.get(username);
    if (!target?.isConnected) return;
    target.focus();
    credentialSuccessFocusUsernameRef.current = "";
  }, [accounts, credentialAction, working]);

  async function governManagerScope(account: AccountManagementEntry, action: "grant" | "revoke", scopeId?: string) {
    const draft = managerScopeDrafts[account.username] || { centerId: "", departmentId: "" };
    setWorking(`${account.username}:manager-scope:${action}`); setError("");
    try {
      const response = await fetch("/api/admin/employees", {
        method: action === "grant" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "grant"
          ? { action: "grant_manager_scope", userId: account.userId, centerId: draft.centerId, departmentId: account.role === "department_manager" ? draft.departmentId : "" }
          : { action: "revoke_manager_scope", id: scopeId }),
      });
      const data = await response.json() as { scope?: EmployeeManagerScope; error?: string };
      if (!response.ok) throw new Error(data.error || "经理范围操作失败。");
      if (action === "grant" && data.scope) {
        setManagerScopes((current) => [...current.filter((scope) => scope.id !== data.scope?.id), data.scope!]);
        setManagerScopeDrafts((current) => ({ ...current, [account.username]: { centerId: "", departmentId: "" } }));
      } else {
        setManagerScopes((current) => current.filter((scope) => scope.id !== scopeId));
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "经理范围操作失败。"); } finally { setWorking(""); }
  }

  function closeCredentialDialog() {
    setNewPassword("");
    setCredentialError("");
    setCredentialAction(null);
  }

  function requestCredential(action: CredentialAction) {
    setError("");
    setNewPassword("");
    setCredentialError("");
    setCredentialAction(action);
  }

  async function act(username: string, action: "approve" | "set_role" | "disable" | "restore" | "delete" | "rotate_credential", role?: UserRole, replacement?: string) {
    const account = accounts.find(entry => entry.username === username);
    const target = account?.displayName ? `${account.displayName}（@${username}）` : `@${username}`;
    if (action === "disable" && !(await dialogs.confirm({
      title: `停用账号 ${target}？`, description: "停用后该账号无法登录，已有资料将保留。", confirmLabel: "停用账号", tone: "danger",
    }))) return;
    if (action === "set_role" && role && account && activeUserRole(account.role) !== role && !(await dialogs.confirm({
      title: `更改 ${target} 的权限？`,
      description: `从「${ROLE_DISPLAY_LABELS[activeUserRole(account.role)]}」改为「${ROLE_DISPLAY_LABELS[activeUserRole(role)]}」，可访问的模块和操作权限将随角色变化。`,
      confirmLabel: "确认更改权限",
    }))) return;
    if (action === "delete" && !(await dialogs.confirm({ title: `永久删除账号 ${username}？`, description: "个人资料将被清理，账号不能再登录。该操作无法恢复。", confirmLabel: "永久删除", tone: "danger" }))) return;
    setWorking(`${username}:${action}`); setError("");
    try {
      const request: Record<string, unknown> = { username, action };
      if (role) request.role = role;
      if (replacement !== undefined) request.newPassword = replacement;
      const response = await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
      const data = await response.json() as { accounts?: AccountManagementEntry[]; tombstones?: AccountTombstoneEntry[]; error?: string };
      if (!response.ok || !data.accounts) throw new Error(data.error || "账号操作失败。");
      if (replacement !== undefined && action === "approve") credentialSuccessFocusUsernameRef.current = username;
      setAccounts(data.accounts);
      if (data.tombstones) setTombstones(data.tombstones);
      if (replacement !== undefined) closeCredentialDialog();
    } catch (caught) {
      if (replacement !== undefined) setNewPassword("");
      const message = caught instanceof Error ? caught.message : "账号操作失败。";
      if (replacement !== undefined) setCredentialError(message);
      else setError(message);
    } finally { setWorking(""); }
  }

  async function submitCredentialAction() {
    if (credentialSubmittingRef.current || !credentialAction || newPassword.length < 8 || newPassword.length > 128) return;
    credentialSubmittingRef.current = true;
    try {
      await act(
        credentialAction.username,
        credentialAction.action,
        credentialAction.role,
        newPassword,
      );
    } finally {
      credentialSubmittingRef.current = false;
    }
  }

  async function releaseUsername(tombstone: AccountTombstoneEntry) {
    if (!(await dialogs.confirm({ title: `允许用户名 ${tombstone.username} 重新申请？`, description: "释放后需重新申请，不会恢复原账号权限。", confirmLabel: "允许重新申请" }))) return;
    setWorking(`${tombstone.username}:release_username`); setError("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: tombstone.username, action: "release_username" }),
      });
      const data = await response.json() as { accounts?: AccountManagementEntry[]; tombstones?: AccountTombstoneEntry[]; error?: string };
      if (!response.ok || !data.accounts || !data.tombstones) throw new Error(data.error || "用户名释放失败。");
      setAccounts(data.accounts);
      setTombstones(data.tombstones);
      dialogs.notify(`已允许 @${tombstone.username} 重新申请。`, "success");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "用户名释放失败。"); } finally { setWorking(""); }
  }

  async function deleteAttachment(attachment: GovernanceAttachment) {
    if (!(await dialogs.confirm({ title: `彻底删除附件“${attachment.originalName}”？`, description: "附件原件和独立归档记录会一并删除；该操作无法恢复。", confirmLabel: "彻底删除", tone: "danger" }))) return;
    setWorking(`attachment:${attachment.id}`); setError("");
    try { const response = await fetch(`/api/admin/files?id=${encodeURIComponent(attachment.id)}`, { method: "DELETE" }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "附件删除失败。"); setAttachments((current) => current.filter((item) => item.id !== attachment.id)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "附件删除失败。"); } finally { setWorking(""); }
  }

  const visibleAttachments = useMemo(() => { const query = attachmentQuery.trim().toLowerCase(); return !query ? attachments : attachments.filter((attachment) => [attachment.originalName, attachment.ownerUsername, attachment.sourceModule, attachment.visibility, attachment.sensitivity].join(" ").toLowerCase().includes(query)); }, [attachmentQuery, attachments]);
  const tabs: Array<{ id: GovernanceTab; label: string }> = [{ id: "accounts", label: "账号与权限" }, { id: "attachments", label: "全局附件治理" }, { id: "internal", label: "内部信息治理" }, { id: "knowledge", label: "知识治理" }, ...(canReviewAssessments ? [{ id: "assessments" as const, label: "测评管理" }] : []), ...(canManageAdministration ? [{ id: "administration" as const, label: "行政人员设置" }] : [])];

  return <section className="account-console" data-motion-scope="account-governance">
    <ActionBar className="account-governance-nav" label="治理入口" leading={<Tabs className="account-section-tabs ui-tabs--underline" label="治理工作台模块" onValueChange={(value) => { if (value !== "accounts" || canManageAccounts) setActiveTab(value as GovernanceTab); }} value={activeTab}>{tabs.map((tab) => <Tab disabled={tab.id === "accounts" && !canManageAccounts} key={tab.id} value={tab.id}>{tab.label}</Tab>)}</Tabs>} />
    <div className="account-section-content" data-motion-region="tab">{activeTab === "attachments" ? <AttachmentGovernance attachments={visibleAttachments} allAttachments={attachments} attachmentQuery={attachmentQuery} setAttachmentQuery={setAttachmentQuery} working={working} remove={deleteAttachment} />
      : activeTab === "internal" ? <InternalInformationGovernance directory={organization} setDirectory={setOrganization} setError={setError} working={working} setWorking={setWorking} />
      : activeTab === "knowledge" ? <KnowledgeGovernanceWorkspace data={initialKnowledge} />
      : activeTab === "assessments" && canReviewAssessments ? <AssessmentGovernance />
      : activeTab === "administration" && canManageAdministration ? <AdministrationSettings />
      : <>
        <AccountManagement accounts={accounts} canAssignHrvp={canAssignHrvp} canManageAccounts={canManageAccounts} currentUsername={currentUsername} draftRoles={draftRoles} managerScopeDrafts={managerScopeDrafts} managerScopes={managerScopes} organization={organization} setDraftRoles={setDraftRoles} setManagerScopeDrafts={setManagerScopeDrafts} working={working} act={act} governManagerScope={governManagerScope} registerCredentialSuccessTarget={registerCredentialSuccessTarget} requestCredential={requestCredential} />
        {canReleaseUsernames && <TombstoneGovernance release={releaseUsername} tombstones={tombstones} working={working} />}
      </>}</div>
    <DialogPresence>{credentialAction && <FormDialog
      busy={Boolean(working)}
      className="account-credential-dialog"
      describedBy={[credentialDescriptionId, credentialError ? credentialErrorId : ""].filter(Boolean).join(" ")}
      description={<span id={credentialDescriptionId}>为 @{credentialAction.username} 设置新密码。</span>}
      formId={credentialFormId}
      initialFocusRef={credentialPasswordRef}
      onClose={closeCredentialDialog}
      onSubmit={(event) => { event.preventDefault(); void submitCredentialAction(); }}
      open
      size="sm"
      submitDisabled={newPassword.length < 8 || newPassword.length > 128}
      submitLabel="设置密码并继续"
      title="设置新的登录密码"
    >
      <Field helper="至少 8 个字符，最多 128 个字符。" label="新的登录密码" required><input autoComplete="new-password" maxLength={128} minLength={8} onChange={(event) => { setCredentialError(""); setNewPassword(event.target.value); }} readOnly={Boolean(working)} ref={credentialPasswordRef} type="password" value={newPassword} /></Field>
      {credentialError ? <p className="account-credential-error" id={credentialErrorId} role="alert">{credentialError}</p> : null}
    </FormDialog>}</DialogPresence>
  </section>;
}

function TombstoneGovernance({ release, tombstones, working }: { release: (tombstone: AccountTombstoneEntry) => Promise<void>; tombstones: AccountTombstoneEntry[]; working: string }) {
  const reserved = tombstones.filter((tombstone) => !tombstone.releasedAt);
  return <section className="account-tombstone-governance">
    <header><h2>已删除用户名</h2></header>
    <HoverTrackList itemSelector="article">{reserved.length ? reserved.map((tombstone) => <article key={tombstone.id}><div><b>@{tombstone.username}</b><small>删除时间 {formatDate(tombstone.deletedAt)}</small></div><button disabled={Boolean(working)} onClick={() => void release(tombstone)} type="button">允许该用户名重新申请</button></article>) : <p>当前没有保留中的已删除用户名。</p>}</HoverTrackList>
  </section>;
}

function AttachmentGovernance({ attachments, allAttachments, attachmentQuery, setAttachmentQuery, working, remove }: { attachments: GovernanceAttachment[]; allAttachments: GovernanceAttachment[]; attachmentQuery: string; setAttachmentQuery: (value: string) => void; working: string; remove: (item: GovernanceAttachment) => Promise<void>; }) {
  const [page, setPage] = useState(1);
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(attachments.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = attachments.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const columns: DataTableColumn<GovernanceAttachment>[] = [
    { key: "file", header: "附件", render: (attachment) => <><b className="attachment-name" title={attachment.originalName}>{attachment.originalName}</b><small>{formatSize(attachment.size)} · {attachment.contentType || "未知格式"}</small></> },
    { key: "source", header: "上传人 / 来源", render: (attachment) => <><b>@{attachment.ownerUsername || "未知"}</b><small>{attachment.sourceModule || "资料库"}{attachment.projectId ? " · 已关联项目" : ""}</small></> },
    { key: "scope", header: "权限与分级", render: (attachment) => <><StatusTag status={attachment.sensitivity === "normal" ? "neutral" : attachment.sensitivity === "sensitive" ? "warning" : "danger"}>{sensitivityLabels[attachment.sensitivity] || attachment.sensitivity}</StatusTag><small>{visibilityLabels[attachment.visibility] || attachment.visibility}</small></> },
    { key: "updated", header: "更新时间", render: (attachment) => <small>{formatDate(attachment.updatedAt || attachment.createdAt)}</small> },
    { key: "actions", header: "操作", align: "right", render: (attachment) => <ActionBar label={`${attachment.originalName} 操作`} surface="inline"><ButtonLink href={`/api/admin/files?id=${encodeURIComponent(attachment.id)}&preview=1`} icon={<Eye size={15} />} rel="noreferrer" size="small" target="_blank">预览</ButtonLink><ButtonLink href={`/api/admin/files?id=${encodeURIComponent(attachment.id)}`} icon={<Download size={15} />} size="small">下载</ButtonLink><Button disabled={Boolean(working)} icon={<Trash2 size={15} />} onClick={() => void remove(attachment)} size="small" variant="danger">彻底删除</Button></ActionBar> },
  ];
  return <section className="attachment-governance" data-motion-scope="attachments">
    <SectionHeader actions={<Field label="查找附件"><input aria-label="查找全局附件" onChange={(event) => { setAttachmentQuery(event.target.value); setPage(1); }} placeholder="文件名、上传人或来源" value={attachmentQuery} /></Field>} className="account-section-heading" title="统一管理独立归档附件" />
    <div className="attachment-summary ui-kpi-strip"><div><span>已归档附件</span><b><OdometerNumber value={allAttachments.length} /></b></div><div><span>敏感附件</span><b><OdometerNumber value={allAttachments.filter((item) => item.sensitivity !== "normal").length} /></b></div><div><span>当前筛选</span><b><OdometerNumber value={attachments.length} /></b></div></div>
    <div data-motion-region="page"><DataTable mobileLayout="card-stack" caption="全局附件治理" columns={columns} emptyMessage="没有符合条件的独立归档附件。" getRowKey={(attachment) => attachment.id} rows={rows} /></div>
    <Pagination label="附件分页" summary={attachments.length ? `第 ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, attachments.length)} 个，共 ${attachments.length} 个附件` : "暂无附件"} onPageChange={setPage} page={currentPage} pageCount={pageCount} total={attachments.length} />
  </section>;
}

function InternalInformationGovernance({ directory, setDirectory, setError, working, setWorking }: { directory: OrganizationDirectory; setDirectory: (value: OrganizationDirectory) => void; setError: (value: string) => void; working: string; setWorking: (value: string) => void; }) {
  const sections = [
    { kind: "center", label: "中心" },
    { kind: "department", label: "部门" },
    { kind: "position", label: "岗位" },
  ] as const;
  return <section className="internal-governance">
    <SectionHeader className="account-section-heading" title="统一维护中心与部门" />
    <div className="internal-governance-grid">{sections.map(({ kind, label }) => (
      <OrganizationSection key={kind} directory={directory} kind={kind} label={label} setDirectory={setDirectory} setError={setError} setWorking={setWorking} working={working} />
    ))}</div>
  </section>;
}

type OrganizationGroup = { id: string; label: string; items: OrganizationOption[] };
type OrganizationMutation = (method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => Promise<void>;

function OrganizationGroupRows({ directory, group, collapsed, onToggle, remove, send, working }: { directory: OrganizationDirectory; group: OrganizationGroup; collapsed: boolean; onToggle: () => void; remove: (item: OrganizationOption) => Promise<void>; send: OrganizationMutation; working: string; }) {
  return <section className="organization-group">
    <Button aria-expanded={!collapsed} className="organization-group-toggle" onClick={onToggle} size="small" variant="quiet"><span>{group.label}</span><small>{group.items.length} 项 · {collapsed ? "展开" : "收起"}</small></Button>
    {!collapsed && <div className="organization-group-rows">{group.items.map((item) => <OrganizationRow directory={directory} item={item} key={item.id} remove={remove} send={send} working={working} />)}</div>}
  </section>;
}

function OrganizationSection({ directory, kind, label, setDirectory, setError, working, setWorking }: { directory: OrganizationDirectory; kind: OrganizationOptionKind; label: string; setDirectory: (value: OrganizationDirectory) => void; setError: (value: string) => void; working: string; setWorking: (value: string) => void; }) {
  const items = kind === "center" ? directory.centers : kind === "department" ? directory.departments : directory.positions;
  const dialogs = useDialogs();
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [centerId, setCenterId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const scopedDepartments = directory.departments.filter((item) => item.centerId === centerId && item.status === "active");
  const itemGroups: OrganizationGroup[] = kind === "department"
    ? directory.centers.map((center) => ({ id: center.id, label: center.label, items: items.filter((item) => item.centerId === center.id) })).filter((group) => group.items.length > 0)
    : kind === "position"
      ? directory.departments.map((department) => ({ id: department.id, label: `${directory.centers.find((center) => center.id === department.centerId)?.label || "未归类中心"} / ${department.label}`, items: items.filter((item) => item.departmentId === department.id) })).filter((group) => group.items.length > 0)
      : [];
  const groupedItemIds = new Set(itemGroups.flatMap((group) => group.items.map((item) => item.id)));
  const ungroupedItems = kind === "center" ? items : items.filter((item) => !groupedItemIds.has(item.id));

  async function send(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) {
    setWorking(`organization:${kind}`); setError("");
    try {
      const response = await fetch("/api/admin/organization", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as OrganizationDirectory & { error?: string };
      if (!response.ok) throw new Error(data.error || "内部信息保存失败。");
      setDirectory({ centers: data.centers, departments: data.departments, positions: data.positions }); setNewLabel("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "内部信息保存失败。"); } finally { setWorking(""); }
  }

  async function remove(item: OrganizationOption) {
    if (!(await dialogs.confirm({ title: `删除${label}“${item.label}”？`, description: "删除后，该选项不会再出现在任何下拉菜单中。存在下级选项时，请先删除下级选项。", confirmLabel: "删除", tone: "danger" }))) return;
    await send("DELETE", { id: item.id });
  }

  function toggleGroup(groupId: string) {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  }

  const listContent = kind === "center"
    ? (items.length ? items.map((item) => <OrganizationRow directory={directory} item={item} key={item.id} remove={remove} send={send} working={working} />) : <p>暂未设置{label}。</p>)
    : <>
      {itemGroups.map((group) => <OrganizationGroupRows collapsed={collapsedGroups.has(group.id)} directory={directory} group={group} key={group.id} onToggle={() => toggleGroup(group.id)} remove={remove} send={send} working={working} />)}
      {ungroupedItems.length > 0 && <OrganizationGroupRows collapsed={collapsedGroups.has("ungrouped")} directory={directory} group={{ id: "ungrouped", label: "未归类", items: ungroupedItems }} onToggle={() => toggleGroup("ungrouped")} remove={remove} send={send} working={working} />}
      {!itemGroups.length && !ungroupedItems.length && <p>暂未设置{label}。</p>}
    </>;

  return <section className={`organization-section is-${kind}`}>
    <header><div className="organization-section-title"><h3>{label}</h3><StatusTag>{items.length}</StatusTag></div><Button aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)} size="small" variant="quiet">{collapsed ? "展开" : "收起"}</Button></header>
    {!collapsed && <>
      <form className="organization-create" onSubmit={(event) => { event.preventDefault(); void send("POST", { kind, label: newLabel, centerId, departmentId }); }}>
        {kind !== "center" && <label>中心<ChoiceSelect aria-label="中心" onValueChange={(next) => { setCenterId(next); setDepartmentId(""); }} placeholder="请选择中心" required value={centerId} options={[{ value: "", label: "请选择中心" }, ...directory.centers.filter((item) => item.status === "active").map((item) => ({ value: item.id, label: item.label }))]} /></label>}
        {kind === "position" && <label>部门<ChoiceSelect aria-label="部门" disabled={!centerId} onValueChange={setDepartmentId} placeholder="请选择部门" required value={departmentId} options={[{ value: "", label: "请选择部门" }, ...scopedDepartments.map((item) => ({ value: item.id, label: item.label }))]} /></label>}
        <label className="organization-new-name">新增{label}<input onChange={(event) => setNewLabel(event.target.value)} placeholder={`输入${label}名称`} required value={newLabel} /></label><MorphActionButton disabled={Boolean(working)} phase={working === `organization:${kind}` ? "loading" : "idle"} loadingLabel="新增中…" type="submit" variant="primary">新增</MorphActionButton>
      </form>
      <div className={`organization-list ${kind === "center" ? "" : "is-grouped"}`}>{listContent}</div>
    </>}
  </section>;
}

function OrganizationRow({ directory, item, remove, send, working }: { directory: OrganizationDirectory; item: OrganizationOption; remove: (item: OrganizationOption) => Promise<void>; send: (method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => Promise<void>; working: string; }) {
  const [label, setLabel] = useState(item.label); const [status, setStatus] = useState(item.status); const [centerId, setCenterId] = useState(item.centerId); const [departmentId, setDepartmentId] = useState(item.departmentId);
  const departments = directory.departments.filter((entry) => entry.centerId === centerId);
  return <form className="organization-row" onSubmit={(event) => { event.preventDefault(); void send("PATCH", { id: item.id, label, status, centerId, departmentId }); }}><div className="organization-row-fields"><label><span>名称</span><input aria-label={`${item.label} 名称`} onChange={(event) => setLabel(event.target.value)} value={label} /></label>{item.kind !== "center" && <label><span>所属中心</span><ChoiceSelect aria-label={`${item.label} 所属中心`} compact onValueChange={(next) => { setCenterId(next); setDepartmentId(""); }} value={centerId} options={directory.centers.map((entry) => ({ value: entry.id, label: entry.label }))} /></label>}{item.kind === "position" && <label><span>所属部门</span><ChoiceSelect aria-label={`${item.label} 所属部门`} compact onValueChange={setDepartmentId} value={departmentId} options={departments.map((entry) => ({ value: entry.id, label: entry.label }))} /></label>}<label><span>状态</span><ChoiceSelect aria-label={`${item.label} 状态`} compact onValueChange={(next) => setStatus(next === "disabled" ? "disabled" : "active")} value={status} options={[{ value: "active", label: "启用" }, { value: "disabled", label: "停用" }]} /></label></div><div className="organization-row-actions"><Button disabled={Boolean(working)} size="small" type="submit">保存</Button><Button disabled={Boolean(working)} onClick={() => void remove(item)} size="small" variant="danger">删除</Button></div></form>;
}

function AccountManagement({
  accounts, canAssignHrvp, canManageAccounts, currentUsername,
  draftRoles, managerScopeDrafts, managerScopes,
  organization, setDraftRoles, setManagerScopeDrafts, working,
  act, governManagerScope, registerCredentialSuccessTarget, requestCredential,
}: {
  accounts: AccountManagementEntry[];
  canAssignHrvp: boolean;
  canManageAccounts: boolean;
  currentUsername: string;
  draftRoles: Record<string, UserRole | "">;
  managerScopeDrafts: Record<string, { centerId: string; departmentId: string }>;
  managerScopes: EmployeeManagerScope[];
  organization: OrganizationDirectory;
  setDraftRoles: (value: React.SetStateAction<Record<string, UserRole | "">>) => void;
  setManagerScopeDrafts: (value: React.SetStateAction<Record<string, { centerId: string; departmentId: string }>>) => void;
  working: string;
  act: (username: string, action: "approve" | "set_role" | "disable" | "restore" | "delete" | "rotate_credential", role?: UserRole) => Promise<void>;
  governManagerScope: (account: AccountManagementEntry, action: "grant" | "revoke", scopeId?: string) => Promise<void>;
  registerCredentialSuccessTarget: (username: string, target: HTMLButtonElement | null) => void;
  requestCredential: (action: CredentialAction) => void;
}) {
  const [page, setPage] = useState(1);
  const [expandedScopeIds, setExpandedScopeIds] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const assignedRoles = [...new Set(accounts.filter(item => item.status !== "pending").map(item => activeUserRole(item.role)))];
  function clearAccountFilters() {
    setQuery("");
    setStatusFilter("all");
    setRoleFilter("all");
    setPage(1);
  }
  const pageSize = 10;
  const filteredAccounts = accounts.filter((account) => (statusFilter === "all" || account.status === statusFilter)
    && (roleFilter === "all" || (account.status !== "pending" && activeUserRole(account.role) === roleFilter))
    && `${account.displayName} ${account.username}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pageCount = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pagedAccounts = filteredAccounts.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return <>
    <SectionHeader className="account-section-heading" title="账号与权限" />
    <div className="account-summary ui-kpi-strip">
      <div><span>全部账号</span><b><OdometerNumber value={accounts.length} /></b></div>
      <div><span>待审核</span><b><OdometerNumber value={accounts.filter((account) => account.status === "pending").length} /></b></div>
      <div><span>已启用</span><b><OdometerNumber value={accounts.filter((account) => account.status === "active").length} /></b></div>
      <div><span>已停用</span><b><OdometerNumber value={accounts.filter((account) => account.status === "disabled").length} /></b></div>
    </div>
    <div className="account-filters"><Field label="搜索账号"><input type="search" placeholder="姓名或用户名" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></Field><Field label="账号状态"><ChoiceSelect value={statusFilter} placeholder="全部状态" onValueChange={value => { setStatusFilter(value); setPage(1); }} options={[
      {value:"all",label:"全部状态"},{value:"pending",label:"待审核"},{value:"active",label:"已启用"},{value:"disabled",label:"已停用"}
    ]} /></Field>
      <Field label="账号角色">
        <ChoiceSelect aria-label="按账号角色筛选" value={roleFilter} onValueChange={value => { setRoleFilter(value); setPage(1); }}
          options={[{ value: "all", label: "全部角色" }, ...assignedRoles.map(role => ({ value: role, label: ROLE_DISPLAY_LABELS[role] }))]} />
      </Field>
    </div>
    {(query || statusFilter !== "all" || roleFilter !== "all") && <div className="account-filter-result">
      <span role="status">共 {filteredAccounts.length} 个账号</span>
      <Button size="small" variant="quiet" onClick={clearAccountFilters}>清除筛选</Button>
    </div>}
    <div className="account-list" data-motion-region="page">{pagedAccounts.map((account) => {
      const own = account.username.toLowerCase() === currentUsername.toLowerCase();
      const effectiveRole = activeUserRole(account.role);
      const roleHasRecruitment = ["owner", "site_admin", "hrvp", "hr_specialist", "recruitment_specialist"].includes(effectiveRole);
      const sensitiveRole = ["hrvp", "hr_specialist", "recruitment_specialist", "department_manager"].includes(effectiveRole);
      const protectedGlobalRole = ["owner", "site_admin"].includes(effectiveRole) || (sensitiveRole && !canAssignHrvp);
      const centerManager = canonicalUserRole(account.role) === "owner";
      const canDeleteSiteAdmin = canAssignHrvp && effectiveRole === "site_admin";
      const accountScopes = managerScopes.filter((scope) => scope.userId === account.userId && scope.status === "active");
      const scopeExpanded = Boolean(expandedScopeIds[account.userId]);
      const managerDraft = managerScopeDrafts[account.username] || { centerId: "", departmentId: "" };
      const scopedDepartments = organization.departments.filter((department) => department.status === "active" && department.centerId === managerDraft.centerId);
      const draftedRole = draftRoles[account.username] || (account.status === "pending" ? "" : activeUserRole(account.role));
      const displayName = account.displayName || account.username;
      return <article key={account.userId} aria-label={displayName} className={`account-row is-${account.status}${own ? " is-current" : ""}`}>
        <div className="account-identity"><PersonAvatar name={displayName} size="sm" /><div><h2>{displayName}</h2><p>@{account.username}</p></div></div>
        <dl>
          <div><dt>权限</dt><dd><StatusTag>{account.status === "pending" ? "待分配" : ROLE_DISPLAY_LABELS[effectiveRole]}</StatusTag></dd></div>
          <div><dt>状态</dt><dd><StatusTag status={account.status === "active" ? "success" : account.status === "pending" ? "warning" : "neutral"}>{accountStatusLabels[account.status] || "状态待核对"}</StatusTag>{account.resetRequired && <small>需重置密码</small>}</dd></div>
          <div><dt>招聘权限</dt><dd>{account.status !== "active" || account.resetRequired ? "账号尚未启用" : roleHasRecruitment ? "角色已开放" : effectiveRole === "department_manager" ? (accountScopes.length ? "所辖部门只读" : "尚未分配部门") : "无专业工作台权限"}</dd></div>
          <div><dt>申请时间</dt><dd>{account.createdAt ? <time dateTime={account.createdAt}>{new Date(account.createdAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}</time> : "未记录"}</dd></div>
        </dl>
        <div className="account-actions">
          {canManageAccounts && !own && !protectedGlobalRole && <div className="account-role-editor"><ChoiceSelect aria-label="账号权限" id={`role-${account.userId}`} disabled={Boolean(working)} onValueChange={(next) => setDraftRoles((current) => ({ ...current, [account.username]: next as UserRole | "" }))} placeholder="请选择账号权限" value={draftedRole} options={[
            { value: "", label: "请选择账号权限" },
            ...(canAssignHrvp ? [
              { value: "site_admin", label: "站点管理员", detail: "本企业内与所有者同权" },
              { value: "hrvp", label: "人力资源负责人", detail: "HRVP · 全局人力资源治理" },
              { value: "hr_specialist", label: "人力资源部-共享服务组", detail: "全部工作台权限" },
              { value: "recruitment_specialist", label: "人力资源专员-招聘专员", detail: "仅招聘工作台" },
              { value: "department_manager", label: "部门经理" },
            ] : []),
            { value: "member", label: "协作成员" },
            { value: "visitor", label: "只读访客" },
          ]} /><Button disabled={Boolean(working) || !draftedRole} key={account.status === "pending" ? "approve" : "set-role"} onClick={() => { if (!draftedRole) return; if (account.status === "pending" && account.resetRequired) requestCredential({ username: account.username, action: "approve", role: draftedRole }); else void act(account.username, account.status === "pending" ? "approve" : "set_role", draftedRole); }} ref={(target) => registerCredentialSuccessTarget(account.username, target)} variant={account.status === "pending" || draftedRole !== effectiveRole ? "primary" : "secondary"}>{account.status === "pending" ? "批准并启用" : "保存权限"}</Button></div>}
          {canManageAccounts && account.status === "active" && !own && !protectedGlobalRole && <Button disabled={Boolean(working)} onClick={() => void act(account.username, "disable")}>停用</Button>}
          {canManageAccounts && account.status === "disabled" && !own && !protectedGlobalRole && <Button disabled={Boolean(working)} onClick={() => void act(account.username, "restore")}>恢复停用账号</Button>}
        </div>
        {canManageAccounts && !own && (!protectedGlobalRole || canDeleteSiteAdmin) && <Menu className="account-more" label="更多操作" portal>
          {!protectedGlobalRole && <MenuItem disabled={Boolean(working)} onSelect={() => requestCredential({ username: account.username, action: "rotate_credential" })}>轮换登录密码</MenuItem>}
          <MenuItem disabled={Boolean(working)} onSelect={() => void act(account.username, "delete")} tone="danger">永久删除</MenuItem>
        </Menu>}

        {account.status === "active" && (account.role === "department_manager" || (centerManager && canAssignHrvp)) && <Disclosure
          className="account-manager-drawer"
          expanded={scopeExpanded}
          onExpandedChange={(expanded) => setExpandedScopeIds((current) => ({ ...current, [account.userId]: expanded }))}
          label={<span className="account-manager-drawer-label"><strong>{centerManager ? "中心经理范围" : "部门经理范围"}</strong><span className="account-manager-drawer-count">{accountScopes.length ? `已分配 ${accountScopes.length} 个${centerManager ? "中心" : "部门"}` : "尚未分配"}</span><span className="account-manager-drawer-action">{scopeExpanded ? "收起" : "展开"}</span></span>}
        ><div className="account-manager-governance account-recruitment-governance">
          {accountScopes.length > 0 && <div className="account-recruitment-current">{accountScopes.map((scope) => <span key={scope.id}>{scope.departmentId ? `${scope.centerName} / ${scope.departmentName}` : scope.centerName}{canAssignHrvp && <IconButton label={`撤销 ${scope.centerName}${scope.departmentId ? ` ${scope.departmentName}` : ""}`} tooltip="撤销该范围" disabled={Boolean(working)} onClick={() => void governManagerScope(account, "revoke", scope.id)} tone="danger"><X size={14} /></IconButton>}</span>)}</div>}
          {canAssignHrvp && <div className="account-recruitment-editor" data-scope={centerManager ? "center" : "department"}>
            <ChoiceSelect aria-label={`${account.username} 所属中心`} disabled={Boolean(working)} onValueChange={(next) => setManagerScopeDrafts((current) => ({ ...current, [account.username]: { centerId: next, departmentId: "" } }))} placeholder="选择中心" value={managerDraft.centerId} options={[{ value: "", label: "选择中心" }, ...organization.centers.filter((item) => item.status === "active").map((item) => ({ value: item.id, label: item.label }))]} />
            {!centerManager && <ChoiceSelect aria-label={`${account.username} 所属部门`} disabled={Boolean(working) || !managerDraft.centerId} onValueChange={(next) => setManagerScopeDrafts((current) => ({ ...current, [account.username]: { ...managerDraft, departmentId: next } }))} placeholder="选择部门" value={managerDraft.departmentId} options={[{ value: "", label: "选择部门" }, ...scopedDepartments.map((item) => ({ value: item.id, label: item.label }))]} />}
            <Button variant="primary" disabled={Boolean(working) || !managerDraft.centerId || (!centerManager && !managerDraft.departmentId)} onClick={() => void governManagerScope(account, "grant")}>分配范围</Button>
          </div>}
        </div></Disclosure>}

      </article>;
    })}</div>
    {filteredAccounts.length === 0 && <p role="status">没有符合筛选条件的账号。</p>}
    <Pagination label="账号分页" summary={filteredAccounts.length > 0 ? `第 ${(currentPage-1)*pageSize+1}–${Math.min(currentPage*pageSize,filteredAccounts.length)} 个，共 ${filteredAccounts.length} 个账号` : "暂无账号"} onPageChange={setPage} page={currentPage} pageCount={pageCount} total={filteredAccounts.length} />
  </>;
}
