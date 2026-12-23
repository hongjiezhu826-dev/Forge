import { safeBusinessReturnPath } from "../../login/returnTo";
import { mapDesktopPathToMobile } from "../../../lib/mobile/edgeRouting";

export function workSourceHref(origin: string | undefined, approval: boolean) {
  if (!origin) return approval ? "/m/inbox?section=approvals" : "";
  const safe = safeBusinessReturnPath(origin);
  const target = new URL(safe, "https://forge.local");
  const mapped = mapDesktopPathToMobile(target.pathname, target.searchParams);
  if (!mapped) return safe;
  if (!target.hash && !target.search) return mapped;
  if (!target.hash && target.pathname === "/messages" && [...target.searchParams.keys()].every(key => key === "with")) return mapped;
  // Preserve the business view, record, revision and fragment for the desktop action.
  target.searchParams.set("workspace", "full");
  return target.pathname + target.search + target.hash;
}
