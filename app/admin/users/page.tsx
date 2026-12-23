import Link from "next/link";

import { resolveAccessManifest } from "../../auth/accessManifest";
import { hasCapability } from "../../auth/capabilities";
import { hasOwnerPermissions } from "../../auth/roles";
import { requireTenantScope } from "../../auth/accountGroupContext";
import {
  listAccountTombstones,
  listManagedAccounts,
  requireSingleUser,
} from "../../auth/singleUserAuth";
import { PermissionState } from "../../components/access/AccessState";
import { listGlobalAttachmentsForGovernance } from "../../../db/forgeOperations";
import { listOrganizationDirectory } from "../../../db/organizationDirectory";
import { listEmployeeGovernance } from "../../../db/employeeGovernance";
import { getKnowledgeMetrics, listKnowledgeCandidates, listProjectFeedback } from "../../../db/knowledgeFlywheel";
import { listKnowledgeItemsForRole } from "../../../db/knowledgeLibrary";
import { administrationOwner } from "../../../db/administration";
import { AccountGovernance } from "./AccountGovernance";
import { ButtonLink } from "../../components/ui/Button";
import { BreadcrumbSeparator, PageShell } from "../../components/ui/PageShell";
import "../../knowledge/knowledge.css";
import "./users.css";

export const dynamic = "force-dynamic";

export default async function UserGovernancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSingleUser("/admin/users");
  const access = (await resolveAccessManifest(session)).capabilities["accounts.governance"];
  if (!hasOwnerPermissions(session.role)) {
    return <PermissionState reason={access.reason} title="账号管理" />;
  }
  const params = await searchParams;
  const scope = requireTenantScope(session);
  const canReviewAssessments = hasCapability(scope.effectiveRole, "assessment.governance");
  const canManageAdministration = administrationOwner(scope);
  const [accounts, tombstones, attachments, organization, employeeGovernance, knowledgeItems, knowledgeCandidates, knowledgeMetrics, projectFeedback] = await Promise.all([
    access.canView ? listManagedAccounts(session) : Promise.resolve([]),
    access.canView ? listAccountTombstones(session) : Promise.resolve([]),
    listGlobalAttachmentsForGovernance(session),
    listOrganizationDirectory(scope, { includeDisabled: true }),
    access.canView ? listEmployeeGovernance(session) : Promise.resolve({ managerScopes: [] }),
    listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup, includePaused: true, username: session.username, scope: "shared" }),
    listKnowledgeCandidates({ accountGroup: session.accountGroup, role: session.role, username: session.username }),
    getKnowledgeMetrics(session),
    listProjectFeedback(30, session),
  ]);
  return (
    <PageShell
      density="compact"
      actions={<ButtonLink href="/admin/employees" variant="secondary">员工档案</ButtonLink>}
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">系统治理</span></>}
      className="account-shell"
      title="系统治理"
    >
      <AccountGovernance
        key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId, session.role])}
        canAssignHrvp={access.canEdit}
        canManageAccounts={access.canView}
        canReviewAssessments={canReviewAssessments}
        canManageAdministration={canManageAdministration}
        canReleaseUsernames={access.canEdit}
        currentUsername={session.username}
        initialAttachments={attachments}
        initialAccounts={accounts}
        initialTombstones={tombstones}
        initialKnowledge={{ items: knowledgeItems, candidates: knowledgeCandidates, metrics: knowledgeMetrics, feedback: projectFeedback, role: session.role }}
        initialHrbpScopes={[]}
        initialOrganization={organization}
        initialManagerScopes={employeeGovernance.managerScopes}
        initialTab={params.tab === "assessments" && canReviewAssessments ? "assessments" : params.tab === "administration" && canManageAdministration ? "administration" : params.tab === "attachments" ? "attachments" : params.tab === "internal" ? "internal" : params.tab === "knowledge" ? "knowledge" : access.canView ? "accounts" : "attachments"}
      />
    </PageShell>
  );
}
