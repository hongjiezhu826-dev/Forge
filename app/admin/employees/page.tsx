import type { Metadata } from "next";
import Link from "next/link";

import { resolveAccessManifest } from "../../auth/accessManifest";
import { listManagedAccounts, requireSingleUser } from "../../auth/singleUserAuth";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { PermissionState, ReadOnlyState } from "../../components/access/AccessState";
import { listEmployeeArchiveDirectory } from "../../../db/employeeGovernance";
import { listOrganizationDirectory } from "../../../db/organizationDirectory";
import { EmployeeGovernanceWorkspace } from "./EmployeeGovernanceWorkspace";
import { ButtonLink } from "../../components/ui/Button";
import { BreadcrumbSeparator, PageShell } from "../../components/ui/PageShell";
import "./employees.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "员工档案｜FORGE HR" };

export default async function EmployeeGovernancePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["employeeId", "q", "page"]) {
    const value = params?.[key];
    if (typeof value === "string" && value) query.set(key, value);
  }
  const search = query.toString();
  const session = await requireSingleUser("/admin/employees" + (search ? "?" + search : ""));
  const { capabilities } = await resolveAccessManifest(session);
  const access = capabilities["employees.governance"];
  if (!access.canView) {
    return <PermissionState reason={access.reason} title="员工档案" />;
  }
  const initialData = await listEmployeeArchiveDirectory(session);
  const [organization, accounts] = await Promise.all([
    listOrganizationDirectory(requireTenantScope(session), { includeDisabled: true }),
    initialData.access.canManageScopes ? listManagedAccounts(session) : Promise.resolve([]),
  ]);

  const workspace = (
    <PageShell
      density="compact"
      actions={capabilities["accounts.governance"].canView ? <ButtonLink href="/admin/users" variant="secondary">账号管理</ButtonLink> : undefined}
      breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">员工档案</span></>}
      className="employee-shell"
      title="员工档案"
    >
      <EmployeeGovernanceWorkspace
        key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId, session.role])}
        accounts={accounts}
        currentUser={{ userId: session.userId, username: session.username }}
        initialData={initialData}
        initialSearch={search}
        organization={organization}
      />
    </PageShell>
  );
  return access.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{workspace}</ReadOnlyState>
    : workspace;
}
