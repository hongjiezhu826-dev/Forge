import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";

import { getAuthenticatedUserFromRequest, unauthorizedResponse, type AuthenticatedUser } from "../../auth/singleUserAuth";
import { hasQualificationOwnerAuthority } from "../../qualification/accessPolicy";
import type { QualificationWorkspaceData } from "../../qualification/types";
import { saveQualificationIdp } from "../../../db/qualificationIdp";
import { synchronizeQualificationEmployees } from "../../qualification/employeeRecordPicker.mjs";
import { listQualificationEmployeeDirectory } from "../../../db/qualificationDirectory";
import {
  createHrbpQualificationStandard,
  getOwnerQualificationWorkspace,
  getQualificationWorkspace,
  purgeQualificationTrash,
  QualificationTrashConflictError,
  type OwnerQualificationWorkspacePatch,
  saveOwnerQualificationWorkspacePatch,
  QualificationWorkspaceConflictError,
  resetQualificationEmployeeState,
  resetQualificationDemoWorkspace,
  saveQualificationWorkspace,
  updateHrbpQualificationEmployeeProfile,
} from "../../../db/qualification";
import { getScopedQualificationRole, getScopedQualificationWorkspace } from "../../../db/qualificationScopedAccess";
import { enqueueFileCompensation } from "../../../db/fileCompensations";
import { DomainError, errorResponse, expectedErrorResponse, type ExpectedHttpErrorKind } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

type QualificationMaterialRef = { id: string; objectKey: string };

function qualificationMaterialRefs(value: unknown): QualificationMaterialRef[] {
  const refs = new Map<string, QualificationMaterialRef>();
  const pending: unknown[] = [value];
  let visited = 0;
  while (pending.length && visited < 10_000) {
    visited += 1;
    const current = pending.pop();
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }
    if (!current || typeof current !== "object") continue;
    const item = current as Record<string, unknown>;
    const objectKey = typeof item.objectKey === "string" ? item.objectKey.trim() : "";
    if (objectKey.startsWith("qualification/")
      && objectKey.length <= 1_024
      && !/[\r\n\u0000]/u.test(objectKey)) {
      refs.set(objectKey, {
        id: typeof item.id === "string" ? item.id.trim().slice(0, 256) : "",
        objectKey,
      });
    }
    pending.push(...Object.values(item));
  }
  return [...refs.values()].slice(0, 100);
}

function invalid(request: NextRequest, kind: ExpectedHttpErrorKind = "invalid_request") {
  return expectedErrorResponse({ request, route: "/api/qualification", kind });
}

function response(
  workspace: QualificationWorkspaceData,
  status = 200,
  access?: unknown,
  warning?: "workspace_refresh_failed",
) {
  return NextResponse.json(
    {
      workspace,
      version: workspace.version,
      ...(access ? { access } : {}),
      ...(warning ? { warning } : {}),
    },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function qualificationDirectorySnapshot(session: AuthenticatedUser) {
  return { employees: await listQualificationEmployeeDirectory(session), trash: [], access: { canView: true, canRestore: false, businessUnits: ["*"], scopes: [] } };
}

async function withDirectoryEmployees(session: AuthenticatedUser, workspace: QualificationWorkspaceData) {
  const directory = await listQualificationEmployeeDirectory(session);
  return {
    ...workspace,
    employees: synchronizeQualificationEmployees(workspace.employees, directory) as QualificationWorkspaceData["employees"],
  };
}

async function employeeBindingScope(session: AuthenticatedUser) {
  const snapshot = await qualificationDirectorySnapshot(session);
  const canBind = snapshot.access.businessUnits.includes("*") || snapshot.access.scopes.length > 0;
  const visibleRecords = canBind
    ? [...snapshot.employees, ...(snapshot.access.canRestore ? snapshot.trash : [])]
    : [];
  return {
    canBind,
    allowedEmployeeRecordIds: new Set(visibleRecords.map((employee) => employee.id)),
  };
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid(request, "access_denied");
  try {
    const scopedRole = await getScopedQualificationRole(session);
    if (scopedRole) {
      const scoped = await getScopedQualificationWorkspace(session);
      return response(scoped.workspace, 200, scoped.access);
    }
    if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
    const workspace = await getOwnerQualificationWorkspace(session);
    return response(await withDirectoryEmployees(session, workspace));
  } catch (error) {
    return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_WORKSPACE_UNAVAILABLE", fallbackMessage: "任职资格工作区暂时不可用。" });
  }
}

export async function PUT(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
  const body = record(await request.json().catch(() => null));
  const patchInput = body.patch;
  const workspaceInput = body.workspace ?? body;
  const isOwnerPatch = hasQualificationOwnerAuthority(session.role) && patchInput && typeof patchInput === "object" && !Array.isArray(patchInput);
  if (!isOwnerPatch && (!workspaceInput || typeof workspaceInput !== "object" || Array.isArray(workspaceInput))) {
    return invalid(request);
  }
  const expectedVersion = typeof body.expectedVersion === "number"
    ? body.expectedVersion
    : typeof body.version === "number"
      ? body.version
      : typeof (workspaceInput as Record<string, unknown>).version === "number"
        ? Number((workspaceInput as Record<string, unknown>).version)
        : undefined;
  const submittedMaterialRefs = qualificationMaterialRefs(isOwnerPatch ? patchInput : workspaceInput);
  let unregisteredMaterialRefs = submittedMaterialRefs;
  let workspace: QualificationWorkspaceData;
  try {
    const persistedKeys = new Set(
      qualificationMaterialRefs(await getQualificationWorkspace(session))
        .map((material) => material.objectKey),
    );
    unregisteredMaterialRefs = submittedMaterialRefs.filter((material) => !persistedKeys.has(material.objectKey));
    const bindingScope = await employeeBindingScope(session);
    workspace = isOwnerPatch
      ? await saveOwnerQualificationWorkspacePatch(session, patchInput as OwnerQualificationWorkspacePatch, expectedVersion, bindingScope)
      : await saveQualificationWorkspace(session, workspaceInput as QualificationWorkspaceData, expectedVersion, bindingScope);
    unregisteredMaterialRefs = [];
  } catch (error) {
    await Promise.allSettled(unregisteredMaterialRefs.map((material) => enqueueFileCompensation({
      kind: "post-registration-failure",
      objectKey: material.objectKey,
      domain: "qualification",
      recordId: material.id,
      reasonCode: "qualification_workspace_save_failed",
    })));
    if (error instanceof QualificationWorkspaceConflictError) {
      return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_VERSION_CONFLICT", status: 409, publicMessage: "任职资格数据已被更新，请刷新后重试。", reasonCode: "qualification_version_conflict" }), fallbackCode: "QUALIFICATION_SAVE_FAILED", fallbackMessage: "任职资格数据保存失败。" });
    }
    return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_SAVE_FAILED", fallbackMessage: "任职资格数据保存失败。" });
  }
  try {
    return response(await withDirectoryEmployees(session, await getOwnerQualificationWorkspace(session)));
  } catch {
    return response(workspace, 200, undefined, "workspace_refresh_failed");
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
  const scopedRole = await getScopedQualificationRole(session);
  const body = record(await request.json().catch(() => null));
  if (body.action === "reset_qualification") {
    try {
      await resetQualificationEmployeeState(session, body);
      if (scopedRole === "hrbp") {
        const refreshed = await getScopedQualificationWorkspace(session);
        return response(refreshed.workspace, 200, refreshed.access);
      }
      const refreshedOwnerWorkspace = await getOwnerQualificationWorkspace(session);
      return response(await withDirectoryEmployees(session, refreshedOwnerWorkspace));
    } catch (error) {
      if (error instanceof QualificationWorkspaceConflictError) {
        return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_VERSION_CONFLICT", status: 409, publicMessage: "任职资格数据已被更新，请刷新后重试。", reasonCode: "qualification_version_conflict" }), fallbackCode: "QUALIFICATION_RESET_FAILED", fallbackMessage: "员工任职资格复位失败。" });
      }
      return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_RESET_FAILED", fallbackMessage: "员工任职资格复位失败。" });
    }
  }
  if (body.action === "save_idp") {
    if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
    try {
      const database = (env as { DB: D1Database }).DB;
      await saveQualificationIdp(database, session, body.idp, Number(body.expectedWorkspaceVersion));
      const refreshed = await getScopedQualificationWorkspace(session);
      return response(refreshed.workspace, 200, refreshed.access);
    } catch (error) {
      if (error instanceof QualificationWorkspaceConflictError) {
        return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_VERSION_CONFLICT", status: 409, publicMessage: "任职资格数据已被更新，请刷新后重试。", reasonCode: "qualification_version_conflict" }), fallbackCode: "QUALIFICATION_SAVE_FAILED", fallbackMessage: "发展计划保存失败。" });
      }
      return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_SAVE_FAILED", fallbackMessage: "发展计划保存失败。" });
    }
  }
  if (body.action !== "update_hrbp_profile") return invalid(request);
  const qualificationEmployeeId = typeof body.qualificationEmployeeId === "string"
    ? body.qualificationEmployeeId.trim().slice(0, 160)
    : "";
  if (!qualificationEmployeeId) return invalid(request);
  try {
    const governance = await qualificationDirectorySnapshot(session);
    const scoped = hasQualificationOwnerAuthority(session.role) ? null : await getScopedQualificationWorkspace(session);
    if (scoped && !scoped.access.canSubmitChanges) return invalid(request, "access_denied");
    const ownerWorkspace = hasQualificationOwnerAuthority(session.role) ? await getOwnerQualificationWorkspace(session) : null;
    const sourceWorkspace = scoped?.workspace ?? {
      ...ownerWorkspace!,
      employees: synchronizeQualificationEmployees(
        ownerWorkspace!.employees,
        governance.employees,
      ) as QualificationWorkspaceData["employees"],
    };
    const employee = sourceWorkspace.employees.find((item) => item.id === qualificationEmployeeId);
    if (!employee?.employeeRecordId) return invalid(request, "access_denied");
    const allowedEmployeeRecordIds = new Set(sourceWorkspace.employees
      .map((item) => item.employeeRecordId)
      .filter((id): id is string => Boolean(id)));
    await updateHrbpQualificationEmployeeProfile(
      session,
      employee,
      record(body.profile),
      allowedEmployeeRecordIds,
    );
    if (scoped) {
      const refreshed = await getScopedQualificationWorkspace(session);
      return response(refreshed.workspace, 200, refreshed.access);
    }
    const refreshedOwnerWorkspace = await getOwnerQualificationWorkspace(session);
    return response(await withDirectoryEmployees(session, refreshedOwnerWorkspace));
  } catch (error) {
    if (error instanceof QualificationWorkspaceConflictError) {
      return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_VERSION_CONFLICT", status: 409, publicMessage: "任职资格数据已被更新，请刷新后重试。", reasonCode: "qualification_version_conflict" }), fallbackCode: "QUALIFICATION_DRAFT_SAVE_FAILED", fallbackMessage: "任职资格草稿保存失败。" });
    }
    return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_DRAFT_SAVE_FAILED", fallbackMessage: "任职资格草稿保存失败。" });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
  const body = record(await request.json().catch(() => null));
  const scopedRole = await getScopedQualificationRole(session);
  if (body.action === "create_hrbp_standard") {
    if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
    try {
      await createHrbpQualificationStandard(session, body);
      const refreshed = await getScopedQualificationWorkspace(session);
      return response(refreshed.workspace, 201, refreshed.access);
    } catch (error) {
      return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_STANDARD_CREATE_FAILED", fallbackMessage: "任职资格标准草稿创建失败。" });
    }
  }
  if (!hasQualificationOwnerAuthority(session.role) || scopedRole) return invalid(request, "access_denied");
  if (body.action !== "reset-demo") return invalid(request);
  try {
    await resetQualificationDemoWorkspace(session);
    return response(await getOwnerQualificationWorkspace(session));
  } catch (error) {
    if (error instanceof QualificationWorkspaceConflictError) {
      return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_VERSION_CONFLICT", status: 409, publicMessage: "任职资格数据已被更新，请刷新后重试。", reasonCode: "qualification_version_conflict" }), fallbackCode: "QUALIFICATION_RESET_FAILED", fallbackMessage: "演示数据重置失败。" });
    }
    return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_RESET_FAILED", fallbackMessage: "演示数据重置失败。" });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (!hasQualificationOwnerAuthority(session.role)) return invalid(request, "access_denied");
  const body = record(await request.json().catch(() => null));
  const trashId = typeof body.trashId === "string" ? body.trashId.trim().slice(0, 160) : "";
  const entityId = typeof body.entityId === "string" ? body.entityId.trim().slice(0, 160) : "";
  const entityType = typeof body.entityType === "string" && ["standard", "employee", "review", "idp"].includes(body.entityType)
    ? body.entityType as "standard" | "employee" | "review" | "idp"
    : null;
  if (!trashId || !entityId || !entityType) return invalid(request);
  try {
    const workspace = await purgeQualificationTrash(session, { trashId, entityType, entityId });
    try {
      return response(await withDirectoryEmployees(session, workspace));
    } catch {
      return response(workspace, 200, undefined, "workspace_refresh_failed");
    }
  } catch (error) {
    if (error instanceof QualificationTrashConflictError) {
      return errorResponse({ request, route: "/api/qualification", error: new DomainError({ code: "QUALIFICATION_PURGE_CONFLICT", status: 409, publicMessage: "任职资格记录状态已变化，请刷新后重试。", reasonCode: "qualification_purge_conflict" }), fallbackCode: "QUALIFICATION_PURGE_FAILED", fallbackMessage: "任职资格记录彻底删除失败。" });
    }
    return errorResponse({ request, route: "/api/qualification", error, fallbackCode: "QUALIFICATION_PURGE_FAILED", fallbackMessage: "任职资格记录彻底删除失败。" });
  }
}

