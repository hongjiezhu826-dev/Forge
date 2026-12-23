"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import type { SupplySnapshot } from "../../../features/administration/contracts";
import { Button } from "../../components/ui/Button";
import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { Field } from "../../components/ui/Field";
import { PersonAvatar } from "../../components/ui/PersonAvatar";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatusTag } from "../../components/ui/StatusTag";
import { CeramicCardSkeleton, MorphActionButton } from "../../components/ui/motion/primitives";
import { ItSupplySettings } from "./ItSupplySettings";
import { HumanAgentSettings } from "./HumanAgentSettings";

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json() as { error?: unknown; message?: unknown };
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : typeof data?.message === "string" ? data.message : "操作未完成，请稍后重试。");
  return data as T;
}

export function AdministrationSettings() {
  const [data, setData] = useState<SupplySnapshot | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(true);
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const working = useRef(false);
  const generation = useRef(0);

  const load = useCallback(async (current: number) => {
    const next = await readResponse<SupplySnapshot>(await tenantFetch("/api/administration", { cache: "no-store" }));
    if (current !== generation.current) return false;
    setData(next);
    setSelected("");
    setFresh(true);
    if (!next.canConfigure) throw new Error("当前账号无权更换行政人员。");
    return true;
  }, []);

  const refresh = useCallback(async () => {
    if (working.current) return;
    const current = ++generation.current;
    working.current = true;
    setBusy(true);
    setFresh(false);
    setSelected("");
    setError("");
    setNotice("");
    try { await load(current); }
    catch (caught) { if (current === generation.current) setError(caught instanceof Error ? caught.message : "设置加载失败，请刷新重试。"); }
    finally { if (current === generation.current) { working.current = false; setBusy(false); } }
  }, [load]);

  useEffect(() => {
    const requests = generation, mutation = working;
    void refresh();
    return () => { requests.current++; mutation.current = false; };
  }, [refresh]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (working.current || !fresh || !data?.canConfigure || !selected || !data.recipients.some(person => person.userId === selected)) return;
    const current = ++generation.current;
    working.current = true;
    setBusy(true);
    setFresh(false);
    setError("");
    setNotice("");
    try {
      await readResponse(await tenantFetch("/api/administration", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recipient", input: { userId: selected, version: data.settingsVersion } }),
      }));
      if (current !== generation.current) return;
      setSelected("");
      try { if (await load(current)) setNotice("已保存行政人员。后续领用通知发给当前人员。"); }
      catch { if (current === generation.current) setError("已保存，当前人员刷新失败，请刷新设置确认。以下为上次读取结果。"); }
    } catch (caught) {
      if (current === generation.current) {
        setSelected("");
        setError(`${caught instanceof Error ? caught.message : "保存失败。"} 请刷新设置后重新选择。`);
      }
    } finally { if (current === generation.current) { working.current = false; setBusy(false); } }
  }

  return <div className="account-settings-grid">
    <section className="account-settings-panel account-administration-settings" aria-label="行政人员设置" aria-busy={busy}>
      <SectionHeader title="行政人员设置" actions={<Button disabled={busy} onClick={() => void refresh()} size="small" variant="secondary">刷新设置</Button>} />
      {busy && !data && <CeramicCardSkeleton label="正在加载行政人员设置…" />}
      {data && <div className="account-administration-current">
        <div className="account-settings-person">
          {data.recipientName && <PersonAvatar name={data.recipientName} size="sm" />}
          <span><small>{fresh ? "当前行政人员" : "上次读取的行政人员"}</small><strong>{data.recipientName || "尚未设置"}</strong></span>
        </div>
        <StatusTag status={data.notificationReady ? "success" : "neutral"}>飞书通知：{data.notificationReady ? "已连接" : "未连接"}</StatusTag>
      </div>}
      {error && <p className="account-administration-error" role="alert">{error}</p>}
      {notice && <p className="account-administration-notice" role="status">{notice}</p>}
      {data?.canConfigure && <form onSubmit={save}>
        <Field label="更换行政人员" helper={<>需先在<a href="/profile">个人中心</a>绑定飞书</>}>
          <ChoiceSelect aria-label="更换行政人员" disabled={busy || !fresh} onValueChange={next => { setSelected(next); setNotice(""); }} placeholder="请选择同事" value={selected} options={[
            { value: "", label: "请选择同事" },
            ...data.recipients.map(person => ({ value: person.userId, label: person.name })),
          ]} />
        </Field>
        <MorphActionButton aria-label="保存行政人员" className="account-settings-submit" disabled={busy || !fresh || !selected} phase={busy ? "loading" : notice ? "success" : error ? "error" : "idle"} loadingLabel="保存中…" successLabel="已保存" errorLabel="保存失败" type="submit" variant="primary">保存行政人员</MorphActionButton>
      </form>}
    </section>
    {data?.canConfigure && <ItSupplySettings />}
    {data?.canConfigure && <HumanAgentSettings />}
  </div>;
}
