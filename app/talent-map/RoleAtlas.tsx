"use client";

import { Button } from "../components/ui/Button";
import { useEffect, useState, type ReactNode } from "react";
import type { Overview } from "../../db/talentMap/overview";
import type { MapSide, RoleNetwork } from "../../db/talentMap/relationship";
import { SuccessionRoster } from "./SuccessionRoster";
import { ExternalMap } from "./ExternalMap";
import { mapFetch, message } from "./client";
import type { RecruitmentPipeline } from "./sourcingRoutes";

export type AtlasRole = Overview["roles"][number];
export function RoleAtlas({ side, role, period, toolbar, revision, onAddCompany, canConfigure, onRoleDeleted, onSuccessionChange=()=>{} }: {
  revision: number; onAddCompany: (positionId: string, existingCompany?:string, withContact?:boolean) => void; role: AtlasRole;
  side: MapSide; period?: string; toolbar?: ReactNode;
  canConfigure: boolean; onRoleDeleted: () => void; onSuccessionChange?: () => void;
}) {
  const [snapshot, setSnapshot] = useState<{ key: string; value?: RoleNetwork; error?: string }>();
  const key = JSON.stringify([role.id, side, period]);
  const network = snapshot?.key === key ? snapshot.value : undefined;
  const error = snapshot?.key === key ? snapshot.error : "";
  const [retry, setRetry] = useState(0);
  const [pipeline, setPipeline] = useState<{ data?: RecruitmentPipeline; error?: string }>();
  const [pipelineRetry, retryPipeline] = useState(0);
  const showDetail = side === "external";
  useEffect(() => {
    if (!showDetail) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "map", side, roleId: role.id });
    if (period) params.set("period", period);
    mapFetch<RoleNetwork>("/api/talent-map?" + params, undefined, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setSnapshot({key, value: data});
      })
      .catch(e => { if (!controller.signal.aborted) setSnapshot({key, error: message(e)}); });
    return () => controller.abort();
  }, [role.id, side, period, retry, revision, key, showDetail]);
  useEffect(() => {
    if (!showDetail) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ roleId: role.id });
    mapFetch<{ recruitmentPipeline: RecruitmentPipeline }>("/api/talent-map/sourcing?" + params, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPipeline({ data: data.recruitmentPipeline }); })
      .catch(problem => { if (!controller.signal.aborted) setPipeline({ error: message(problem) }); });
    return () => controller.abort();
  }, [role.id, revision, pipelineRetry, showDetail]);
  if (showDetail && error) return <div className="atlas-message" role="alert">{error} <Button size="small" variant="quiet" type="button" onClick={() => setRetry(n => n + 1)}>重新加载</Button></div>;
  if (side === "internal") return <SuccessionRoster role={role} canEdit={canConfigure} onChange={onSuccessionChange} onRoleDeleted={onRoleDeleted}/>;
  return <div className="tm-external-role-workspace">
    <ExternalMap positionId={role.orgPositionId} roleId={role.id} title={role.title} sourcingJobId={role.sourcingJobId}
      org={[role.centerName, role.departmentName].filter(Boolean).join(" / ")} owner={role.ownerDisplayName || role.ownerUsername}
      companies={network?.external?.companies} roleVersion={role.version} recruitmentPipeline={pipeline?.data}
      pipelineError={pipeline?.error} onRetryPipeline={() => retryPipeline(n => n + 1)} onCompaniesChanged={onSuccessionChange}
      onRoleDeleted={canConfigure ? onRoleDeleted : undefined}
      toolbar={toolbar} readOnly={!role.externalManage}
      onAddCompany={role.externalManage ? (name,withContact) => onAddCompany(role.orgPositionId,name,withContact) : undefined} />
  </div>;
}
