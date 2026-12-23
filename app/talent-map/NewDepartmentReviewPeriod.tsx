"use client";

import { useEffect, useState } from "react";
import type { ReviewDepartment, ReviewLaunch } from "../../db/talentMap/internalTypes";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { mapFetch, message, useCommandKey } from "./client";
import { ReviewPeriodForm, type ReviewPeriodValues } from "./ReviewPeriodForm";

const endpoint = "/api/talent-map/internal";
type LaunchMenu = { start: string; departments: ReviewDepartment[] };

export function NewDepartmentReviewPeriod({ roleId = "", onClose, onCreated }: {
  roleId?: string; onClose: () => void; onCreated: (periodId: string) => void;
}) {
  const [menu, setMenu] = useState<LaunchMenu>();
  const [menuError, setMenuError] = useState("");
  const [chosen, setChosen] = useState("");
  const [loaded, setLoaded] = useState<{ departmentId: string; launch?: ReviewLaunch; error?: string }>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const command = useCommandKey();
  const departmentId = menu?.departments.length === 1 ? menu.departments[0].departmentId : chosen;
  const department = menu?.departments.find(item => item.departmentId === departmentId);
  const current = loaded?.departmentId === departmentId ? loaded : undefined;

  useEffect(() => {
    const controller = new AbortController();
    mapFetch<LaunchMenu>(endpoint + "?" + new URLSearchParams({ reviewDepartments: "1", roleId }), undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setMenu(result); })
      .catch(reason => { if (!controller.signal.aborted) setMenuError(message(reason)); });
    return () => controller.abort();
  }, [roleId]);

  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    mapFetch<ReviewLaunch>(endpoint + "?" + new URLSearchParams({ reviewDepartment: departmentId }), undefined, controller.signal)
      .then(launch => { if (!controller.signal.aborted) setLoaded({ departmentId, launch }); })
      .catch(reason => { if (!controller.signal.aborted) setLoaded({ departmentId, error: message(reason) }); });
    return () => controller.abort();
  }, [departmentId]);

  async function create(values: ReviewPeriodValues) {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const { periodId } = await mapFetch<{ periodId: string }>(endpoint, command({
        op: "dispatchReview", departmentId, ...(roleId && { roleId }), ...values,
      }));
      onCreated(periodId);
    } catch (reason) {
      setSaveError(message(reason));
    } finally {
      setSaving(false);
    }
  }

  const scope = menu && menu.departments.length > 1 && <label>盘点部门
    <ChoiceSelect
      aria-label="盘点部门"
      value={departmentId}
      required
      placeholder="选择盘点部门"
      options={menu.departments.map(item => ({ value: item.departmentId, label: `${item.centerName} / ${item.departmentName}` }))}
      onValueChange={next => { setChosen(next); setSaveError(""); }}
    />
  </label>;
  const status = menuError || current?.error ? "" : !menu ? "正在读取盘点部门…"
    : !menu.departments.length ? "当前企业没有可选的部门。"
    : departmentId && !current ? "正在读取参评名单和评分经理…" : "";
  return <ReviewPeriodForm departmentId={departmentId} organization={menu?.departments.length === 1 && department
      ? department.centerName + " / " + department.departmentName : ""}
    scope={scope} launch={current?.launch} status={status} start={menu?.start ?? ""}
    saving={saving} error={saveError || current?.error || menuError} onClose={onClose} onSave={values => void create(values)} />;
}
