import Link from "next/link";
import { Library } from "lucide-react";

import { resolveAccessManifest } from "../../auth/accessManifest";
import { requireSingleUser } from "../../auth/singleUserAuth";
import {
  PermissionState,
  ReadOnlyState,
  TemporarilyClosedState,
} from "../../components/access/AccessState";
import { ButtonLink } from "../../components/ui/Button";
import { BreadcrumbSeparator, PageShell } from "../../components/ui/PageShell";
import { getKnowledgeMetrics, listKnowledgeCandidates, listProjectFeedback } from "../../../db/knowledgeFlywheel";
import { listKnowledgeItemsForRole } from "../../../db/knowledgeLibrary";
import { KnowledgeGovernanceWorkspace } from "./KnowledgeGovernanceWorkspace";
import "../knowledge.css";

export const dynamic = "force-dynamic";

export default async function KnowledgeGovernancePage() {
  const session = await requireSingleUser("/knowledge/governance");
  const access = (await resolveAccessManifest(session)).capabilities["knowledge.governance"];
  if (access.state === "request-access") {
    return <PermissionState reason={access.reason} title="知识治理工作台" />;
  }
  if (access.state === "temporarily-closed") {
    return <TemporarilyClosedState detail={access.reason} title="知识治理工作台" />;
  }
  const [items, candidates, metrics, feedback] = await Promise.all([
    listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup, includePaused: true, username: session.username, scope: "shared" }),
    listKnowledgeCandidates({ accountGroup: session.accountGroup, role: session.role, username: session.username }),
    getKnowledgeMetrics(session),
    listProjectFeedback(30, session),
  ]);
  const workspace = (
    <KnowledgeGovernanceWorkspace
      data={{ items, candidates, metrics, feedback, role: session.role }}
    />
  );
  const content = access.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{workspace}</ReadOnlyState>
    : workspace;
  return (
    <PageShell
      actions={<ButtonLink href="/knowledge-hub" icon={<Library size={17} strokeWidth={1.8} />} variant="secondary">统一资料库</ButtonLink>}
      breadcrumbs={<>
        <Link href="/today">工作台</Link>
        <BreadcrumbSeparator />
        <Link href="/knowledge-hub">知识中心</Link>
        <BreadcrumbSeparator />
        <span aria-current="page">审核治理</span>
      </>}
      density="compact"
      className="knowledge-route knowledge-governance-page"
      title="知识治理"
    >
      {content}
    </PageShell>
  );
}
