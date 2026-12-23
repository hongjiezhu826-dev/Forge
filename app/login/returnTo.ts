const businessRoutes = new Set([
  "", "today", "projects", "inbox", "operations", "trash",
  "recruitment", "admin", "administration", "knowledge-hub", "my-knowledge", "knowledge",
  "messages", "profile", "method", "feishu", "delivery", "files", "probation", "qualification",
  "talent-map", "talent-assessment", "talent-development", "m",
]);

export function safeBusinessReturnPath(target: string) {
  try {
    const decoded = decodeURIComponent(target.split(/[?#]/u)[0]);
    if (!target.startsWith("/") || decoded.startsWith("//") || /[\\\u0000-\u0020\u007f]/u.test(decoded)) return "/";
    const url = new URL(target, "https://forge.local");
    if (url.pathname.startsWith("//") || url.origin !== "https://forge.local" || !businessRoutes.has(url.pathname.split("/")[1])) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export type BusinessSearchParams = Record<string, string | string[] | undefined>;

export function legacyBusinessQuery(query: BusinessSearchParams) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      params.append(key, key === "returnTo" ? safeBusinessReturnPath(entry) : entry);
    }
  }
  return params;
}
