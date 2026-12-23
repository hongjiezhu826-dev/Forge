"use client";

import { useState } from "react";
import type { BackgroundOfferOption } from "../../../lib/recruitmentBackgroundCheck/schema";
import type { OfferDeliveryView } from "../../../lib/recruitmentOffer/delivery";
import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";
import { ReadableText } from "../../components/ui/ReadableText";
import { RecruitmentBackgroundCheck } from "../../recruitment/RecruitmentBackgroundCheck";
import { offerSummaryLabels, type RecruitmentApplication } from "../../recruitment/recruitmentTypes";
import { Badge, dateLabel, Fields, stageLabels, StateCard } from "./RecruitmentCards";
import { type RecruitmentMutation, useRecruitmentData } from "./recruitmentData";
import { recruitmentWorkspaceHref } from "./recruitmentRoute";

export function backgroundLabel(option?: BackgroundOfferOption) {
  const check = option?.check;
  if (!option) return "暂无关联背调";
  if (!check) return "未发起";
  if (check.status === "sent" && Date.parse(check.expiresAt) <= Date.now()) return "邀请已过期";
  return ({ sending: "正在发送", sent: "待回签", failed: "发送失败", unknown: "发送结果待核实", submitted: "已回签", revoked: "已撤销" })[check.status];
}

export function RecruitmentOfferDetail({ candidateId, app, name, position, owner, background, backgroundState, readOnly, mutation, revision, refresh }: {
  candidateId?: string; app: RecruitmentApplication; name: string; position: string; owner: string; background?: BackgroundOfferOption; backgroundState: string;
  readOnly: boolean; mutation: RecruitmentMutation; revision: number; refresh: () => void;
}) {
  const offer = app.offer;
  const { data, error } = useRecruitmentData<{ data: { items: OfferDeliveryView[] } }>(
    offer ? "/api/recruitment/offers/delivery?" + new URLSearchParams({ applicationId: app.id }) : null, revision);
  const version = data?.data.items.find(item => item.id === offer?.id && item.version === offer?.version);
  const [reviewedVersion, setReviewedVersion] = useState("");
  const versionKey = version ? version.id + "-" + version.version : "";
  const handleAction = async (action: "approve" | "send") => {
    if (!version) return;
    await mutation.mutate("/api/recruitment/offers/delivery", {
      action, applicationId: app.id, offerId: version.id, expectedVersion: version.version,
    }, action === "approve" ? "本版本已批准" : "通知书已发送");
  };
  return <div className="m-rec-stack">
    <section className="m-card">
      <div className="m-rec-section-head"><h2>{name}</h2><Badge tone="warning">{offer ? offerSummaryLabels[offer.status] : stageLabels[app.stage]}</Badge></div>
      <Fields items={[["岗位", position], ["经办人", owner], ["背调", backgroundState || backgroundLabel(background)],
        ["收件邮箱", version?.candidateEmail], ["录用公司", version?.values.companyName], ["预计到岗", version?.values.reportAt && dateLabel(version.values.reportAt)],
        ["回执时间", version?.respondedAt && dateLabel(version.respondedAt)]]}/>
    </section>
    {error ? <StateCard>{error}<MobileButton onClick={refresh}>重新加载</MobileButton></StateCard> : offer && !data ? <StateCard>正在读取录用通知书…</StateCard> : null}
    {version && <section className="m-card m-rec-stack"><h2>录用通知书</h2>
      <ReadableText text={version.paragraphs.join("\n")} />
      {version.invalidReason && !version.sentAt && version.status !== "accepted" && <p>{version.invalidReason}</p>}
      {!readOnly && !version.invalidReason && version.canApprove && version.status === "pending_owner" &&
        <HoldConfirmButton disabled={mutation.busy} label="长按批准本版本 Offer" chargingLabel="按住确认" confirmedLabel="已批准" onConfirm={() => handleAction("approve")} />}
      {!readOnly && !version.invalidReason && version.canSend && version.status === "approved" && <>
        <label><input type="checkbox" checked={reviewedVersion === versionKey} onChange={event => setReviewedVersion(event.target.checked ? versionKey : "")} /> 已核对收件邮箱、录用公司及本版本通知书</label>
        <HoldConfirmButton disabled={mutation.busy || reviewedVersion !== versionKey} label="长按发送 Offer" chargingLabel="按住确认" confirmedLabel="已发送" onConfirm={() => handleAction("send")} />
      </>}
    </section>}
    {background && !readOnly && <section className="m-card m-rec-background" aria-label="背调授权">
      <div className="m-rec-background__status">
        <h2>背调授权</h2>
        <span>{backgroundLabel(background)}</span>
      </div>
      <RecruitmentBackgroundCheck forOffer={background.offerId} onChanged={refresh}
        triggerLabel={background.check ? "查看背调" : "发起背调"} />
    </section>}
    {app.stage === "accepted" && !readOnly && <a className="m-rec-link" href={recruitmentWorkspaceHref("applications", { applicationId: app.id }, candidateId)}>确认实际到岗</a>}
  </div>;
}
