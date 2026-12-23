"use client";

import { useState } from "react";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";
import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { duplicateIds, matchesQueue, resumeName, statusCopy, type MailInboxItem } from "../../specialists/resumeInboxView";
import { useResumeInboxDetail } from "../../specialists/useResumeInboxDetail";
import type { RecruitmentPosition } from "../../recruitment/recruitmentTypes";
import { Badge, dateLabel, Fields, RecruitmentCard, RecruitmentNarrative, StateCard } from "./RecruitmentCards";
import { ReadableText } from "../../components/ui/ReadableText";
import { useRecruitmentData, type RecruitmentMutation } from "./recruitmentData";
import { recruitmentWorkspaceHref, type RecruitmentRoute } from "./recruitmentRoute";

type MailWorkspace = {
  inbox: MailInboxItem[]; canManage: boolean; readScope: "enterprise" | "own";
  connection: { connected: boolean; syncing?: boolean } | null;
};

type Props = { mailId?: string; open: (route: RecruitmentRoute) => void; positions: RecruitmentPosition[]; revision: number; refresh: () => void; mutation: RecruitmentMutation };

export function MobileRecruitmentMail(props: Props) {
  const { mailId, open, positions, revision, refresh, mutation } = props;
  const { data, error } = useRecruitmentData<MailWorkspace>("/api/recruitment-mail?view=workspace", revision);
  const selected = data?.inbox.find(item => item.id === mailId);
  const detail = useResumeInboxDetail(selected, false, Boolean(mailId));
  if (error) return <StateCard>{error}<MobileButton onClick={refresh}>重新加载</MobileButton></StateCard>;
  if (!data) return <StateCard>正在读取简历收件箱…</StateCard>;
  if (mailId) {
    if (!selected) return <StateCard>这封邮件已移出当前清单。</StateCard>;
    if (detail.error) return <StateCard>{detail.error}<MobileButton onClick={detail.refreshIndex ? refresh : detail.retry}>重新加载</MobileButton></StateCard>;
    const item = selected.detailDeferred ? detail.item : selected;
    if (!item) return <StateCard>正在读取简历详情…</StateCard>;
    const canManage = data.canManage && (item.canManage ?? data.readScope !== "enterprise");
    return <MailDetail key={item.id + item.updatedAt} item={item} canManage={canManage} positions={positions} open={open} mutation={mutation} />;
  }
  const pending = data.inbox.filter(item => matchesQueue(item, "open"));
  const processed = data.inbox.filter(item => !matchesQueue(item, "open"));
  function row(item: MailInboxItem) {
    return <RecruitmentCard avatar={false} key={item.id} id={"m-rec-mail-" + item.id} name={resumeName(item)}
      subtitle={[item.senderName || item.senderEmail, dateLabel(item.receivedAt)].filter(Boolean).join(" · ")}
      badge={<Badge tone={item.status === "needs_review" ? "brand" : item.status === "duplicate" ? "warning" : "neutral"}>{statusCopy(item.status)}</Badge>}
      onClick={() => open({ tab: "mail", mailId: item.id })} />;
  }
  return <div className="m-rec-stack">
    <div className="m-rec-section-head"><h2>待审核邮件 · {pending.length} 封</h2>
      {data.connection?.connected ? <MobileButton size="sm" loading={mutation.busy} disabled={data.connection.syncing}
        onClick={() => { void mutation.mutate("/api/recruitment-mail", { action: "sync" }, "已发起邮箱同步").catch(() => { /* mutation displays the service error */ }); }}>
        {data.connection.syncing ? "同步中" : "同步邮箱"}</MobileButton> : <a className="m-rec-link" href={recruitmentWorkspaceHref("inbox")}>邮箱设置</a>}
    </div>
    {pending.length ? pending.map(row) : <StateCard>没有待审核的邮件</StateCard>}
    <details className="m-card m-rec-disclosure"><summary>已处理 · {processed.length} 封</summary>
      <div className="m-rec-stack">{processed.length ? processed.map(row) : <p>暂无已处理邮件</p>}</div></details>
  </div>;
}

function MailDetail({ item, canManage, positions, mutation, open }: {
  item: MailInboxItem; canManage: boolean; positions: RecruitmentPosition[]; mutation: RecruitmentMutation; open: Props["open"];
}) {
  const linked = positions.find(position => position.id === item.linkedJobIds[0]);
  const [job, setJob] = useState(linked?.id ?? "");
  const [duplicateChoice, setDuplicateChoice] = useState("");
  const duplicates = duplicateIds(item);
  const canApprove = canManage && ["needs_review", "duplicate", "error"].includes(item.status);
  const decisionReady = Boolean(job && (!duplicates.length || duplicateChoice));
  async function approve() {
    const isMerge = Boolean(duplicates.length && duplicateChoice !== "distinct");
    await mutation.mutate("/api/recruitment-mail", {
      action: isMerge ? "merge" : "approve", id: item.id, jobId: job === "reserve" ? null : job, expectedUpdatedAt: item.updatedAt,
      ...(isMerge ? { targetTalentId: duplicateChoice } : duplicates.length ? { confirmNew: true, confirmedDuplicateIds: duplicates } : {}),
    }, isMerge ? "简历已合并" : "简历已入库");
  }
  return <div className="m-rec-stack">
    <section className="m-card m-rec-stack"><h2>{resumeName(item)}</h2>
      <Fields items={[["状态", statusCopy(item.status)], ["邮件主题", item.subject], ["来源", item.senderName || item.senderEmail], ["收件时间", dateLabel(item.receivedAt)],
        ["附件", item.fileName], ["关联岗位", linked?.title], ["联系方式", [item.candidatePhone, item.candidateEmail].filter(Boolean).join(" · ")]]} />
      <RecruitmentNarrative title="投递线索" text={item.jobReason} />
      {item.resumeExcerpt && <details className="m-rec-disclosure"><summary>简历摘要</summary><ReadableText text={item.resumeExcerpt} /></details>}
      {item.downloadHref && <a className="m-rec-link" href={item.downloadHref}>查看简历原件</a>}
    </section>
    {canApprove && <section className="m-card m-rec-stack"><h2>审核入库</h2>
      <label className="m-rec-field">应聘岗位<select value={job} disabled={mutation.busy} onChange={event => setJob(event.target.value)}>
        <option value="">请选择岗位或人才储备</option>{positions.map(position => <option key={position.id} value={position.id}>{position.title}</option>)}<option value="reserve">仅入人才储备</option>
      </select></label>
      {duplicates.length > 0 && <label className="m-rec-field">重复档案核对<select value={duplicateChoice} disabled={mutation.busy} onChange={event => setDuplicateChoice(event.target.value)}>
        <option value="">请选择核对结果</option>{item.duplicateMatches?.map(match => <option key={match.id} value={match.id}>合并到{match.name} · {match.reasons.join("、")}</option>)}
        <option value="distinct">已核对，是另一位候选人</option></select></label>}
      <HoldConfirmButton disabled={!decisionReady || mutation.busy} label="长按确认入库" chargingLabel="按住确认" confirmedLabel="已入库" onConfirm={approve} />
      <HoldConfirmButton disabled={mutation.busy} tone="danger" label="长按忽略这封简历" chargingLabel="按住确认" confirmedLabel="已忽略"
        onConfirm={async () => { await mutation.mutate("/api/recruitment-mail", { action: "ignore", id: item.id }, "已忽略该封简历"); }} />
    </section>}
    {item.applicationId && <MobileButton onClick={() => open({ tab: "candidates", applicationId: item.applicationId })}>查看入库候选人</MobileButton>}
  </div>;
}
