"use client";

import { Button, IconButton } from "../components/ui/Button";
import { Plus, Trash2 } from "lucide-react";

import {
  CONTRIBUTION_DIMENSIONS,
  groupQualificationCriteria,
  type QualificationCapabilityGroup,
} from "./standardCriteria";
import type { Requirement } from "./types";

function draftId(level: string, suffix: string) {
  return `DRAFT-${level}-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function QualificationCriteriaEditor({
  level,
  onChange,
  requirements,
}: {
  level: string;
  onChange: (requirements: Requirement[]) => void;
  requirements: Requirement[];
}) {
  const grouped = groupQualificationCriteria({ requirements });

  function update(id: string, patch: Partial<Requirement>) {
    onChange(requirements.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function remove(id: string) {
    onChange(requirements.filter((item) => item.id !== id));
  }

  function updateCapabilityGroup(group: QualificationCapabilityGroup, patch: Pick<Requirement, "groupCode" | "dimension">) {
    const elementIds = new Set(group.elements.map((item) => item.id));
    onChange(requirements.map((item) => elementIds.has(item.id)
      ? { ...item, ...patch }
      : item));
  }

  function appendCapability(groupCode: string, dimension: string, draftGroupId?: string) {
    const index = grouped.capabilities.reduce((sum, group) => sum + group.elements.length, 0) + 1;
    onChange([...requirements, {
      id: draftId(level, `CAP-${index}`),
      ...(draftGroupId ? { draftGroupId } : {}),
      category: "key-capability",
      groupCode,
      dimension,
      code: "",
      name: "",
      description: "",
    }]);
  }

  function addCapabilityGroup() {
    appendCapability("", "", draftId(level, "CAP-GROUP"));
  }

  function addCapabilityElement(group: QualificationCapabilityGroup) {
    appendCapability(group.groupCode, group.dimension, group.draftGroupId);
  }

  function removeCapabilityGroup(group: QualificationCapabilityGroup) {
    const elementIds = new Set(group.elements.map((item) => item.id));
    onChange(requirements.filter((item) => !elementIds.has(item.id)));
  }

  function addContribution(dimension: typeof CONTRIBUTION_DIMENSIONS[number]) {
    const list = dimension === "案例经验要求"
      ? grouped.contributions.caseExperience
      : grouped.contributions.organizationFeedback;
    const groupCode = dimension === "案例经验要求" ? "KC-CASE" : "KC-ORG";
    onChange([...requirements, {
      id: draftId(level, groupCode),
      category: "key-contribution",
      groupCode,
      dimension,
      code: `${level}-${groupCode}-${String(list.length + 1).padStart(2, "0")}`,
      description: "",
    }]);
  }

  return <div className="q-criteria-editor">
    <section className="q-criteria-section">
      <header><span>01</span><div><h4>关键差异</h4></div></header>
      <div className="q-criteria-differences">{grouped.differences.map((item) => <article key={item.id}>
        <label><span>{item.dimension}</span><textarea aria-label={`${level} ${item.dimension}`} onChange={(event) => update(item.id, { description: event.target.value })} placeholder={item.dimension === "价值定位差异" ? "相对上一等级新增承担的责任与决策边界" : "本等级新增形成的关键产出与结果标准"} rows={3} value={item.description} /></label>
        <label><span>条目编码</span><input aria-label={`${level} ${item.dimension}编码`} onChange={(event) => update(item.id, { code: event.target.value })} value={item.code ?? ""} /></label>
      </article>)}</div>
    </section>

    <section className="q-criteria-section">
      <header><span>02</span><div><h4>关键能力</h4></div><Button variant="secondary" className="q-secondary-button" onClick={addCapabilityGroup} type="button"><Plus size={14} /> 新增一级能力</Button></header>
      <div className="q-capability-groups">{grouped.capabilities.map((group, groupIndex) => <article key={group.elements[0]?.id ?? `${level}-capability-${groupIndex}`}>
        <header>
          <label><span>一级能力编码</span><input aria-label={`${level} 一级能力编码 ${groupIndex + 1}`} onChange={(event) => updateCapabilityGroup(group, { groupCode: event.target.value, dimension: group.dimension })} placeholder="例如 AA-DOC-01" value={group.groupCode} /></label>
          <label><span>一级能力维度</span><input aria-label={`${level} 一级能力维度 ${groupIndex + 1}`} onChange={(event) => updateCapabilityGroup(group, { groupCode: group.groupCode, dimension: event.target.value })} placeholder="例如 单据与资料质量" value={group.dimension} /></label>
          <div className="q-capability-group-actions">
            <Button variant="secondary" className="q-secondary-button" onClick={() => addCapabilityElement(group)} type="button"><Plus size={13} /> 新增要素</Button>
            <IconButton tooltip={false} tone="danger" label={`删除${level}一级能力${groupIndex + 1}`} className="q-icon-danger q-capability-group-delete" onClick={() => removeCapabilityGroup(group)} type="button"><Trash2 size={14} /></IconButton>
          </div>
        </header>
        <div className="q-capability-elements">{group.elements.map((item, elementIndex) => <div key={item.id}>
          <label><span>二级要素编码</span><input aria-label={`${level} 二级要素编码 ${groupIndex + 1}-${elementIndex + 1}`} className="q-criteria-equal-field" onChange={(event) => update(item.id, { code: event.target.value })} placeholder="例如 AA-DOC-01-A" value={item.code ?? ""} /></label>
          <label><span>二级能力名称</span><input aria-label={`${level} 二级能力名称 ${groupIndex + 1}-${elementIndex + 1}`} className="q-criteria-equal-field" onChange={(event) => update(item.id, { name: event.target.value })} placeholder="例如 原始单据完整性核验" value={item.name ?? ""} /></label>
          <label><span>二级能力要素</span><textarea aria-label={`${level} 二级能力要素 ${groupIndex + 1}-${elementIndex + 1}`} className="q-criteria-equal-field" onChange={(event) => update(item.id, { description: event.target.value })} placeholder="填写可观察、可核验的能力行为或结果" rows={2} value={item.description} /></label>
          <IconButton tooltip={false} tone="danger" label={`删除${level}二级能力要素${groupIndex + 1}-${elementIndex + 1}`} className="q-icon-danger" disabled={group.elements.length === 1} onClick={() => remove(item.id)} type="button"><Trash2 size={14} /></IconButton>
        </div>)}</div>
      </article>)}</div>
    </section>

    <section className="q-criteria-section">
      <header><span>03</span><div><h4>关键贡献</h4></div></header>
      <div className="q-contribution-groups">{CONTRIBUTION_DIMENSIONS.map((dimension) => {
        const items = dimension === "案例经验要求" ? grouped.contributions.caseExperience : grouped.contributions.organizationFeedback;
        return <article key={dimension}><header><h5>{dimension}</h5><Button variant="secondary" className="q-secondary-button" onClick={() => addContribution(dimension)} type="button"><Plus size={13} /> 新增要求</Button></header>
          {items.length ? <div>{items.map((item, index) => <div key={item.id}>
            <label><span>条目编码</span><input aria-label={`${level} ${dimension}编码 ${index + 1}`} className="q-criteria-equal-field" onChange={(event) => update(item.id, { code: event.target.value })} value={item.code ?? ""} /></label>
            <label><span>{dimension}</span><textarea aria-label={`${level} ${dimension} ${index + 1}`} className="q-criteria-equal-field" onChange={(event) => update(item.id, { description: event.target.value })} rows={2} value={item.description} /></label>
            <IconButton tooltip={false} tone="danger" label={`删除${level}${dimension}${index + 1}`} className="q-icon-danger" onClick={() => remove(item.id)} type="button"><Trash2 size={14} /></IconButton>
          </div>)}</div> : <p className="q-criteria-empty">暂无要求</p>}
        </article>;
      })}</div>
    </section>
  </div>;
}
