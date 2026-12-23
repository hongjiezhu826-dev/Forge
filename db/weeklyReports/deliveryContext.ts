import type { NoticeKind } from "../../features/weeklyReports/cards";
import type { WeeklyWindow } from "../../features/weeklyReports/contracts";
import type { FeishuPersonId } from "../../lib/server/feishuClient";
import { reviewerRoles, weeklyActors, weeklyRecipients, type WeeklyChannels } from "./access";
import { detailColumns, type ReportRow } from "./reports";

export type DeliveryContext = ReportRow & WeeklyWindow & {
  kind: NoticeKind; uuid: string; addressType: FeishuPersonId["type"]; address: string;
  messageId: string; destination: string; inviteSelected: number;
  recipientId: string;
};

export function liveDelivery(channels: WeeklyChannels, uuid: string) {
  const people = weeklyRecipients(channels);
  return {
    sql: `SELECT ${detailColumns},d.kind,d.uuid,d.message_id AS messageId,d.destination,a.addressType,a.address,a.id AS recipientId,
      p.start_day AS startDay,p.start_time AS startTime,p.end_day AS endDay,p.end_time AS endTime,
      (p.enabled=1 AND EXISTS(SELECT 1 FROM json_each(p.recipients_json) j WHERE json_extract(j.value,'$.id')=r.author_id)) AS inviteSelected
      FROM weekly_report_deliveries d JOIN weekly_reports r ON r.account_group_id=d.account_group_id AND r.id=d.report_id
      JOIN weekly_report_plans p ON p.account_group_id=r.account_group_id AND p.owner_id=r.owner_id
      JOIN (${weeklyActors}) manager ON manager.account_group_id=r.account_group_id AND manager.id=r.owner_id AND manager.role IN ${reviewerRoles}
      JOIN (${people.sql}) a ON a.id=CASE d.kind WHEN 'submission' THEN r.owner_id ELSE r.author_id END
      WHERE d.account_group_id=? AND d.uuid=?`,
    bindings: [...people.args, channels.web.groupId, uuid],
  };
}
export function addressKey(channels: WeeklyChannels, row: Pick<DeliveryContext, "addressType" | "address">) {
  return [channels.web.appId, channels.web.tenantKey, row.addressType, row.address].join("/");
}
