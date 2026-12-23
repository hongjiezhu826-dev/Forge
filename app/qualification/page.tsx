import type { Metadata } from "next";

import { resolveAccessManifest } from "../auth/accessManifest";
import { canUseQualificationReviews } from "../auth/qualificationFormalReview";
import { requireSingleUser } from "../auth/singleUserAuth";
import { requireTenantScope } from "../auth/accountGroupContext";
import { ExpectedHttpError } from "../../lib/server/httpErrors";
import { hasQualificationOwnerAuthority } from "./accessPolicy";
import {
  PermissionState,
} from "../components/access/AccessState";
import { ModuleConstructionCover } from "../components/access/ModuleConstructionCover";
import "../professional-workspace.css";
import "./qualification.css";
import "./qualification-center.css";

export const dynamic = "force-dynamic";

const title = "任职资格｜FORGE HR OS";
const description = "查看岗位标准、员工资格档案和已授权的正式评审。";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, images: [] },
  twitter: { title, description, images: [] },
};

export default async function QualificationPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry !== undefined) query.append(key, entry);
    }
  }
  const search = query.toString();
  const session = await requireSingleUser("/qualification" + (search ? "?" + search : ""));
  const manifest = await resolveAccessManifest(session);
  const { qualification: access, recruitment, talentMap } = manifest.capabilities;
  if (access.state === "request-access") {
    return <PermissionState reason={access.reason} title="任职资格" />;
  }
  if (access.state === "temporarily-closed") {
    return <ModuleConstructionCover title="任职资格" />;
  }
  if (session.role === "department_manager") {
    const { ScopedQualificationWorkspace } = await import("./ScopedQualificationWorkspace");
    return <ScopedQualificationWorkspace displayName={session.displayName || session.username} role={session.role} readOnly initialSearch={search}/>;
  }
  if (!hasQualificationOwnerAuthority(session.role)) {
    const [{ getMyQualification }, { PersonalQualification }] = await Promise.all([
      import("../../db/qualification"),
      import("./PersonalQualification"),
    ]);
    const data = await getMyQualification(session).catch(error => {
      if (error instanceof ExpectedHttpError && error.kind === "resource_not_found") return null;
      throw error;
    });
    return <PersonalQualification data={data} />;
  }
  const [{ listOrganizationDirectory }, { QualificationWorkspace }] = await Promise.all([
    import("../../db/organizationDirectory"),
    import("./QualificationWorkspace"),
  ]);
  const [organizationDirectory, canUseFormalReview] = await Promise.all([
    listOrganizationDirectory(requireTenantScope(session)),
    canUseQualificationReviews(session),
  ]);
  return (
    <QualificationWorkspace
      displayName={session.displayName || session.username}
      role={session.role}
      canUseFormalReview={canUseFormalReview}
      canSetKeyRole={Boolean(talentMap?.state === "available" && (talentMap.canCreate || talentMap.canEdit))}
      canCreateRecruitmentPosition={Boolean(recruitment?.state === "available" && (recruitment.canCreate || recruitment.canEdit)
        && manifest.scopeSummary?.split(", ").includes("recruitment:all-members"))}
      initialSearch={search}
      organizationDirectory={organizationDirectory}
    />
  );
}
