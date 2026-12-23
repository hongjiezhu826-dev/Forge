import { redirect } from "next/navigation";
import { requireSingleUser } from "../auth/singleUserAuth";
import { resolveAccessManifest } from "../auth/accessManifest";
import { PermissionState } from "../components/access/AccessState";
import { TalentWorkspace } from "./Workspace";
import { InternalPersonalActions } from "./InternalPanel";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { visibleEmployeeArchiveId } from "../../db/employeeGovernance";
import "./talent-map.css";
import "./atlas.css";
import "./workbench.css";
import "./atlas-browser.css";
import "./sourcing-workbench.css";
import "./talent-center.css";

export type MapPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function MapPage({
  legacySuccession = false,
  searchParams,
}: MapPageProps & { legacySuccession?: boolean }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (typeof value === "string") query.set(key, value);
    else value?.forEach(item => query.append(key, item));
  }
  const view = query.get("view");
  if (legacySuccession && view !== "external") query.set("tab", "internal");
  const search = query.toString();
  const location = "/talent-map" + (search ? "?" + search : "");
  if (legacySuccession) redirect(location);
  const session = await requireSingleUser(location);
  const manifest = await resolveAccessManifest(session);
  const access = manifest.capabilities.talentMap;
  if (!access.canView)
    return <PermissionState title="人才地图" reason={access.reason} />;
  if (manifest.role === "member") {
    return <TalentPageShell module="talent" density="compact">
      <InternalPersonalActions readOnly />
    </TalentPageShell>;
  }
  const employeeId = query.get("employeeId");
  const archiveEmployeeId = view === "internal" && query.get("from") === "employees" && employeeId
    ? await visibleEmployeeArchiveId(session, employeeId) : null;
  return <TalentWorkspace initialSearch={search} archiveEmployeeId={archiveEmployeeId} />;
}
