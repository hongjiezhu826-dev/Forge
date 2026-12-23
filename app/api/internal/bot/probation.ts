import { requestCorrelationId } from "../../../../lib/server/httpErrors";

export function postProbation(request: Request): Response {
  return Response.json({
    code: "PROBATION_BOT_RETIRED",
    error: "请到「FORGE 工作提醒」查看试用期待办。已收到的旧卡可打开目标原单继续办理。",
    requestId: requestCorrelationId(request),
  }, {
    status: 410,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
