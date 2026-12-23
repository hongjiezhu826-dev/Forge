"use client";

import { CardButton } from "../components/ui/CardButton";
import { Check, ChevronDown, ChevronRight, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { Button } from "../components/ui/Button";
import { QualificationCenterMark, qualificationCenterStyle } from "./QualificationStandardLabels";
import type { QualificationStandard } from "./types";

const smallQuery="(max-width: 760px)";
function subscribeWidth(notify:()=>void) {
  const media=window.matchMedia?.(smallQuery);
  media?.addEventListener("change",notify);
  return ()=>media?.removeEventListener("change",notify);
}
function smallViewport(){return window.matchMedia?.(smallQuery).matches ?? false;}
const serverViewport=()=>false;

export function useNarrowQualificationLayout() {
  return useSyncExternalStore(subscribeWidth,smallViewport,serverViewport);
}

export function QualificationDirectoryPanel({children,initialMobileCollapsed=false,selectedId,selectedLabel}:{children:ReactNode;initialMobileCollapsed?:boolean;selectedId?:string;selectedLabel?:string}) {
  const small=useNarrowQualificationLayout();
  const [desktopCollapsed,setDesktopCollapsed]=useState(false);
  const [mobileChoice,setMobileChoice]=useState<{id?:string;collapsed:boolean}>({collapsed:initialMobileCollapsed});
  const collapsed=small ? mobileChoice.id===selectedId ? mobileChoice.collapsed : Boolean(selectedId) : desktopCollapsed;
  const aside=useRef<HTMLElement>(null),choosing=useRef(false),previousId=useRef(selectedId),contentId=useId();
  useLayoutEffect(()=>{
    if(small && choosing.current && previousId.current!==selectedId){
      if(selectedId){
        const title=aside.current?.closest(".q-standard-master-detail")?.querySelector<HTMLElement>("[data-qualification-standard-heading]");
        title?.focus({preventScroll:true});
        title?.scrollIntoView?.({block:"nearest",behavior:"instant"});
      }
      else aside.current?.querySelector<HTMLInputElement>("input")?.focus({preventScroll:true});
    }
    choosing.current=false;
    previousId.current=selectedId;
  },[small,selectedId]);
  function toggle() {
    if(!small){setDesktopCollapsed(!collapsed);return;}
    setMobileChoice({id:selectedId,collapsed:!collapsed});
    if(collapsed)window.requestAnimationFrame(()=>{
      const active=aside.current?.querySelector<HTMLElement>('[aria-current="page"],[aria-pressed="true"]') || aside.current?.querySelector<HTMLInputElement>("input");
      active?.focus({preventScroll:true});
    });
  }
  const label = collapsed ? "展开岗位目录" : "收起岗位目录";
  return <aside ref={aside} className="q-standard-directory" data-collapsed={collapsed}>
    <Button aria-controls={contentId} aria-expanded={!collapsed} aria-label={label} className="q-directory-toggle" icon={collapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>} onClick={toggle} title={label} variant="quiet">
      {small && collapsed ? <><b>岗位目录</b>{selectedLabel && <small>{selectedLabel}</small>}</> : !collapsed && "收起目录"}
    </Button>
    <div id={contentId} hidden={collapsed} onClickCapture={event=>{
      const position=(event.target as Element).closest(".q-standard-filter-positions button");
      choosing.current=Boolean(position);
      if(small && position?.getAttribute("aria-current")==="page"){
        setMobileChoice({id:selectedId,collapsed:true});
        window.requestAnimationFrame(()=>aside.current?.closest(".q-standard-master-detail")?.querySelector<HTMLElement>("[data-qualification-standard-heading]")?.focus({preventScroll:true}));
      }
    }}>{children}</div>
  </aside>;
}

type StandardCenter = { center: string; departments: { department: string; standards: QualificationStandard[] }[] };

export function QualificationStandardTree({ groups, collapsedCenters, collapsedDepartments, selectedId, onToggleCenter, onToggleDepartment, onSelect }: {
  groups: StandardCenter[];
  collapsedCenters: Set<string>;
  collapsedDepartments: Set<string>;
  selectedId?: string;
  onToggleCenter: (center: string) => void;
  onToggleDepartment: (key: string) => void;
  onSelect: (standard: QualificationStandard) => void;
}) {
  return <div className="q-standard-filter-tree q-standard-org-tree">
    {groups.map(({ center, departments }) => {
      const style = qualificationCenterStyle(center);
      const expanded = !collapsedCenters.has(center);
      const count = departments.reduce((total, department) => total + department.standards.length, 0);
      const Chevron = expanded ? ChevronDown : ChevronRight;
      return <section data-org-tone={style.tone} key={center}>
        <CardButton aria-expanded={expanded} className="q-standard-filter-center" onClick={() => onToggleCenter(center)} type="button">
          <span><Chevron aria-hidden="true" size={14} /><QualificationCenterMark icon={style.icon} /><b>{center}</b></span>
          <small className="q-org-count">{count}</small>
        </CardButton>
        {expanded && <div>{departments.map(({ department, standards }) => {
          const key = `${center}\u0000${department}`;
          const open = !collapsedDepartments.has(key);
          const DepartmentChevron = open ? ChevronDown : ChevronRight;
          return <section key={key}>
            <CardButton aria-expanded={open} className="q-standard-filter-department" onClick={() => onToggleDepartment(key)} type="button">
              <span><DepartmentChevron aria-hidden="true" size={14} /><b>{department}</b></span>
              <small className="q-org-count">{standards.length}</small>
            </CardButton>
            {open && <div className="q-standard-filter-positions">{standards.map(standard => {
              const selected = standard.id === selectedId;
              return <CardButton aria-current={selected ? "page" : undefined} className={selected ? "is-active" : undefined} key={standard.id} onClick={() => onSelect(standard)} type="button">
                <span><b>{standard.position}</b><small>
                  {standard.status === "published" ? "已发布" : standard.status === "draft" ? "草稿" : "历史版本"} · {standard.levels.slice(0,4).map(level => level.level).join(" / ") || "待配置等级"}
                  {standard.levels.length > 4 && " 等 " + standard.levels.length + " 级"}
                </small></span>
                <em>{selected && <Check aria-hidden="true" size={14} />}{standard.version}</em>
              </CardButton>;
            })}</div>}
          </section>;
        })}</div>}
      </section>;
    })}
    {!groups.length && <p className="q-criteria-empty">没有符合当前筛选的岗位。</p>}
  </div>;
}
