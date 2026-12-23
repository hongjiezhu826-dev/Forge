import Link from "next/link";
import { Library, MessagesSquare, UserRound } from "lucide-react";

import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState, ReadOnlyState } from "../components/access/AccessState";
import { ActionBar } from "../components/ui/ActionBar";
import { ButtonLink } from "../components/ui/Button";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { listKnowledgeCandidates } from "../../db/knowledgeFlywheel";
import { listKnowledgeItemsForRole } from "../../db/knowledgeLibrary";
import { PersonalKnowledgeWorkspace } from "./PersonalKnowledgeWorkspace";
import { knowledgeReturnPath } from "../knowledge/knowledgeNavigation";
import "../knowledge/knowledge.css";

export const dynamic = "force-dynamic";

export default async function MyKnowledgePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const session = await requireSingleUser("/my-knowledge");
  const access = (await resolveAccessManifest(session)).capabilities.knowledge;
  if (!access.canView) {
    return <PermissionState reason={access.reason} title="我的知识" />;
  }
  const emptyItems: Awaited<ReturnType<typeof listKnowledgeItemsForRole>> = [];
  const emptyCandidates: Awaited<ReturnType<typeof listKnowledgeCandidates>> = [];
  const [items, candidates] =
    session.role === "visitor"
      ? [emptyItems, emptyCandidates]
      : await Promise.all([
          listKnowledgeItemsForRole(session.role, { accountGroup: session.accountGroup,
            includePaused: true,
            username: session.username,
            scope: "personal",
          }),
          listKnowledgeCandidates({ accountGroup: session.accountGroup,
            role: session.role,
            username: session.username,
          }),
        ]);
  const promotionStates: Record<
    string,
    "pending" | "approved" | "rejected"
  > = {};
  for (const candidate of candidates) {
    if (!candidate.sourceAnchor.startsWith("personal-knowledge:")) continue;
    const sourceId = candidate.sourceAnchor.slice("personal-knowledge:".length);
    if (!promotionStates[sourceId]) {
      promotionStates[sourceId] = candidate.status;
    }
  }

  const workspace = (
    <PageShell
      actions={<ButtonLink href={knowledgeReturnPath(params.returnTo)} icon={<Library size={17} strokeWidth={1.8} />} variant="secondary">返回资料目录</ButtonLink>}
      breadcrumbs={<>
        <Link href="/today">工作台</Link>
        <BreadcrumbSeparator />
        <Link href="/knowledge-hub">知识中心</Link>
        <BreadcrumbSeparator />
        <span aria-current="page">我的资料</span>
      </>}
      density="compact"
      className="knowledge-route knowledge-personal-page"
      title="我的资料"
    >
      <ActionBar label="个人知识快捷操作" >
        <ButtonLink href="/messages" icon={<MessagesSquare size={17} strokeWidth={1.8} />} variant="secondary">站内协作</ButtonLink>
        <ButtonLink href="/profile" icon={<UserRound size={17} strokeWidth={1.8} />} variant="secondary">账号与安全</ButtonLink>
      </ActionBar>
      <div className="knowledge-personal-workspace">
        <PersonalKnowledgeWorkspace
          items={items}
          promotionStates={promotionStates}
          role={session.role}
          focus={typeof params.focus === "string" ? params.focus : ""}
        />
      </div>
    </PageShell>
  );
  return access.state === "read-only"
    ? <ReadOnlyState reason={access.reason}>{workspace}</ReadOnlyState>
    : workspace;
}
