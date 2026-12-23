"use client";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Plus, UsersRound } from "lucide-react";
import type { CompanyContact } from "../../db/talentMap/companyContacts";
import { Button } from "../components/ui/Button";
import { RemoveSourcingRecord } from "./RemoveSourcingRecord";
import { MapRecordDialog } from "./MapRecordDialog";
import { mapFetch, message, useCommandKey } from "./client";
import "./company-contacts.css";

export function CompanyContactFields({ contact, optional = false }: { contact?: Partial<CompanyContact>; optional?: boolean }) {
  return <fieldset className="tm-company-contact-fields">
    <input type="hidden" name="contactSourceUrl" value={contact?.sourceUrl || ""}/>
    <input type="hidden" name="contactSourceDate" value={contact?.checkedOn || ""}/>
    <legend>{optional ? "联系人（选填）" : "联系信息"}</legend>
    <label>姓名或称呼<input name="contactName" defaultValue={contact?.name} maxLength={160} /></label>
    <label>职务<input name="contactTitle" defaultValue={contact?.title} maxLength={160} /></label>
    <label>电话<input name="contactPhone" type="tel" defaultValue={contact?.phone} maxLength={100} /></label>
    <label>微信<input name="contactWechat" defaultValue={contact?.wechat} maxLength={160} /></label>
    <label>邮箱<input name="contactEmail" type="email" defaultValue={contact?.email} maxLength={254} /></label>
  </fieldset>;
}

const endpoint = "/api/talent-map/company-contacts";
type RemovedContact = Pick<CompanyContact,"id"|"name"|"title"|"version">;
type Contacts = { contacts: CompanyContact[]; removedContacts?: RemovedContact[]; canEdit: boolean };
type Editor = CompanyContact | "new" | null;

export function CompanyContacts({ companyId, roleId, companyName }: { companyId: string; roleId: string; companyName: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button icon={<UsersRound size={15} />} size="small" variant="secondary" aria-label={companyName + "的联系人"}
      onClick={() => setOpen(true)}>公司联系人</Button>
    {open && <CompanyContactDirectory key={companyId} {...{companyId,roleId,companyName}} onClose={() => setOpen(false)} />}
  </>;
}

export function CompanyContactDirectory({ companyId, roleId, companyName, onClose, startNew = false }: {
  companyId: string; roleId: string; companyName: string; onClose: () => void; startNew?: boolean;
}) {
  const formId = useId();
  const [data, setData] = useState<Contacts>();
  const [editor, setEditor] = useState<Editor>(startNew ? "new" : null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const requestKey = useCommandKey();
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({roleId, companyId});
    mapFetch<Contacts>(endpoint + "?" + params, undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setData(result);
        if (!result.canEdit) setEditor(null);
        else if (!result.contacts.length && !result.removedContacts?.length) setEditor("new");
        setError("");
      })
      .catch(problem => { if (!controller.signal.aborted) setError(message(problem)); });
    return () => controller.abort();
  }, [companyId, roleId, reload]);
  async function changeVisibility(action:"remove"|"restore",contact:RemovedContact) {
    if (!data?.canEdit || busy) return false;
    setBusy(true);setError("");
    try {
      await mapFetch(endpoint,requestKey({action,roleId,companyId,id:contact.id,version:contact.version}));
      setData(await mapFetch<Contacts>(endpoint+"?"+new URLSearchParams({roleId,companyId})));
      setEditor(null);
      return true;
    } catch(problem){setError(message(problem));return false;}
    finally{setBusy(false);}
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.canEdit || !editor || busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!["contactName","contactPhone","contactWechat","contactEmail"].some(key => String(fields[key] || "").trim())) {
      setError("请填写联系人姓名、称呼或一种联系方式。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const previous = editor === "new" ? undefined : editor;
      const receipt = await mapFetch<{id: string; version: number}>(endpoint, requestKey({roleId,companyId,id:previous?.id,version:previous?.version,...fields}));
      const saved: CompanyContact = { ...receipt, name: String(fields.contactName).trim(), title: String(fields.contactTitle).trim(),
        phone: String(fields.contactPhone).trim(), wechat: String(fields.contactWechat).trim(), email: String(fields.contactEmail).trim(), sourceUrl: String(fields.contactSourceUrl || ""), checkedOn: String(fields.contactSourceDate || "") };
      setData({...data, contacts: [...data.contacts.filter(person => person.id !== saved.id), saved]});
      setEditor(null);
      setReload(value => value + 1);
    } catch (problem) { setError(message(problem)); }
    finally { setBusy(false); }
  }
  function cancelEdit() {
    setError("");
    if (data?.contacts.length || data?.removedContacts?.length) setEditor(null);
    else onClose();
  }
  return <MapRecordDialog title="公司联系人" ariaLabel={companyName + "的联系人"} className="tm-company-contacts-dialog"
    context={companyName} closeLabel="关闭" closeDisabled={busy} onClose={onClose}
    secondary={data?.canEdit && editor && <Button variant="secondary" disabled={busy} onClick={cancelEdit}>取消</Button>}
    primary={data?.canEdit && editor && <Button form={formId} variant="primary" type="submit" loading={busy}>保存联系人</Button>}>
    {error && <p role="alert">{error} {!data && <Button variant="quiet" onClick={() => setReload(value => value + 1)}>重试</Button>}</p>}
    {!data && !error && <p role="status">正在读取联系人…</p>}
    {data && !editor && <>
      {data.contacts.length ? <ul>{data.contacts.map(contact => <li key={contact.id}>
        <div><strong>{contact.name || "姓名待补"}</strong>{contact.title && <small>{contact.title}</small>}
          {contact.phone && <span>电话　{contact.phone}</span>}{contact.wechat && <span>微信　{contact.wechat}</span>}
          {contact.email && <span>邮箱　{contact.email}</span>}{contact.sourceUrl && <a href={contact.sourceUrl} target="_blank" rel="noopener noreferrer">公开来源 {contact.checkedOn}</a>}</div>
        {data.canEdit && <div className="tm-contact-row-actions"><Button size="small" variant="quiet" aria-label={"编辑" + (contact.name || "联系人")}
          onClick={() => { setEditor(contact); setError(""); }}>编辑</Button>
          <RemoveSourcingRecord busy={busy} label={"移除公司联系人 "+(contact.name||contact.title||"未具名联系人")}
            detail="此联系人将移入本公司已移除的联系人。" onRemove={()=>changeVisibility("remove",contact)}/></div>}
      </li>)}</ul> : <p>这家公司还没有登记联系人。</p>}
      {data.canEdit && <Button variant="primary" icon={<Plus size={15}/>} onClick={() => { setEditor("new"); setError(""); }}>登记联系人</Button>}
      {!!data.removedContacts?.length && <details className="tm-record-trash"><summary>已移除的公司联系人（{data.removedContacts.length}）</summary>
        <ul>{data.removedContacts.map(contact=><li key={contact.id}><span>{contact.name||contact.title||"未具名联系人"}</span>
          <Button size="small" variant="secondary" disabled={busy} onClick={()=>void changeVisibility("restore",contact)}>恢复</Button></li>)}</ul>
      </details>}
    </>}
    {data?.canEdit && editor && <form id={formId} key={editor === "new" ? "new" : editor.id} onSubmit={save}>
      <CompanyContactFields contact={editor === "new" ? undefined : editor} />
    </form>}
  </MapRecordDialog>;
}
