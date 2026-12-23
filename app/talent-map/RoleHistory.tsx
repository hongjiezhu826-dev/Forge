"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { useEffect, useState } from "react";
import type { RoleHistoryData } from "../../db/talentMap/history";
import { History } from "lucide-react";
import { Button } from "../components/ui/Button";
import { MapRecordDialog } from "./MapRecordDialog";
import { mapFetch, message } from "./client";
import { RoleSetupPicker } from "./RoleSetupPicker";
const readiness = {
  ready: "可立即接任",
  developing: "培养后复核",
  pending: "待确认"
};
const willingness: Record<string, string> = {
  yes: "愿意",
  no: "暂不愿意",
  pending: "待核实"
};
function HistoryBody({ initialRoleId }: { initialRoleId: string }) {
  const [roleId, setRole] = useState(initialRoleId),
    [periodId, setPeriod] = useState("");
  const [picker, setPicker] = useState<"roles" | "periods" | null>(null);
  const [data, setData] = useState<(RoleHistoryData & {
      queryRole: string;
      queryPeriod: string;
    }) | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    mapFetch<RoleHistoryData>("/api/talent-map/history?" + new URLSearchParams({
      roleId,
      periodId
    }), undefined, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setData({
        ...value,
        queryRole: roleId,
        queryPeriod: periodId
      });
      if (!roleId && value.roles.length === 1) setRole(value.roles[0].id);
      if (roleId && !periodId && value.periods.length === 1) setPeriod(value.periods[0].id);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(message(reason));
    });
    return () => controller.abort();
  }, [roleId, periodId, retry]);
  if (error) return <p role="alert">{error} <Button size="small" variant="quiet" type="button" onClick={() => {
      setError("");
      setData(null);
      setRetry(n => n + 1);
    }}>重新读取</Button></p>;
  if (!data) return <p role="status">正在读取岗位历史…</p>;
  const matchingRole = data.queryRole === roleId;
  const loaded = matchingRole && data.queryPeriod === periodId;
  const snapshot = loaded ? data.publication : null;
  const role = data.roles.find(r => r.id === roleId);
  const period = data.periods.find(p => p.id === periodId);
  return <>
    <div className="tm-role-line"><strong>{role ? [role.center, role.department, role.title].filter(Boolean).join(" / ") : "关键岗位"}</strong>
      {data.roles.length > 1 && <Button size="small" variant="quiet" type="button" className="tm-role-secondary" onClick={() => setPicker("roles")}>{role ? "更换岗位" : "选择岗位"}</Button>}
    </div>
    {!data.roles.length && <p>尚无关键岗位历史。</p>}
    {picker === "roles" && <RoleSetupPicker title="查询岗位历史" selected={roleId ? [roleId] : []}
      options={data.roles.map(r => ({ id: r.id, title: r.title, group: [r.center, r.department].filter(Boolean).join(" / "), detail: r.active ? "" : "已停用" }))}
      onPick={([id]) => { setPeriod(""); setRole(id); }} onClose={() => setPicker(null)} />}
    {!loaded && <p role="status">正在读取所选记录…</p>}
    {roleId && matchingRole && <>
      <h3>岗位设置历史</h3>
      {data.versions.map(v => <article key={v.version}><h4>{new Date(v.savedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</h4>
        <p>{v.center} / {v.department} / {v.title}</p><div><strong>当时的岗位标准</strong><ReadableText text={v.standard} /></div>
        <p>招聘岗位映射　{v.positions.length ? v.positions.map(p => p.currentTitle || p.id).join("、") : "无"}</p>
      </article>)}
      <h3>已发布盘点</h3>
      {data.periods.length ? <div className="tm-role-line">{period && <span>{period.start} 至 {period.end} · {period.at.slice(0, 10)} 发布</span>}
        {data.periods.length > 1 && <Button size="small" variant="quiet" type="button" className="tm-role-secondary" onClick={() => setPicker("periods")}>选择已发布周期</Button>}
      </div> : <p>该岗位暂无已发布的盘点。</p>}
      {picker === "periods" && <RoleSetupPicker title="选择已发布周期" selected={periodId ? [periodId] : []}
        options={data.periods.map(p => ({ id: p.id, title: p.start + " 至 " + p.end, group: "已发布盘点", detail: p.at.slice(0, 10) + " 发布" }))}
        onPick={([id]) => setPeriod(id)} onClose={() => setPicker(null)} />}
    </>}
    {snapshot && <section aria-label="发布时的岗位与参评结论">
      <h4>{snapshot.department} / {snapshot.title}</h4>
      <p>{snapshot.start} 至 {snapshot.end} · {snapshot.by} 于 {snapshot.at.slice(0, 10)} 发布</p>
      <div><strong>岗位标准</strong><ReadableText text={snapshot.standard} /></div>
      <div><strong>下一层职责</strong><ReadableText text={snapshot.nextLevel} /></div>
      <p>工作表现三档　{snapshot.performanceBands.join(" / ")}<br />潜力三档　{snapshot.potentialBands.join(" / ")}</p>
      {snapshot.entries.length ? <div className="tm-table-wrap"><table className="tm-table"><caption>发布时的参评与继任结论</caption><thead><tr>
        <th scope="col">参评员工</th><th scope="col">初评（工作表现 / 潜力）</th><th scope="col">发布等级（工作表现 / 潜力）</th>
        <th scope="col">继任准备度与意愿</th><th scope="col">差距与复核</th></tr></thead><tbody>
        {snapshot.entries.map(({
              employee,
              initial,
              grade,
              nomination
            }) => <tr key={employee.id}>
          <th scope="row">{employee.name}<br />{employee.employeeNo} {employee.position}</th>
          <td>{initial?.join(" / ") ?? "待评"}</td><td>{grade?.join(" / ") ?? "待评"}</td>
          <td>{nomination ? <>{readiness[nomination.readiness]} · {willingness[nomination.willingness]} {nomination.confirmedOn}</> : "未提名"}</td>
          <td>{nomination ? <>{nomination.gap}<br />复核日期 {nomination.reviewOn}</> : "—"}</td>
        </tr>)}</tbody></table></div> : <p>当前没有可查看的参评员工。</p>}
    </section>}
  </>;
}
export function RoleHistory({ initialRoleId = "" }: { initialRoleId?: string }) {
  const [open, setOpen] = useState(false);
  return <><Button size="small" variant="quiet" type="button" className="tm-role-aux-action" onClick={() => setOpen(true)}><History size={15} /> 岗位历史</Button>
    <MapRecordDialog open={open} closeLabel="关闭" title="岗位历史" onClose={() => setOpen(false)} className="tm-role-history">
      <HistoryBody initialRoleId={initialRoleId} />
    </MapRecordDialog>
  </>;
}
