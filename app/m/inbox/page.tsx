import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { hasOwnerPermissions } from "../../auth/roles";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { MobileInboxClient, type MobileInboxSection } from "./MobileInboxClient";
import { inboxView } from "../../operations/inboxFilters";
import "./mobile-inbox.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "待办｜FORGE 移动工作台",
  description: "待办快处、审批确认与站内私信。",
};

const VALID_SECTIONS = new Set<MobileInboxSection>(["tasks", "approvals", "messages"]);

export default async function MobileInboxPage({
  searchParams,
}: {
  searchParams?: Promise<{ section?: string; with?: string; focus?: string; owner?: string; status?: string; period?: string }>;
} = {}) {
  const session = await requireSingleUser("/m/inbox");
  const manifest = await resolveAccessManifest(session);
  if (!manifest.capabilities.operations.canView && manifest.capabilities.recruitment.canView) {
    redirect("/m/recruitment");
  }
  const query = await searchParams;
  const isVisitor = session.role === "visitor";
  const canEditOperations = Boolean(manifest.capabilities.operations.canEdit && !isVisitor);
  const canViewProbation = Boolean(manifest.capabilities.probation.canView && !isVisitor);
  const rawSection = query?.section ?? "";
  const initialSection: MobileInboxSection = isVisitor
    ? "messages"
    : VALID_SECTIONS.has(rawSection as MobileInboxSection)
      ? (rawSection as MobileInboxSection)
      : "tasks";

  const view = inboxView(query?.owner ?? null, query?.status ?? null, query?.period ?? null, "open");
  return (
    <MobileInboxClient
      key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId, initialSection, view, query?.focus, query?.with])}
      canEditOperations={canEditOperations}
      isOwner={hasOwnerPermissions(session.role)}
      canViewProbation={canViewProbation}
      currentUsername={session.username}
      initialPartner={initialSection === "messages" ? query?.with ?? "" : ""}
      initialSection={initialSection}
      initialTaskFilter={view}
      isVisitor={isVisitor}
    />
  );
}
