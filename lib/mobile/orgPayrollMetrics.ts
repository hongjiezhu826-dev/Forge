import { resolveCompensationSalary } from "../compensation/salaryBasis";
import type { DrumSeriesItem } from "../../app/components/ui/mobile/DrumBalanceCard";

export type PayrollRow = {
  hireDate: string;
  centerName: string;
  currentSalary?: number | null;
  fixedSalary?: number | null;
  performanceSalary?: number | null;
  salaryCurrency?: string;
};

export type PayrollPeriod = {
  series: DrumSeriesItem;
  headcount: number;
  recorded: number;
  centers: { name: string; count: number; value: number }[];
};

export function buildMonthlyPayroll(rows: readonly PayrollRow[], canReadSalary: boolean, now = new Date()) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(now);
  const [year, month] = today.split("-").map(Number);
  const employees = rows.map(row => ({
    hireDate: row.hireDate, centerName: row.centerName,
    amount: canReadSalary && row.salaryCurrency === "CNY" ? resolveCompensationSalary({
      currentSalaryCents: row.currentSalary ?? null, fixedSalaryCents: row.fixedSalary, performanceSalaryCents: row.performanceSalary,
    }).amountCents : null,
  }));
  const salary = employees.some(row => row.amount !== null);
  // Three completed months, each with its own preceding eleven months.
  const periods: PayrollPeriod[] = [-3, -2, -1].map(offset => {
    const monthKey = (delta: number) => new Date(Date.UTC(year, month - 1 + offset + delta, 1)).toISOString().slice(0, 7);
    const included = (ym: string) => employees.filter(row => row.hireDate && row.hireDate.slice(0, 7) <= ym);
    const points = Array.from({ length: 12 }, (_, index) => {
      const label = monthKey(index - 11);
      const people = included(label);
      return { label, value: salary ? people.reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100 : people.length };
    });
    const ym = monthKey(0);
    const people = included(ym);
    const centers = new Map<string, { name: string; count: number; value: number }>();
    for (const row of people) {
      const name = row.centerName || "未分配中心";
      const center = centers.get(name) ?? { name, count: 0, value: 0 };
      center.count++;
      center.value += salary ? (row.amount ?? 0) : 1;
      centers.set(name, center);
    }
    const delta = points[11].value - points[10].value;
    const pct = points[10].value ? delta / points[10].value * 100 : null;
    const deltaText = pct === null ? "—" : `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`;
    const deltaDetail = "环比 " + (delta > 0 ? "+" : delta < 0 ? "−" : "") + (salary
      ? new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(Math.abs(delta))
      : Math.abs(delta) + " 人");
    return {
      headcount: people.length,
      recorded: salary ? people.filter(row => row.amount !== null).length : 0,
      centers: [...centers.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "zh-CN"))
        .map(center => ({ ...center, value: salary ? center.value / 100 : center.value })),
      series: {
        id: ym, label: Number(ym.slice(5)) + " 月", prefix: salary ? "¥" : "", suffix: salary ? "" : " 人",
        decimals: salary ? 2 : 0, points, deltaText, deltaDetail, deltaTone: pct === null ? "neutral" : delta < 0 ? "warning" : "positive",
        footnote: ym + (salary ? " · 档案标准" : " · 在岗人数"),
      },
    };
  });
  return { salary, periods, missingHireDate: rows.filter(row => !row.hireDate).length };
}
