import { recruitmentTenant } from "../tenancy";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { analysisPublic, json, object, parse, text } from "./core";
import type { RecruitmentActionContext } from "./actionContext";
import { canWriteAnalysis } from "./recycle";

export async function reviewRecruitmentAnalysis(
  context: RecruitmentActionContext,
  input: Record<string, unknown>,
) {
  const { actor, database, persist } = context;
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  const analysisId = text(input.id, 100); const before = await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group, analysisId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    if (!await canWriteAnalysis(database, actor, before)) throw expectedHttpError("access_denied");
    const requestedStatus = text(input.reviewStatus, 40);
    const status = requestedStatus === "accepted_with_edits" ? "revised" : requestedStatus === "overturned" ? "overruled" : requestedStatus;
    if (!new Set(["accepted", "revised", "overruled"]).has(status)) throw expectedHttpError("invalid_request");
    const output = status === "revised" && input.outputSnapshot !== undefined ? object(input.outputSnapshot) : parse(before.output_snapshot);
    const persisted = await persist("review_analysis", {
      entityId: analysisId, analysisId, reviewStatus: status, reviewNote: text(input.reviewNote, 4_000),
      outputSnapshot: json(output), beforeSnapshot: before, metadata: {},
    });
  return { item: persisted.item ? analysisPublic(object(persisted.item)) : null };
}
