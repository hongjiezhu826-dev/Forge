"use client";
import { useSyncExternalStore } from "react";

export type TalentView =
  | "overview"
  | "internal"
  | "external"
  | "actions"
  | "grid"
  | "skills"
  | "setup";
export const mapTabs = [
  { id: "internal", label: "继任梯队" },
  { id: "external", label: "外部寻访地图" },
  { id: "grid", label: "九宫格盘点" },
  { id: "skills", label: "技能图谱" },
  { id: "actions", label: "我的行动" },
] as const;
export type MapTab = typeof mapTabs[number]["id"];

export function currentMapTab(query: URLSearchParams): MapTab {
  const view = query.get("view");
  if (view === "actions" || view === "grid" || view === "skills") return view;
  if (view === "external" || query.get("tab") === "external") return "external";
  if (view === "internal" || query.get("tab") === "internal") return "internal";
  // Before succession became the landing page, scoped sourcing bookmarks had no tab marker.
  const legacySourcing = ["focus","center","department","organizationPosition","benchmark","channel","leadState","sourceDetail","layout","q","open","page"];
  return legacySourcing.some(key => query.has(key)) || query.get("entry") === "company" ? "external" : "internal";
}
export type RecordTarget = {
  period?: string;
  employeeId?: string;
  periodId?: string;
  companyId?: string;
  leadId?: string;
  positionId?: string;
  entry?: "company" | "lead" | "nomination" | "evidence" | "development" | "willingness";
  source?: string;
};
export type OpenRecord = (
  view: TalentView,
  roleId?: string,
  target?: RecordTarget,
) => void;

const changeEvent = "forge-talent-map-location";
const listen = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  window.addEventListener(changeEvent, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(changeEvent, notify);
  };
};
const currentSearch = () => window.location.search.slice(1);
export function useMapLocation(initialSearch = "") {
  return new URLSearchParams(
    useSyncExternalStore(listen, currentSearch, () => initialSearch),
  );
}

export function useMapDisclosure(key: string): [boolean, () => void] {
  const keys = (useMapLocation().get("open") || "").split(",").filter(Boolean);
  const expanded = keys.includes(key);
  return [
    expanded,
    () =>
      updateMapLocation(
        {
          open: (expanded
            ? keys.filter((k) => k !== key)
            : [...keys, key]
          ).join(","),
        },
        true,
      ),
  ];
}

export function updateMapLocation(
  fields: Record<string, string | undefined>,
  replace = false,
) {
  const query = new URLSearchParams(window.location.search);
  const prior = currentMapTab(query);
  for (const [key, value] of Object.entries(fields)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  if (!query.has("view") && !query.has("tab") && prior === "internal" && currentMapTab(query) === "external") query.set("tab","internal");
  writeMapQuery(query, replace);
}

export function selectMapItem(key: "skill" | "gridEmployee" | "gridCell" | "actionId" | "sourceDetail" | "entry" | "reviewPeriod", value: string) {
  const query=new URLSearchParams(window.location.search);
  if(!value && window.history.state?.talentMapItem===key){window.history.back();return;}
  const replace=query.has(key);
  if(value)query.set(key,value);else query.delete(key);
  writeMapQuery(query,replace,{talentMapItem:key});
}

function mapTabQuery(tab: MapTab, previous: URLSearchParams) {
  const next = new URLSearchParams();
  if (tab !== "internal") next.set("view", tab);
  const fields = tab === "grid" || tab === "skills" || tab === "actions" ? ["period", "periodId", "analysisQ", "analysisDept"]
    : ["center", "department", "q", "organizationPosition", "layout"];
  if (tab === "internal") fields.push("period");
  for (const key of fields) {
    const value = previous.get(key);
    if (value) next.set(key, value);
  }
  const focus = previous.get("recordRoleId") || previous.get("roleId") || previous.get("focus");
  if (focus) next.set("focus", focus);
  if (tab === "internal" && next.size) next.set("tab", "internal");
  return next;
}

export function mapTabHref(tab: MapTab, query: URLSearchParams) {
  const search = mapTabQuery(tab, query).toString();
  return "/talent-map" + (search ? "?" + search : "");
}

export function selectMapTab(tab: MapTab, fields:Record<string,string> = {}) {
  const query = mapTabQuery(tab, new URLSearchParams(window.location.search));
  for (const [key,value] of Object.entries(fields)) {
    if(value) query.set(key,value); else query.delete(key);
  }
  if(tab === "internal" && query.size) query.set("tab","internal");
  writeMapQuery(query);
}

function writeMapQuery(query: URLSearchParams, replace = false, state: Record<string,unknown> | null = null) {
  const url = new URL(window.location.href);
  url.search = query.toString();
  if (url.href === window.location.href) return;
  if (replace) window.history.replaceState(window.history.state, "", url);
  else window.history.pushState(state, "", url);
  window.dispatchEvent(new Event(changeEvent));
}

const recordKeys = ["roleId","employeeId","periodId","period","companyId","leadId","positionId","entry","source"] as const;
const panelKey=(key:string)=>"record"+key[0].toUpperCase()+key.slice(1);

export function mapRecord(query: URLSearchParams) {
  const type=query.get("panel") || query.get("view");
  if(type!=="internal" && type!=="external" && type!=="setup") return null;
  if(!query.has("panel") && type!=="setup" && !query.get("roleId") && !query.get("employeeId")) return null;
  if(!query.has("panel") && type==="external" && !["companyId","leadId","entry"].some(key=>query.has(key))) return null;
  const record = new URLSearchParams({view:type});
  for(const key of recordKeys){
    const value=query.get(query.has("panel")?panelKey(key):key);
    if(value) record.set(key,value);
  }
  return record;
}
export function closeMapRecord() {
  const current=new URLSearchParams(window.location.search);
  if(current.has("panel") && window.history.state?.talentMapPanel){ window.history.back(); return; }
  if(current.has("panel")){
    current.delete("panel"); for(const key of recordKeys) current.delete(panelKey(key));
  }else{
    const tab = currentMapTab(current);
    const role=current.get("roleId");
    if(role)current.set("focus",role);
    current.delete("view"); for(const key of recordKeys) if(key!=="period")current.delete(key);
    if(tab === "external") current.set("view","external");
    else if(tab === "internal" && current.size) current.set("tab","internal");
    current.delete("from");current.delete("archiveQ");current.delete("archivePage");
  }
  writeMapQuery(current,true);
}

export const openRecord: OpenRecord = (view, roleId, target = {}) => {
  if(view==="internal" || view==="external" || view==="setup"){
    const query=new URLSearchParams(window.location.search);
    if (query.get("entry")==="new-action") {query.delete("entry");writeMapQuery(query,true);}
    const current=mapRecord(query);
    if(current && !query.has("panel")){
      // A bookmark to a record is already a full-page destination.
      updateMapLocation({view,roleId,...Object.fromEntries(recordKeys.filter(key=>key!=="roleId").map(key=>[key,""])),...target});
      return;
    }
    query.set("panel",view);
    const fields:Record<string,string|undefined>={roleId,...target};
    for(const key of recordKeys){
      const value=fields[key];
      if(value)query.set(panelKey(key),value);else query.delete(panelKey(key));
    }
    writeMapQuery(query,Boolean(current),{talentMapPanel:true});
    return;
  }
  const fields: Record<string, string | undefined> = {
    view: view === "overview" ? (currentMapTab(new URLSearchParams(window.location.search)) === "external" ? "external" : "") : view,
    roleId,
    employeeId: "",
    periodId: "",
    companyId: "",
    leadId: "",
    positionId: "",
    entry: "",
    source: "",
    from: "",
    archiveQ: "",
    archivePage: "",
    ...target,
  };
  if (view === "grid" || view === "skills") fields.tab = "internal";
  if (roleId) fields.focus = roleId;
  updateMapLocation(fields);
};
