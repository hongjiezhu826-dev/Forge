"use client";

import type { Overview } from "../../db/talentMap/overview";
import { RoleSkillsWorkspace } from "./RoleSkillsWorkspace";
import "./analysis-review.css";

export function TalentAnalysisWorkspace({data, query, onChange, onRoleDeleted}: {
  data: Overview; query: URLSearchParams; onChange: () => void; onRoleDeleted: (id: string) => void;
}) {
  return <RoleSkillsWorkspace data={data} query={query} onChange={onChange} onRoleDeleted={onRoleDeleted}/>;
}
