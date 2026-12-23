import { ArrowUpRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { ReadableText } from "../components/ui/ReadableText";
import { ButtonLink, type ButtonVariant } from "../components/ui/Button";
import { InlineNotice } from "../components/ui/InlineNotice";
import type { RecruitmentWorkspace } from "../recruitment/recruitmentTypes";

const routes = {
  project: "/projects?id=",
  "work-item": "/inbox?focus=",
  candidate: "/recruitment?view=talents&candidateId=",
  job: "/recruitment?view=jobs&jobId=",
};
type MessageCardTarget = { kind: keyof typeof routes; id: string };
export type MessagePreviewTarget = { kind: Exclude<keyof typeof routes, "candidate">; id: string };

export function cardHref(target: MessageCardTarget) {
  return routes[target.kind] + encodeURIComponent(target.id);
}

export function MessageCardLink({ children, target, onPreview, variant = "quiet" }: {
  children: ReactNode;
  target: MessagePreviewTarget;
  onPreview: (target: MessagePreviewTarget) => void;
  variant?: ButtonVariant;
}) {
  return <ButtonLink href={cardHref(target)} aria-haspopup="dialog" size="small" variant={variant}
    icon={<ArrowUpRight size={16} strokeWidth={1.8} />} onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      onPreview(target);
    }}>{children}</ButtonLink>;
}

type WorkItem = { id: string; title: string; detail: string; status: string; assignedTo: string; dueAt: string };
type InboxPage = { workItems: WorkItem[]; workItemsPage: { nextCursor: string }; access: { canView: boolean }; error?: string };
const workStatuses: Record<string, string> = { pending: "待确认", completed: "已完成", snoozed: "已延后", rejected: "已拒绝" };

async function readWorkItem(id: string, signal: AbortSignal) {
  let cursor = "";
  do {
    const query = new URLSearchParams({ tab: "inbox", limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const { response, data } = await fetchForgeJson<InboxPage>(`/api/operations?${query}`, { signal });
    if (!response.ok) throw new Error(data.error || `读取待办失败（HTTP ${response.status}）。`);
    if (!data.access.canView) throw new Error("当前账号无权查看待办。");
    const item = data.workItems.find(row => row.id === id);
    if (item) return item;
    cursor = data.workItemsPage.nextCursor;
  } while (cursor);
  throw new Error("待办已移除或不在当前可见范围内。");
}

export function WorkItemPreview({ id }: { id: string }) {
  const [item, setItem] = useState<WorkItem | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void readWorkItem(id, controller.signal).then(
      value => { if (!controller.signal.aborted) setItem(value); },
      (cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "读取待办失败。"); },
    );
    return () => controller.abort();
  }, [id]);
  if (error) return <InlineNotice tone="error">{error}</InlineNotice>;
  if (!item) return <p role="status">正在读取待办…</p>;
  return <div className="message-preview-details">
    <section><h3>{item.title}</h3>{item.detail && <ReadableText text={item.detail} />}</section>
    <dl>
      <div><dt>状态</dt><dd>{workStatuses[item.status] ?? item.status}</dd></div>
      <div><dt>负责人</dt><dd>{item.assignedTo || "待分配"}</dd></div>
      {item.dueAt && <div><dt>截止日期</dt><dd>{item.dueAt}</dd></div>}
    </dl>
  </div>;
}

export function JobPreview({ id, workspace }: {
  id: string; workspace: RecruitmentWorkspace;
}) {
  const job = workspace.jobs.find(item => item.id === id);
  if (job) {
    return <div className="message-preview-details">
      <h3>{job.title}</h3>
      <dl>
        <div><dt>事业部</dt><dd>{job.businessUnit || "待确认"}</dd></div>
        <div><dt>部门</dt><dd>{job.department || "待确认"}</dd></div>
        <div><dt>状态</dt><dd>{job.status}</dd></div>
        <div><dt>需求人数</dt><dd>{job.headcount ?? "待确认"}</dd></div>
      </dl>
      <section><h3>岗位摘要</h3>{job.summary ? <ReadableText text={job.summary} /> : <p>尚未填写岗位摘要。</p>}</section>
    </div>;
  }
  return <InlineNotice tone="error">招聘记录已移除或不在当前可见范围内。</InlineNotice>;
}
