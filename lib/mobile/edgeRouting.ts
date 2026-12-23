import { isMobileShellPath, isPublicShellPath } from "../../app/navigation/publicPaths";

const NON_PAGE_PREFIX = /^\/(?:api|_vinext|_next|cursors|assets|\.well-known)\//u;
const STATIC_EXTENSION = /\.(?:js|css|png|jpg|webp|svg|ico|woff2|json|txt|xml)$/iu;

export function isMobilePhoneUserAgent(userAgent: string): boolean {
  if (/iPad|Tablet|PlayBook|Silk|Macintosh/iu.test(userAgent)) return false;
  if (/Android/iu.test(userAgent) && !/Mobile/iu.test(userAgent)) return false;
  return /iPhone|iPod|Windows Phone|BlackBerry|Mobile Safari|Android.*Mobile|Lark\/.*Mobile|Feishu\/.*Mobile/iu.test(userAgent);
}

function withSelectedParams(
  pathname: string,
  searchParams: URLSearchParams,
  keys: readonly string[],
  fixedParams?: Record<string, string>,
): string {
  const params = new URLSearchParams(fixedParams);
  for (const key of keys) {
    for (const value of searchParams.getAll(key)) params.append(key, value);
  }
  return params.size ? `${pathname}?${params}` : pathname;
}

function inboxTarget(pathname: "/inbox" | "/m/inbox", params: URLSearchParams) {
  // Desktop starts with pending tasks. Mobile also includes snoozed tasks.
  const status = params.get("status") ?? (pathname === "/m/inbox" ? "pending" : "open");
  const view = new URLSearchParams(params);
  view.set("status", status);
  return withSelectedParams(pathname, view, ["owner", "status", "period", "focus"]);
}

export function mapDesktopPathToMobile(pathname: string, searchParams: URLSearchParams): string | null {
  if (pathname === "/recruitment" && searchParams.get("view") === "analytics") return "/m/analytics?section=funnel";
  if (pathname === "/recruitment" || pathname.startsWith("/recruitment/")) {
    const feedback = searchParams.get("interviewId") && searchParams.get("task") === "feedback";
    return withSelectedParams("/m/recruitment", searchParams, ["tab", "applicationId", "view", "candidateId", "jobId", "interviewId"], feedback ? {task:"feedback"} : undefined);
  }
  switch (pathname) {
    case "/":
      return "/m/today";
    case "/today":
      return withSelectedParams("/m/today", searchParams, ["due"]);
    case "/admin/employees":
      return "/m/org";
    case "/probation":
      return "/m/org?section=probation";
    case "/talent-map":
    case "/talent-development":
      return "/m/org?section=talent";
    case "/qualification":
      return "/m/org?section=qualification";
    case "/inbox":
      return inboxTarget("/m/inbox", searchParams);
    case "/operations":
      return withSelectedParams("/m/inbox", searchParams, ["focus"]);
    case "/messages":
      return withSelectedParams("/m/inbox", searchParams, ["with"], { section: "messages" });
    case "/profile":
      return "/m/me?section=account";
    default:
      return null;
  }
}

export function mapMobilePathToDesktop(pathname: string, searchParams: URLSearchParams): string {
  switch (pathname) {
    case "/m/today":
      return withSelectedParams("/today", searchParams, ["due"]);
    case "/m/recruitment":
      if (searchParams.get("interviewId") && searchParams.get("task") === "feedback") {
        return withSelectedParams("/recruitment", searchParams, ["candidateId", "applicationId", "interviewId"], {view:"interviews",task:"feedback"});
      }
      if (searchParams.has("candidateId")) {
        const view = searchParams.has("interviewId") ? "interviews" : searchParams.has("applicationId") ? "applications" : "talents";
        return withSelectedParams("/recruitment", searchParams, ["candidateId", "applicationId", "interviewId"], { view });
      }
      return "/recruitment";
    case "/m/org":
      switch (searchParams.get("section")) {
        case "probation":
          return "/probation";
        case "talent":
          return "/talent-map";
        case "qualification":
          return "/qualification";
        default:
          return "/admin/employees";
      }
    case "/m/analytics":
      if (searchParams.get("section") === "funnel") return "/recruitment?view=analytics";
      return searchParams.get("section") === "org" ? "/qualification" : "/admin/employees";
    case "/m/inbox":
      return searchParams.get("section") === "messages"
        ? withSelectedParams("/messages", searchParams, ["with"])
        : inboxTarget("/inbox", searchParams);
    case "/m/me":
      return "/profile";
    default:
      return "/today";
  }
}

function automaticMobileTarget(pathname: string, params: URLSearchParams) {
  // A specific record or filter that only the original page supports must stay available.
  if (params.has("workspace") || pathname.startsWith("/recruitment/recommendations/")) return null;
  if (params.get("view") === "desktop" || params.get("view") === "mobile") {
    params = new URLSearchParams(params);
    params.delete("view");
  }
  // The mobile candidate tab supports an individual profile, but has no talent directory.
  if (pathname === "/recruitment" && params.get("view") === "talents" && !params.get("candidateId")) return null;
  const target = mapDesktopPathToMobile(pathname, params);
  if (!target) return null;
  const mapped = new URLSearchParams(target.split("?")[1]);
  for (const [key, value] of params) {
    if (key === "source" || (key === "view" && value === "analytics" && pathname === "/recruitment")) continue;
    if (!mapped.getAll(key).includes(value)) return null;
  }
  return target;
}

const recruitmentViews: Record<string, string> = {
  candidates: "applications", interviews: "interviews", offers: "offers", jobs: "jobs", mail: "inbox", bin: "recycle",
};

export function viewportTarget(url: URL, narrow: boolean): string | null {
  const { pathname, searchParams: params } = url;
  if (url.hash || isPublicShellPath(pathname) || isMobileShellPath(pathname) === narrow) return null;
  if (narrow) return automaticMobileTarget(pathname, params);
  // /approvals redirects to the task list and has no equivalent review panel.
  if (pathname === "/m/inbox" && params.get("section") === "approvals") return null;
  if (pathname === "/m/recruitment") {
    const tab = params.get("tab");
    const view = tab && Object.hasOwn(recruitmentViews, tab) ? recruitmentViews[tab] : params.get("view");
    if (view) return withSelectedParams("/recruitment", params, ["candidateId", "applicationId", "interviewId", "jobId", "task"], {view});
  }
  if (!["/m", "/m/today", "/m/org", "/m/recruitment", "/m/analytics", "/m/inbox", "/m/me"].includes(pathname)) return null;
  return mapMobilePathToDesktop(pathname, params);
}

function redirect(target: URL, headers: Record<string, string>): Response {
  return new Response(null, {
    status: 307,
    headers: { Location: target.href, "Cache-Control": "private, no-store", ...headers },
  });
}

export function resolveMobileEdgeRedirect(request: Request, url: URL): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { pathname, searchParams } = url;
  if (request.headers.has("rsc") || searchParams.has("_rsc")
    || request.headers.get("accept")?.toLowerCase().includes("text/x-component")) return null;
  if (NON_PAGE_PREFIX.test(pathname) || STATIC_EXTENSION.test(pathname) || isPublicShellPath(pathname)) return null;

  if (isMobileShellPath(pathname) || !isMobilePhoneUserAgent(request.headers.get("user-agent") ?? "")) return null;
  if (!request.headers.get("cookie")?.includes("forge_hr_session=")) return null;
  const target = automaticMobileTarget(pathname, searchParams);
  return target === null ? null : redirect(new URL(target, url), { Vary: "User-Agent, Cookie" });
}
