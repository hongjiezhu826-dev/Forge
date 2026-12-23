import {aiRequestLabel,fetchWithAiActivity} from './aiRequestActivity';
const HEADER = "X-Forge-Account-Group";

// The root document is rendered from the verified session. It stays unchanged
// when another tab switches the shared login cookie, protecting stale forms.
export async function tenantFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (typeof document === "undefined") return fetch(input, init);
  const groupId = document.documentElement.dataset.forgeAccountGroup;
  const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI);
  const sameOrigin = url.origin === new URL(document.baseURI).origin;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (sameOrigin && url.pathname.startsWith("/api/") && groupId !== undefined) headers.set(HEADER, groupId);
  else if (!sameOrigin) headers.delete(HEADER);
  const requestInit=groupId !== undefined || !sameOrigin ? { ...init, headers } : init;
  const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
  const label=sameOrigin?aiRequestLabel(url.pathname,method,init?.body):null;
  const response = label ? await fetchWithAiActivity(input,requestInit,label) : await fetch(input,requestInit);
  if (response.status === 401 && sameOrigin && url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/api/auth/") && typeof window !== "undefined") {
    window.dispatchEvent(new Event("forge:session-invalidated"));
  }
  if (response.status === 409 && sameOrigin && typeof window !== "undefined") {
    const payload = await response.clone().json().catch(() => null);
    if (payload && typeof payload === "object" && "code" in payload && payload.code === "ACCOUNT_GROUP_CONTEXT_CHANGED") {
      window.dispatchEvent(new Event("forge:account-group-stale"));
    }
  }
  return response;
}
