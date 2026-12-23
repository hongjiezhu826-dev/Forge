"use client";

import { useEffect, useState } from "react";
import { Check, RefreshCw, Send } from "lucide-react";
import type { OwnerAssessmentRecipient } from "../../db/talentAssessmentInvites";
import type { AssessmentScope } from "../../db/talentMap/assessmentDirectory";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { Button } from "../components/ui/Button";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { DateInput } from "../components/ui/DateInput";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { RadioGroup } from "../components/ui/SelectionControls";
import { StatusTag } from "../components/ui/StatusTag";

const endpoint = "/api/talent-assessment/invites";

const SCOPE_OPTIONS = [
  { value: "both", label: "两套联合测评（潜能发挥度 + 潜能上限，可连做并出综合报告）" },
  { value: "fulfillment", label: "仅工具一 · 潜能发挥度测评（现岗行为兑现）" },
  { value: "ceiling", label: "仅工具二 · 潜能上限与方向测评（去岗位硬核版）" },
] as const;

const SCOPE_LABELS: Record<AssessmentScope, string> = {
  fulfillment: "潜能发挥度",
  ceiling: "潜能上限",
  both: "两套联合",
};

const deliveryLabels = {
  unverified: "身份无法核实",
  ready: "可发送",
  unbound: "飞书未绑定或已停用",
  muted: "飞书通知已关闭",
  pending: "飞书排队中",
  sending: "飞书发送中",
  sent: "飞书已受理",
  skipped: "飞书未发送",
  failed: "飞书发送失败",
  unknown: "飞书结果待核",
  taskUnknown: "站内待办已建，飞书结果待核",
} as const;

function organizationUnits(units: { parent: string; id: string; name: string }[], emptyLabel: string) {
  const byName = new Map<string, Set<string>>();
  for (const { parent, id, name } of units) {
    if (!id || !name) continue;
    const key = JSON.stringify([parent, name]);
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key)!.add(id);
  }
  return units.map(({ parent, id, name }) => {
    const ids = byName.get(JSON.stringify([parent, name]));
    const resolved = id || (ids?.size === 1 ? [...ids][0] : "");
    const suffix = (ids && ids.size > 1) || (!name && id) ? `（${id || "未编号"}）` : "";
    return { value: JSON.stringify([parent, resolved, resolved ? "" : name]), label: (name || emptyLabel) + suffix };
  });
}

function roster(people: OwnerAssessmentRecipient[]) {
  const centers = organizationUnits(
    people.map(p => ({ parent: "", id: p.centerId, name: p.centerName.trim() })),
    "未填中心",
  );
  const departments = organizationUnits(
    people.map((p, i) => ({ parent: centers[i].value, id: p.departmentId, name: p.department.trim() })),
    "未填部门",
  );
  return people.map((p, i) => ({ ...p, center: centers[i], unit: departments[i] }));
}

function canInviteForScope(p: OwnerAssessmentRecipient, scope: AssessmentScope): boolean {
  if (p.channel === null) return false;
  if (p.status !== "pending") return true;
  if (!p.pendingScope) return false;
  if (p.pendingScope === "both") return false;
  return p.pendingScope !== scope;
}

const taskOnly = (p: OwnerAssessmentRecipient) =>
  p.channel === "task" && (p.delivery === "unbound" || p.delivery === "muted");

function deliveryState(p: OwnerAssessmentRecipient) {
  if (!p.channel) return "unverified";
  if (p.status === "pending" && p.delivery === "failed") return p.channel === "task" ? "taskUnknown" : "unknown";
  return p.delivery;
}

function deliveryHint(p: OwnerAssessmentRecipient) {
  const state = deliveryState(p);
  const label = deliveryLabels[state];
  if (state === "unverified") return "请核对员工档案和飞书通讯录";
  if (taskOnly(p)) return label + "，仅发待办";
  if (state === "ready") return p.channel === "directory" ? "飞书邀请" : "站内待办和飞书";
  if (state === "unknown" || state === "taskUnknown") return label + "，请核对回执";
  if (state === "failed" || state === "skipped")
    return label + (p.status === "pending" ? "，请核对回执和站内待办" : "，可重新邀请");
  return label;
}

export function OwnerAssessmentDispatch() {
  const [people, setPeople] = useState<ReturnType<typeof roster>>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [scope, setScope] = useState<AssessmentScope>("both");
  const [center, setCenter] = useState("");
  const [department, setDepartment] = useState("");
  const [search, setSearch] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [request, setRequest] = useState<"load" | "send" | null>("load");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [revision, setRevision] = useState(0);

  const busy = request !== null;

  function choose(ids = new Set<string>()) {
    setSelected(ids);
    setError("");
    setReceipt("");
  }

  function updateList(list: OwnerAssessmentRecipient[]) {
    const rows = roster(list);
    setPeople(rows);
    if (!rows.length) setSearch("");
    setCenter(current => (rows.some(p => p.center.value === current) ? current : ""));
    setDepartment(current => (rows.some(p => p.unit.value === current) ? current : ""));
  }

  useEffect(() => {
    const controller = new AbortController();
    tenantFetch(endpoint, { signal: controller.signal, cache: "no-store" })
      .then(async res => {
        const body = (await res.json()) as { items?: OwnerAssessmentRecipient[]; error?: string };
        if (!res.ok) throw new Error(body.error || "测评名单读取失败。");
        if (!controller.signal.aborted) updateList(body.items ?? []);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setPeople([]);
          setError(err instanceof Error ? err.message : "测评名单读取失败。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRequest(null);
      });
    return () => controller.abort();
  }, [revision]);

  const centers = new Map<string, ChoiceOption>();
  const departments = new Map<string, ChoiceOption>();
  const keyword = search.trim().toLowerCase();
  const visible = people.filter(person => {
    centers.set(person.center.value, person.center);
    if (center && person.center.value !== center) return false;
    const { value, label } = person.unit;
    departments.set(value, { value, label: center ? label : `${person.center.label} / ${label}` });
    return (
      (!department || value === department) &&
      [person.name, person.employeeNo, person.centerName, person.department, person.position].some(field =>
        field.toLowerCase().includes(keyword),
      )
    );
  });

  const eligible = visible.filter(p => canInviteForScope(p, scope));
  const chosen = eligible.filter(p => selected.has(p.id));
  const allSelected = chosen.length > 0 && chosen.length === eligible.length;
  const filtering = Boolean(center || department || search);
  const locked = busy || !people.length;

  async function send() {
    if (!chosen.length || busy) return;
    setRequest("send");
    setError("");
    setReceipt("");
    try {
      const employeeIds = chosen.map(p => p.id);
      const res = await tenantFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeIds, assessmentScope: scope, dueAt }),
      });
      const body = (await res.json()) as { items?: OwnerAssessmentRecipient[]; error?: string };
      if (!res.ok) throw new Error(body.error || "分发邀请失败，请重试。");
      updateList(body.items ?? []);
      setSelected(new Set());
      setReceipt(`已成功向 ${employeeIds.length} 位员工分发「${SCOPE_LABELS[scope]}」测评邀请。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "分发邀请失败，请重试。");
    } finally {
      setRequest(null);
    }
  }

  return (
    <section className="ta-dispatch" aria-label="测评分发工作台">
      <div className="ta-dispatch-scope-card">
        <div className="ta-dispatch-scope-head">
          <h3>选择要分发的测评套系</h3>
          <span className="ceiling-muted">
            所有者和站点管理员可向本企业在职员工分发一套或两套测评。选两套时，员工完成两套后待办自动结束。
          </span>
        </div>
        <RadioGroup
          name="owner-assessment-scope"
          aria-label="选择要分发的测评套系"
          variant="cards"
          value={scope}
          options={SCOPE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
          onValueChange={val => {
            setScope(val as AssessmentScope);
            choose();
          }}
        />
      </div>

      <div className="ta-dispatch-filters">
        <Field label="中心">
          <ChoiceSelect
            value={center}
            disabled={locked}
            options={[{ value: "", label: "全部中心" }, ...centers.values()]}
            onValueChange={value => {
              setCenter(value);
              setDepartment("");
              choose();
            }}
          />
        </Field>
        <Field label="部门">
          <ChoiceSelect
            value={department}
            disabled={locked}
            options={[{ value: "", label: "全部部门" }, ...departments.values()]}
            onValueChange={value => {
              setDepartment(value);
              choose();
            }}
          />
        </Field>
        <Field label="员工检索">
          <input
            type="search"
            placeholder="姓名、工号、中心、部门或岗位"
            value={search}
            disabled={locked}
            onChange={e => {
              setSearch(e.target.value);
              choose();
            }}
          />
        </Field>
        <Field label="截止日期（选填）">
          <DateInput
            type="date"
            value={dueAt}
            disabled={locked}
            onValueChange={val => {
              setDueAt(val);
              setError("");
              setReceipt("");
            }}
          />
        </Field>
      </div>

      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      {receipt && <InlineNotice tone="info">{receipt}</InlineNotice>}

      <div className="ta-dispatch-bar">
        <span aria-live="polite" className="ceiling-muted">
          {request === "load"
            ? "读取在职名单中…"
            : `共 ${people.length} 人${filtering ? ` · 当前筛选 ${visible.length} 人` : ""} · 可发「${SCOPE_LABELS[scope]}」${eligible.length} 人 · 已选 ${chosen.length} 人`}
        </span>
        <div className="assessment-actions">
          <Button
            size="small"
            variant="quiet"
            disabled={busy || !eligible.length}
            onClick={() => choose(allSelected ? new Set() : new Set(eligible.map(p => p.id)))}
          >
            {allSelected ? "取消全选" : "全选可发员工"}
          </Button>
          <Button
            size="small"
            variant="quiet"
            disabled={locked || !filtering}
            onClick={() => {
              setCenter("");
              setDepartment("");
              setSearch("");
              choose();
            }}
          >
            清空筛选
          </Button>
          <Button
            size="small"
            variant="quiet"
            icon={<RefreshCw size={14} />}
            disabled={busy}
            onClick={() => {
              choose();
              setRequest("load");
              setRevision(v => v + 1);
            }}
          >
            刷新
          </Button>
          <Button
            variant="primary"
            icon={receipt ? <Check size={16} /> : <Send size={15} />}
            disabled={busy || !chosen.length}
            loading={request === "send"}
            onClick={() => void send()}
          >
            {request === "send"
              ? "分发中…"
              : chosen.length
                ? `分发「${SCOPE_LABELS[scope]}」（${chosen.length} 人）`
                : `分发「${SCOPE_LABELS[scope]}」`}
          </Button>
        </div>
      </div>

      <div className="ta-dispatch-list">
        {!busy && !visible.length && !error && (
          <p className="ceiling-muted">{filtering ? "未找到符合条件的员工，请调整筛选。" : "暂无可分发员工。"}</p>
        )}
        {visible.map(person => {
          const selectable = canInviteForScope(person, scope);
          return (
            <label className="ta-dispatch-row" key={person.id} data-disabled={!selectable ? "true" : "false"}>
              <input
                type="checkbox"
                checked={selected.has(person.id)}
                disabled={busy || !selectable}
                onChange={e => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(person.id);
                  else next.delete(person.id);
                  choose(next);
                }}
              />
              <div className="ta-dispatch-person">
                <strong>
                  {person.name} <span className="ceiling-muted">· {person.employeeNo}</span>
                </strong>
                <small>
                  {person.center.label} / {person.unit.label}
                  {person.position ? ` · ${person.position}` : ""}
                </small>
              </div>
              <div className="ta-dispatch-progress">
                <StatusTag status={person.fulfillmentStatus === "completed" ? "success" : person.fulfillmentStatus === "draft" ? "warning" : "draft"}>
                  发挥度：{person.fulfillmentStatus === "completed" ? "已完成" : person.fulfillmentStatus === "draft" ? "作答中" : "未做"}
                </StatusTag>
                <StatusTag status={person.ceilingStatus === "completed" ? "info" : person.ceilingStatus === "draft" ? "warning" : "draft"}>
                  上限：{person.ceilingStatus === "completed" ? "已完成" : person.ceilingStatus === "draft" ? "作答中" : "未做"}
                </StatusTag>
                {person.combinedStatus !== "none" && (
                  <StatusTag status={person.combinedStatus === "completed" ? "success" : "warning"}>
                    综合：{person.combinedStatus === "completed" ? "已出报告" : "生成中"}
                  </StatusTag>
                )}
              </div>
              <div className="ta-dispatch-state">
                <span>
                  {person.channel === null
                    ? deliveryLabels.unverified
                    : person.status === "pending"
                      ? `待完成（${SCOPE_LABELS[person.pendingScope ?? "fulfillment"]}）`
                      : person.status === "completed"
                        ? "邀请已完成"
                        : "未分发"}
                  {person.status === "pending" && person.dueAt ? ` · 截止 ${person.dueAt}` : ""}
                </span>
                <small>{deliveryHint(person)}</small>
              </div>
            </label>
          );
        })}
      </div>
    </section>
  );
}
