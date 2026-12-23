import type { NineBoxAssessment } from "../../db/talentMap/nineBox";

export const nineBoxAxis = {
  x: "performance",
  y: "potential",
  horizontal: "工作表现",
  vertical: "潜能发挥度",
} as const;

export type NineBoxGrades = Pick<NineBoxAssessment, "performance" | "potential">;
export type NineBoxMember = {
  id: string;
  name: string;
  assessment: (NineBoxGrades & { version: number }) | null;
};
export const levels = { 1: "低", 2: "中", 3: "高" };
export const columns = [1, 2, 3] as const;
export type Level = typeof columns[number];

const cellNames = ["潜能待放","成长之星","核心明星","表现待提升","中坚骨干","表现标杆","风险观察","稳定贡献","资深专家"];
const tones = ["steady","growth","star","improve","steady","growth","risk","steady","steady"];

export const nineBoxCells = ([3, 2, 1] as const).flatMap(y => columns.map(x => {
  const index = (3 - y) * 3 + x - 1;
  return {
    x, y, key: x + ":" + y, title: cellNames[index], tone: tones[index],
    label: nineBoxAxis.vertical + levels[y] + "、" + nineBoxAxis.horizontal + levels[x],
    subtitle: nineBoxAxis.horizontal + levels[x] + " · " + nineBoxAxis.vertical + levels[y],
  };
}));
export const unassessedTarget = {
  x: null,
  y: null,
  key: "unassessed",
  title: "待评估",
  label: "待评估",
} as const;
export type NineBoxCell = typeof nineBoxCells[number];
export type NineBoxDropTarget = NineBoxCell | typeof unassessedTarget;

export function cellOf(assessment: NineBoxGrades | null) {
  return assessment?.performance && assessment.potential
    ? assessment.performance + ":" + assessment.potential
    : "unassessed";
}
