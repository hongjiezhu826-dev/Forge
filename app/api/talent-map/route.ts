import type { NextRequest } from "next/server";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { previewRoleJd } from "../../../db/talentMap/roleJd";
import { mapOverview } from "../../../db/talentMap/overview";
import { roleNetwork } from "../../../db/talentMap/relationship";
import { deleteRole,mapSetup,saveRole } from "../../../db/talentMap/roles";
import {listSourcingJobs} from "../../../db/talentMap/sourcingJobs";
import { readMapBody,withTalentApi } from "./http";
export const runtime="edge";
export const dynamic="force-dynamic";
export function GET(request:NextRequest){
  const params = request.nextUrl.searchParams;
  return withTalentApi(request, (db, scope) => {
    const view = params.get("view"), requestedSide = params.get("side");
    const side = requestedSide === "internal" || requestedSide === "external" ? requestedSide : undefined;
    const period = side === "external" ? null : params.get("period");
    if (view === "role-jd") return previewRoleJd(db,scope,params.get("positionId") || "",params.has("job") ? params.getAll("job").filter(Boolean) : undefined);
    if (view === "setup") return mapSetup(db, scope);
    if (view === "sourcing-jobs") return listSourcingJobs(db,scope);
    if (view === "map") return roleNetwork(db, scope, params.get("roleId") ?? "", period, side);
    if (view === "succession-overview") return mapOverview(db,scope,{ side:"internal", successionOnly:true });
    return mapOverview(db, scope, { period: period ?? undefined, side });
  });
}
export function POST(request:NextRequest){
  return withTalentApi(request,async(db,scope)=>{
    const body=await readMapBody(request);
    if(body.action==="delete_role")return deleteRole(db,scope,body);
    if(body.action!=="role" && body.action!=="start_sourcing" && body.action!=="register_sourcing_role")throw expectedHttpError("invalid_request");
    return saveRole(db,scope,body);
  });
}
