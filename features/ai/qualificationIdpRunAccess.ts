import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import type { TenantScope } from "../../db/accountGroupTypes";
import type { AiRunRow } from "./runAdapters";
import {activeEmployeeIdpPredicate} from '../../db/idp/activePlanGuard';

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function parse(value: unknown) {
  try { return record(typeof value === "string" ? JSON.parse(value) : value); } catch { return {}; }
}

/** Enqueue, execution, review and apply share the original source and live member authority. */
export function qualificationIdpWriteGuard(scope: TenantScope, row: AiRunRow, appliedReceiptId?: string) {
  const outer = parse(row.input_snapshot);
  const snapshot = record(outer.data || outer);
  const payload = record(snapshot.payload);
  if (row.surface !== "qualification" || payload.action !== "idp") return null;
  const input = record(payload.input);
  const binding = record(input.sourceBinding);
  const review = record(binding.review);
  const standard = record(binding.standard);
  const planId=typeof input.id==='string'&&input.id?input.id:`IDP-${String(input.reviewId||'')}`;
  const active=activeEmployeeIdpPredicate(scope,String(binding.employeeRecordId||''),planId);
  const appliedProof = appliedReceiptId ? ` OR (e.version=?+1 AND EXISTS(
    SELECT 1 FROM forge_ai_apply_receipts receipt
    JOIN employee_audit_events audit ON audit.account_group_id=receipt.account_group_id
      AND audit.id='qualification-ai:'||receipt.id AND audit.employee_id=e.id AND audit.action='idp_ai_apply'
    JOIN qualification_workspaces w ON w.account_group_id=receipt.account_group_id AND w.username='__qualification_shared__'
    WHERE receipt.account_group_id=e.account_group_id AND receipt.id=? AND receipt.run_id=? AND receipt.run_store='generic'
      AND receipt.status IN ('pending','applied') AND lower(receipt.reviewer_username)=lower(?)
      AND w.version=receipt.target_version_before+1
      AND json_extract(audit.after_snapshot,'$.employeeVersion')=e.version
      AND json_extract(audit.after_snapshot,'$.workspaceVersion')=w.version
      AND json_extract(audit.after_snapshot,'$.receiptId')=receipt.id
      AND json_extract(audit.after_snapshot,'$.plan.id')=?
      AND json_remove(e.idp_plan_payload,'$.progress')=json_extract(audit.after_snapshot,'$.plan')
      AND EXISTS(SELECT 1 FROM json_each(w.payload,'$.idps') p WHERE p.value=json_extract(audit.after_snapshot,'$.plan'))
  ))` : '';
  return { sql: `?=1 AND EXISTS(SELECT 1 FROM employee_records e
    JOIN forge_organization_options c ON c.account_group_id=e.account_group_id AND c.id=e.center_id AND c.kind='center' AND c.status='active'
    JOIN forge_organization_options d ON d.account_group_id=e.account_group_id AND d.id=e.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'
    WHERE e.account_group_id=? AND e.id=? AND (e.version=?${appliedProof}) AND e.status='active'
    AND EXISTS(SELECT 1 FROM qualification_workspaces ew,
      json_each(CASE WHEN json_valid(ew.payload) THEN ew.payload ELSE '{}' END,'$.employees') employee
      WHERE ew.account_group_id=e.account_group_id AND json_extract(employee.value,'$.id')=?
      AND json_extract(employee.value,'$.employeeRecordId')=e.id)
)
    AND EXISTS(SELECT 1 FROM qualification_workspaces w,json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.reviews') r
      WHERE w.account_group_id=? AND w.username=? AND r.value=? AND json_extract(r.value,'$.id')=?
      AND json_extract(r.value,'$.employeeId')=? AND json_extract(r.value,'$.status')='completed' AND json_extract(r.value,'$.standardId')=?)
    AND EXISTS(SELECT 1 FROM qualification_workspaces w,json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.standards') s
      WHERE w.account_group_id=? AND w.username=? AND s.value=? AND json_extract(s.value,'$.id')=?)
    AND (?=? OR EXISTS(SELECT 1 FROM qualification_workspaces w,json_each(w.payload,'$.idps') p WHERE w.account_group_id=?
      AND json_extract(p.value,'$.id')=? AND json_extract(p.value,'$.reviewId')=? AND json_extract(p.value,'$.employeeId')=?
      AND (json_extract(p.value,'$.source.type') IS NULL OR json_extract(p.value,'$.source.type')='qualification_review')))
    AND (${active.sql})`,
  bindings: [Number(hasQualificationOwnerAuthority(scope.effectiveRole)), scope.accountGroupId, String(binding.employeeRecordId || ""), Number(binding.employeeVersion) || 0,
    ...(appliedReceiptId ? [Number(binding.employeeVersion)||0, appliedReceiptId, String(row.id||''), scope.actorUsername, planId] : []), String(input.employeeId || ""),
    scope.accountGroupId, String(review.username || ""), String(review.snapshot || ""), String(input.reviewId || ""), String(input.employeeId || ""), String(input.standardId || ""),
    scope.accountGroupId, String(standard.username || ""), String(standard.snapshot || ""), String(input.standardId || ""),
    planId,`IDP-${String(input.reviewId||'')}`,scope.accountGroupId,planId,String(input.reviewId||''),String(input.employeeId||''),...active.bindings] };
}
