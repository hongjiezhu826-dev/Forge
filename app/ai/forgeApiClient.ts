import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

const CLIENT_API_REVISION = "8.0.0";

function apiUrl(path: string) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}client=${CLIENT_API_REVISION}`;
}

function htmlResponseMessage(response: Response) {
  if (response.status === 401 || response.status === 403) {
    return "站点访问状态已失效，请刷新页面后重试。";
  }
  if (response.status === 404) {
    return "FORGE 推理接口暂时没有命中，请刷新页面后重试。";
  }
  if (response.status >= 500) {
    return "FORGE 推理网关暂时不可用，请稍后重试。";
  }
  return "站点返回了网页内容而不是 FORGE 推理数据。请按 Ctrl + F5 强制刷新后重试。";
}

export async function fetchForgeJson<T>(
  path: string,
  init?: RequestInit,
): Promise<{ response: Response; data: T }> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");

  const response = await fetch(apiUrl(path), {
    ...init,
    cache: "no-store",
    credentials: "same-origin",
    headers,
  });
  const body = await response.text();
  const contentType = response.headers.get("content-type") ?? "";

  // A gateway can reject an oversized request before the application route has
  // a chance to return its normal JSON error. Treat that response explicitly
  // instead of presenting a misleading "unrecognised data" message.
  if (response.status === 413) {
    throw new Error("本次材料或分析内容过大，未能进入 FORGE 分析。请减少单次附件数量，或将大文件拆分后重试。");
  }

  if (
    contentType.includes("text/html") ||
    /^\s*<!doctype\s+html/i.test(body) ||
    /^\s*<html/i.test(body)
  ) {
    throw new Error(htmlResponseMessage(response));
  }

  try {
    return {
      response,
      data: JSON.parse(body) as T,
    };
  } catch {
    throw new Error(
      `FORGE 推理服务返回了无法识别的数据（HTTP ${response.status}），请稍后重试。`,
    );
  }
}
