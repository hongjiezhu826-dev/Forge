/** Removed modules have no authentication, storage, or model work left to run. */
export function retiredModuleResponse(request: Request): Response {
  const headers = { "Cache-Control": "no-store" };
  return request.method === "HEAD"
    ? new Response(null, { status: 410, headers })
    : Response.json({ code: "MODULE_REMOVED", error: "该模块已移除。" }, { status: 410, headers });
}
