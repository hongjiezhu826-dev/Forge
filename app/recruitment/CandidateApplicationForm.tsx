"use client";

import { ArrowRight, Check, LockKeyhole, Search } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/ui/Button";
import { FormDialog } from "../components/ui/Dialog";
import { Disclosure } from "../components/ui/Disclosure";
import { Field } from "../components/ui/Field";
import { Checkbox } from "../components/ui/SelectionControls";
import { applicationPosition } from "./applicationNextAction";
import type { RecruitmentApplication, RecruitmentCandidate, RecruitmentPosition, RecruitmentWorkspace } from "./recruitmentTypes";

type Choice = { value: string; label: string; detail: string; terms?: string };
type LinkProps = {
  workspace: RecruitmentWorkspace; positions: RecruitmentPosition[]; busy: string;
  act: (action: string, payload: Record<string, unknown>, success: string) => Promise<unknown>;
  positionId?: string; candidateId?: string;
  open?: boolean; onExitComplete?: () => void; title: string; error?: string; closeOnBackdrop?: boolean;
  onCancel: () => void; onOpenExisting?: (id: string) => void; onDirty?: () => void;
  stageLabel: (stage: string) => string; positionName: (workspace: RecruitmentWorkspace, app: RecruitmentApplication) => string;
};

function SearchPicker({ label, placeholder, options, selected, onPick, disabled, empty }: {
  label: string; placeholder: string; options: Choice[]; selected?: Choice; disabled: boolean;
  onPick: (value: string) => void; empty: string;
}) {
  const inputId = useId();
  const listId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const term = query.trim().toLowerCase();
  const matches = options.filter(item => !term || [item.label, item.detail, item.terms].filter(Boolean).join(" ").toLowerCase().includes(term));
  const expanded = open && !disabled;
  const syncPortalHost = () => {
    const anchor = anchorRef.current;
    const overlayHost = anchor?.closest<HTMLElement>("[data-accessible-overlay-host]");
    const nativeDialog = anchor?.closest<HTMLDialogElement>("dialog[open]");
    setPortalHost(overlayHost ?? nativeDialog ?? (typeof document !== "undefined" ? document.body : null));
  };
  const begin = () => {
    syncPortalHost();
    setQuery("");
    setActive(-1);
    setOpen(true);
  };
  useLayoutEffect(() => {
    if (!expanded) return;
    const updatePosition = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!rect || !menu || (rect.width === 0 && rect.height === 0)) return;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const preferUp = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(260, Math.floor(preferUp ? spaceAbove - gap : spaceBelow - gap)));
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8))}px`;
      menu.style.width = `${rect.width}px`;
      menu.style.maxHeight = `${maxHeight}px`;
      if (preferUp) {
        menu.style.top = "";
        menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
      } else {
        menu.style.bottom = "";
        menu.style.top = `${rect.bottom + gap}px`;
      }
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [expanded, matches.length]);
  function pick(option: Choice) {
    onPick(option.value);
    setOpen(false);
    setActive(-1);
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!expanded) begin();
      else if (matches[active]) pick(matches[active]);
      else if (term && matches.length === 1) pick(matches[0]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!expanded) begin();
    const index = event.key === "ArrowDown" ? Math.min(active + 1, matches.length - 1) : Math.max(0, active < 0 ? matches.length - 1 : active - 1);
    setActive(index);
    document.getElementById(listId + "-" + index)?.scrollIntoView?.({block: "nearest"});
  }
  const listbox = expanded ? <div ref={menuRef} className="rcaf-options rcaf-options--floating" onMouseDown={event => event.preventDefault()}>
    <ul id={listId} role="listbox" aria-label={label + "搜索结果"}>
      {matches.map((option, index) => <li key={option.value} id={listId + "-" + index} role="option" aria-selected={selected?.value === option.value}
        data-active={active === index || undefined} data-value={option.value}
        onMouseDown={event => event.preventDefault()} onClick={() => pick(option)}>
        <span><b>{option.label}</b>{option.detail && <small>{option.detail}</small>}</span>
        {selected?.value === option.value && <Check aria-hidden="true" size={16} />}
      </li>)}
    </ul>
    {!matches.length && <p role="status">{term ? "没有匹配结果，请更换关键词。" : empty}</p>}
  </div> : null;
  return <div className="rcaf-picker">
    <label htmlFor={inputId}>{label} <span aria-hidden="true">*</span></label>
    <div ref={anchorRef} className="rcaf-search ui-search-field"><Search aria-hidden="true" size={16} />
      <input id={inputId} aria-label={label} role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? listId : undefined} aria-required="true"
        aria-activedescendant={expanded && matches[active] ? listId + "-" + active : undefined} autoComplete="off" disabled={disabled}
        value={expanded ? query : selected?.label || ""} placeholder={placeholder} onClick={() => { if (!open) begin(); }} onFocus={begin}
        onBlur={() => setOpen(false)} onKeyDown={keyDown}
        onChange={event => { syncPortalHost(); setQuery(event.target.value); setOpen(true); setActive(-1); if (selected) onPick(""); }} />
    </div>
    {listbox && (portalHost ? createPortal(listbox, portalHost) : listbox)}
  </div>;
}

export function eligibleTalent(person: RecruitmentCandidate) {
  const review = person.profilePayload?.intakeReview;
  const needsIdentityReview = review && typeof review === "object" && "status" in review && review.status === "pending_review"
    && !("identityStatus" in review && review.identityStatus === "distinct");
  return person.status === "active" && !needsIdentityReview;
}

function talentChoice(person: RecruitmentCandidate): Choice {
  const skills = person.skills || person.profilePayload?.skills || [];
  const company = person.profilePayload?.currentCompany;
  const detail = [person.currentTitle, typeof company === "string" && company, person.location, person.phone && "尾号 " + person.phone.slice(-4)].filter(Boolean).join(" · ");
  return {value: person.id, label: person.name, detail: detail || person.email || person.id,
    terms: [person.phone, person.email, ...(Array.isArray(skills) ? skills : [])].join(" ")};
}

export function ApplicationOperator({ workspace }: { workspace: RecruitmentWorkspace }) {
  const name = workspace.people.find(person => person.username === workspace.username)?.displayName
    || workspace.currentUser?.displayName || workspace.username;
  return <Field label="经办人">
    <output className="ros-application-operator">
      <span>{name}</span>
      <LockKeyhole size={15} aria-hidden="true" />
    </output>
  </Field>;
}

function openForRecruitment(position: RecruitmentPosition) {
  return position.status === "active" && position.availableHeadcount > 0;
}
function ended(application: RecruitmentApplication) {
  return ["hired", "rejected", "withdrawn", "talent_pool"].includes(application.stage);
}

export function CandidateApplicationForm({ workspace, positions, busy, act, positionId, candidateId: fixedCandidate, open = true, onExitComplete, title, error, closeOnBackdrop, onCancel, onOpenExisting, onDirty, stageLabel, positionName }: LinkProps) {
  const formId = useId();
  const [pickedCandidate, setPickedCandidate] = useState("");
  const [pickedPosition, setPickedPosition] = useState(positionId || "");
  const [includeOther, setIncludeOther] = useState(false);
  const saving = useRef(false);
  const locked = Boolean(busy) || workspace.readOnly;
  const classifying = Boolean(fixedCandidate);
  const candidateId = fixedCandidate || pickedCandidate;
  const candidates = workspace.candidates.filter(eligibleTalent);
  const candidate = candidates.find(person => person.id === candidateId);
  const linked = workspace.applications.filter(app => candidate && app.candidateId === candidate.id);
  const linkedPositionIds = new Set(linked.map(app => applicationPosition(workspace, app)?.id));
  const available = positions.filter(position => openForRecruitment(position) || includeOther || position.id === positionId);
  const position = available.find(item => item.id === pickedPosition);
  const pair = position ? linked.filter(app => applicationPosition(workspace, app)?.id === position.id) : [];
  const existing = pair.find(app => !ended(app)) || pair[0];
  const classified = classifying && !existing && candidate?.positionCategoryIds?.includes(pickedPosition);
  const otherApplications = linked.filter(app => !pair.includes(app));
  const archivedApplications = new Set(workspace.candidateArchives.filter(archive => archive.status === "active").map(archive => archive.applicationId));
  const ongoing = otherApplications.filter(app => !ended(app) && !archivedApplications.has(app.id));
  const talentOptions = candidates.map(talentChoice);
  const selectedTalent = talentOptions.find(option => option.value === candidateId);
  const positionOptions = available.map(item => {
    const capacity = Number.isFinite(item.availableHeadcount) ? "空缺 " + item.availableHeadcount + " 人" : "空缺待确认";
    const relation = linkedPositionIds.has(item.id) ? "已有申请" : candidate?.positionCategoryIds?.includes(item.id) ? "已关联" : "";
    const detail = [item.businessUnit, item.department, item.status === "paused" && "已暂停", capacity, relation].filter(Boolean).join(" · ");
    return {value: item.id, label: item.title, detail};
  });
  const selectedPosition = positionOptions.find(option => option.value === pickedPosition);
  const originalSource = candidate?.source || "manual";
  const sourceValue = originalSource === "manual" ? "手动录入" : originalSource;
  function changeCandidate(value: string) { if (value !== candidateId) { setPickedCandidate(value); onDirty?.(); } }
  function changePosition(value: string) { if (value !== pickedPosition) { setPickedPosition(value); onDirty?.(); } }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || locked || !candidate || !position || existing || classified) return;
    const target = {candidateId: candidate.id, positionId: position.id, expectedPositionVersion: position.version};
    saving.current = true;
    try {
      if (classifying) {
        await act("set_candidate_position_link", {...target, linked: true}, "已关联岗位。");
        return;
      }
      const source = String(new FormData(event.currentTarget).get("source") || "").trim();
      await act("create_application", {
        ...target,
        ...(!positionId ? {reusePositionApplication: true} : {}),
        recruiterUsername: workspace.username, source: source === sourceValue ? originalSource : source,
      }, "已创建应聘申请。");
    } finally { saving.current = false; }
  }
  return <FormDialog open={open} onExitComplete={onExitComplete} title={title}
    className="ros-task-dialog rcaf-dialog" formClassName="rcaf-form" formId={formId} onSubmit={submit} onClose={onCancel}
    closeOnBackdrop={closeOnBackdrop} busy={Boolean(busy)} submitLabel={classifying ? "保存关联" : "保存申请"} submitDisabled={locked || !candidate || !position || Boolean(existing || classified)}>
    {error && <p role="alert" className="ros-error">{error}</p>}
    <section className="rcaf-fields">
      <SearchPicker label="选择现有人才" placeholder="搜索姓名、现职、技能或电话" options={talentOptions} selected={selectedTalent}
        onPick={changeCandidate} disabled={Boolean(fixedCandidate) || locked} empty="当前没有可关联的人才。" />
      <SearchPicker label="岗位" placeholder="搜索岗位、中心或部门" options={positionOptions} selected={selectedPosition}
        onPick={changePosition} disabled={Boolean(positionId) || locked} empty="暂无符合条件的岗位。" />
      {!positionId && positions.some(item => !openForRecruitment(item)) &&
        <Checkbox label="包含暂停或暂无空缺的岗位" checked={includeOther} disabled={locked} onCheckedChange={checked => {
          const include = checked;
          setIncludeOther(include);
          if (!include && position && !openForRecruitment(position)) changePosition("");
        }} />}
      {available.length === 0 && <p className="rcaf-note">{positions.length ? "当前没有已启用且有空缺的岗位。" : "暂无可关联岗位，请联系岗位维护人核对。"}</p>}
      {otherApplications.length > 0 && <Disclosure key={candidateId} className="rcaf-history"
        label={`已有岗位申请 ${otherApplications.length} 份，${ongoing.length} 份进行中`}>
        <ul>{otherApplications.map(app => {
          const title = positionName(workspace, app);
          return <li key={app.id}><span><b>{title}</b><small>{stageLabel(app.stage)}</small></span>
            {onOpenExisting && <Button variant="quiet" size="small" disabled={Boolean(busy)} aria-label={`查看${title}的申请`} onClick={() => onOpenExisting(app.id)}>查看申请</Button>}
          </li>;
        })}</ul>
      </Disclosure>}
      {classifying ? <p className="rcaf-note">关联岗位仅用于人才库分类，不会自动进入简历筛选。</p> : <>
        {position?.status === "paused" && <p className="rcaf-note">岗位已暂停，启用后可安排面试。</p>}
        {position && position.availableHeadcount === 0 && <p className="rcaf-note">岗位暂无空缺，入职前需补充编制。</p>}
        <div className="rcaf-metadata">
          <ApplicationOperator workspace={workspace} />
          <Field label="来源"><input key={candidateId} name="source" defaultValue={sourceValue} disabled={locked} onChange={onDirty} /></Field>
        </div>
        <section className="rcaf-review" aria-label="关联摘要" aria-live="polite">
          <div><small>候选人</small><strong>{selectedTalent?.label || "尚未选择"}</strong>{selectedTalent && <span>{selectedTalent.detail}</span>}</div>
          <ArrowRight aria-hidden="true" size={16} />
          <div><small>应聘岗位</small><strong>{selectedPosition?.label || "尚未选择"}</strong>{selectedPosition && <span>{selectedPosition.detail}</span>}</div>
        </section>
      </>}
      {classified && <p className="rcaf-note" role="status">已关联此岗位。</p>}
      {existing && <div className="rcaf-existing" role="status"><span>
        {existing.stage === "hired" ? "该人才已通过此岗位入职。" : ended(existing) ? "该人才已有此岗位的已结束申请。" : "该人才已有此岗位的进行中申请。"}{stageLabel(existing.stage)}
      </span>{onOpenExisting && <Button size="small" disabled={Boolean(busy)} onClick={() => onOpenExisting(existing.id)}>查看原申请</Button>}</div>}
    </section>
  </FormDialog>;
}
