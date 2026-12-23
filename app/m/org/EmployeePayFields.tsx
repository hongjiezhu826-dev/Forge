"use client";
import { useEffect, useState } from "react";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import { MobileButton } from "../../components/ui/mobile/MobilePrimitives";
import type { EmployeePay } from "../analytics/payrollData";

const format = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function EmployeePayFields({ employeeId }: { employeeId: string }) {
  const [detail, setDetail] = useState<EmployeePay>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const response = await tenantFetch("/api/mobile/employee-pay?employeeId=" + encodeURIComponent(employeeId), { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 403 ? "当前账号没有薪资档案访问权限。" : "暂时无法读取薪资档案。");
      const record: EmployeePay = await response.json();
      if (!controller.signal.aborted) setDetail(record);
    }
    void read().catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [employeeId, revision]);
  function amount(value: number | null) {
    if (value === null) return "未登记";
    return format.format(value / 100) + " " + (detail?.salaryCurrency || "CNY");
  }
  return <section className="m-org-sheet-pay"><h3>薪资档案</h3>{error ? <><p role="alert">{error}</p>
    <MobileButton size="sm" onClick={() => { setError(""); reload(r => r + 1); }}>重新加载</MobileButton></> : detail ? <dl className="m-org-sheet-fields">
      {[
        ["标准月薪", amount(detail.standardMonthlySalary)], ["固定薪资", amount(detail.fixedSalary)], ["绩效薪资", amount(detail.performanceSalary)],
        ["提成", detail.hasCommission ? "有" : "无"], ["薪资标准说明", detail.salaryStandard || "未登记"],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl> : <p role="status">正在读取薪资档案…</p>}</section>;
}
