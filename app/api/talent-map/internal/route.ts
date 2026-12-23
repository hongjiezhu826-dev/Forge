import type { NextRequest } from "next/server";
import { internalAbilityPreview, internalPreview, internalView, internalWrite, personalActions, personalSubmit } from "../../../../db/talentMap/internal";
import { reviewDepartments, reviewLaunch, reviewTask, reviewTasks } from "../../../../db/talentMap/departmentReview";
import { withTalentApi, readMapBody } from "../http";
import { assessmentRecipients, inviteAssessments } from "../../../../db/talentMap/assessmentInvites";
export function GET(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => {
    const query = new URL(request.url).searchParams;
    if (query.get("assessmentRecipients") === "1") return assessmentRecipients(db, scope);
    if (query.get("personal") === "1") return personalActions(db, scope);
    if (query.get("reviewDepartments") === "1") return reviewDepartments(db, scope, query.get("roleId") ?? "");
    const departmentId = query.get("reviewDepartment");
    if (departmentId !== null) return reviewLaunch(db, scope, departmentId);
    if (query.get("reviewTasks") === "1") return reviewTasks(db, scope);
    const reviewTaskId = query.get("reviewTask");
    if (reviewTaskId !== null) return reviewTask(db, scope, reviewTaskId);
    return internalView(db, scope, query.get("roleId") ?? "", query.get("periodId") ?? "", query.get("period") ?? "");
  });
}
export function POST(request: NextRequest) {
  return withTalentApi(request, async (db, scope) => {
    const body = await readMapBody(request);
    if (body.op === "inviteAssessments") return inviteAssessments(db, scope, body);
    if (body.op === "personalSubmit") return personalSubmit(db, scope, body);
    if (body.op === "preview") return internalPreview(db, scope, body);
    if (body.op === "previewAbility") return internalAbilityPreview(db, scope, body);
    return internalWrite(db, scope, body);
  });
}
