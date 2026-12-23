"use client";

import { Check, Search } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { QualificationEmployee } from "./types";
import "./qualification-person-picker.css";

type QualificationPersonOption = {
  value: string;
  label: string;
  detail?: string;
  terms?: string[];
};

export function qualificationEmployeeOptions(employees: readonly QualificationEmployee[]): QualificationPersonOption[] {
  return employees.map(employee => ({
    value: employee.id,
    label: employee.name,
    detail: [employee.employeeNo || employee.employeeRecordId || employee.id, employee.centerName, employee.department, employee.position]
      .filter(Boolean).join(" · "),
  }));
}

export function QualificationPersonPicker({ disabled, label, onValueChange, options, placeholder, required, value }: {
  disabled?: boolean;
  label: string;
  onValueChange: (value: string) => void;
  options: QualificationPersonOption[];
  placeholder: string;
  required?: boolean;
  value: string;
}) {
  const inputId = useId();
  const listId = `${inputId}-options`;
  const picker = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const dialog = anchor?.closest<HTMLElement>(".ui-dialog");
  const expanded = Boolean(dialog) && !disabled;
  const selected = options.find(option => option.value === value);
  const selectedText = [selected?.label, selected?.detail].filter(Boolean).join(" · ");
  const words = (expanded ? query ?? "" : "").trim().toLocaleLowerCase("zh-CN").split(/\s+/u).filter(Boolean);
  const matches = words.length ? options.filter(option => {
    const terms = [option.label, option.detail, ...(option.terms ?? [])].join(" ").toLocaleLowerCase("zh-CN");
    return words.every(word => terms.includes(word));
  }) : options;
  const activeId = expanded && matches[active] ? `${listId}-${active}` : undefined;

  useEffect(() => {
    if (!expanded) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !picker.current?.contains(event.target) && !results.current?.contains(event.target)) {
        setAnchor(null);
      }
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, [expanded]);

  useLayoutEffect(() => {
    const popup = results.current;
    if (!expanded || !anchor || !dialog || !popup) return;
    const scrollport = anchor.closest<HTMLElement>(".ui-overlay-body");
    const gap = 4;
    const update = () => {
      if (!dialog.offsetWidth) return;
      const bounds = dialog.getBoundingClientRect();
      const inputBounds = anchor.getBoundingClientRect();
      const visible = scrollport?.getBoundingClientRect();
      if (visible && (inputBounds.bottom <= visible.top || inputBounds.top >= visible.bottom)) {
        setAnchor(null);
        return;
      }
      // Measure relative to the dialog, including while its entry transform is active.
      const scale = bounds.width / dialog.offsetWidth;
      const top = (inputBounds.top - bounds.top) / scale - dialog.clientTop;
      const left = (inputBounds.left - bounds.left) / scale - dialog.clientLeft;
      const above = top - gap * 2;
      const below = dialog.clientHeight - top - anchor.offsetHeight - gap * 2;
      popup.style.left = `${left}px`;
      popup.style.width = `${anchor.offsetWidth}px`;
      const opensAbove = below < popup.scrollHeight && above > below;
      popup.dataset.side = opensAbove ? "top" : "bottom";
      popup.style.top = `${opensAbove ? top - gap : top + anchor.offsetHeight + gap}px`;
      popup.style.setProperty("--q-person-picker-space", `${opensAbove ? above : below}px`);
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(anchor);
    observer?.observe(dialog);
    scrollport?.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      scrollport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [anchor, dialog, expanded]);

  useLayoutEffect(() => {
    const popup = results.current;
    const option = activeId && document.getElementById(activeId);
    if (!popup || !option) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < popup.scrollTop) popup.scrollTop = top;
    else if (bottom > popup.scrollTop + popup.clientHeight) popup.scrollTop = bottom - popup.clientHeight;
  }, [activeId]);

  function begin(input: HTMLInputElement) {
    setQuery(null);
    setActive(-1);
    setAnchor(input);
    input.select();
  }

  function pick(option: QualificationPersonOption) {
    setAnchor(null);
    if (option.value !== value) onValueChange(option.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && expanded) {
      event.stopPropagation();
      if (!event.nativeEvent.isComposing) {
        event.preventDefault();
        setAnchor(null);
      }
      return;
    }
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!expanded) begin(event.currentTarget);
      else if (matches[active]) pick(matches[active]);
      else if (words.length && matches.length === 1) pick(matches[0]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!expanded) begin(event.currentTarget);
    if (!matches.length) return;
    const index = expanded ? active : -1;
    setActive(event.key === "ArrowDown" ? Math.min(index + 1, matches.length - 1) : index < 0 ? matches.length - 1 : Math.max(0, index - 1));
  }

  return <div className="q-person-picker" ref={picker} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget) && !results.current?.contains(event.relatedTarget)) setAnchor(null);
  }}>
    <label htmlFor={inputId}>{label}</label>
    <div className="q-person-picker__control">
      <Search aria-hidden="true" size={16} />
      <input id={inputId} className="ui-field__control q-person-picker__input" role="combobox" type="text"
        aria-activedescendant={activeId} aria-autocomplete="list" aria-controls={expanded ? listId : undefined}
        aria-expanded={expanded} aria-required={required} autoComplete="off" disabled={disabled} placeholder={placeholder}
        required={required && (!selected || !expanded)} spellCheck={false} title={expanded ? undefined : selectedText || undefined}
        value={expanded && query !== null ? query : selectedText}
        ref={input => { input?.setCustomValidity(required && !selected ? "请从搜索结果中选择一项。" : ""); }}
        onFocus={event => begin(event.currentTarget)} onClick={event => {
          if (!expanded) begin(event.currentTarget);
          else if (query === null) event.currentTarget.select();
        }} onKeyDown={handleKeyDown} onChange={event => {
          setQuery(event.currentTarget.value);
          setActive(-1);
          setAnchor(event.currentTarget);
          if (results.current) results.current.scrollTop = 0;
        }} />
    </div>
    {expanded && dialog && createPortal(<div className="q-person-picker__results" ref={results}>
      <ul id={listId} role="listbox" aria-label={`${label}搜索结果`}>
        {matches.map((option, index) => <li key={option.value} id={`${listId}-${index}`} role="option"
          aria-selected={value === option.value} data-active={active === index || undefined}
          onMouseDown={event => event.preventDefault()} onClick={() => pick(option)}>
          <span><b>{option.label}</b>{option.detail && <small>{option.detail}</small>}</span>
          {value === option.value && <Check aria-hidden="true" size={16} />}
        </li>)}
      </ul>
      {!matches.length && <p role="status">{options.length ? "没有匹配的人选。" : "暂无可选人员。"}</p>}
    </div>, dialog)}
  </div>;
}
