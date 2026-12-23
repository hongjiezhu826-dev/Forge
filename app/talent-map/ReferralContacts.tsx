"use client";
import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "../components/ui/Button";
import { RemoveSourcingRecord } from "./RemoveSourcingRecord";
import type { ReferralContact } from "../../db/talentMap/referralContacts";
import { Field, mapFetch, message, useCommandKey } from "./client";
import { MapFormDialog } from "./MapFormDialog";

const endpoint = "/api/talent-map/contacts";

function ContactDialog({ contact, positionId, roleTitle, onClose, onSaved }: {
  contact?: ReferralContact;
  positionId: string;
  roleTitle: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const key = useCommandKey();
  return <MapFormDialog title={contact ? "编辑联系人" : "添加联系人"} context={roleTitle + " · 同行转介绍"}
    submitLabel="保存联系人" onClose={onClose} onSave={async fields => {
      await mapFetch(endpoint, key({ positionId, id: contact?.id, version: contact?.version, ...Object.fromEntries(fields) }));
      onSaved();
    }}>
    <Field label="联系人姓名"><input name="name" defaultValue={contact?.name} required maxLength={160} /></Field>
    <Field label="单位或关系"><input name="affiliation" defaultValue={contact?.affiliation} placeholder="例如，前同事、行业协会" maxLength={250} /></Field>
    <div className="atlas-contact-methods">
      <Field label="电话"><input type="tel" name="phone" defaultValue={contact?.phone} maxLength={100} /></Field>
      <Field label="微信"><input name="wechat" defaultValue={contact?.wechat} maxLength={160} /></Field>
    </div>
    <Field label="邮箱"><input name="email" inputMode="email" defaultValue={contact?.email} maxLength={254} /></Field>
  </MapFormDialog>;
}

export function ReferralContacts({ positionId, roleTitle, creating, onCloseCreate, readOnly=false }: {
  positionId: string; roleTitle: string; creating:boolean; onCloseCreate:()=>void;readOnly?:boolean;
}) {
  const [contacts, setContacts] = useState<ReferralContact[]>([]);
  const [editing, setEditing] = useState<"new" | ReferralContact>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [removed, setRemoved] = useState<ReferralContact[]>([]);
  const [busy,setBusy] = useState(false);
  const key = useCommandKey();
  const refresh = () => setRevision(n => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    const url=endpoint+"?"+new URLSearchParams({positionId});
    Promise.all([mapFetch<ReferralContact[]>(url,undefined,controller.signal),
      readOnly ? Promise.resolve([]) : mapFetch<ReferralContact[]>(url+"&removed=1",undefined,controller.signal)])
      .then(([rows, archived]) => {
        if (!controller.signal.aborted) {
          setContacts(rows);
          setRemoved(archived);
          setError("");
        }
      })
      .catch(problem => { if (!controller.signal.aborted) setError(message(problem)); });
    return () => controller.abort();
  }, [positionId, revision, readOnly]);
  async function visibility(action:"remove"|"restore",person:ReferralContact) {
    if(busy)return false;
    setBusy(true);setError("");
    try {
      await mapFetch(endpoint,key({positionId,action,id:person.id,version:person.version}));
      if(action==="remove")setContacts(rows=>rows.filter(c=>c.id!==person.id));else setRemoved(rows=>rows.filter(c=>c.id!==person.id));
      refresh();return true;
    }catch(problem){setError(message(problem));return false;}
    finally{setBusy(false);}
  }
  return <>
    {contacts.length > 0 && <ul className="atlas-referral-contacts" aria-label="引荐联系人">
      {contacts.map(person => <li key={person.id}>
        {readOnly ? <b>{person.name}</b> : <Button size="small" variant="quiet" type="button" className="atlas-contact-name" aria-label={"编辑联系人 " + person.name} onClick={() => setEditing(person)}>
          <b>{person.name}</b><Pencil size={12} aria-hidden="true" />
        </Button>}
        {person.affiliation && <small>{person.affiliation}</small>}
        {person.phone && <span>电话 <a href={"tel:" + person.phone}>{person.phone}</a></span>}
        {person.wechat && <span>微信 {person.wechat}</span>}
        {person.email && <span>邮箱 <a href={"mailto:" + person.email}>{person.email}</a></span>}
        {!readOnly && <RemoveSourcingRecord busy={busy} label={"移除引荐联系人 "+person.name} detail="此联系人将移入本岗位已移除的引荐联系人。"
          onRemove={()=>visibility("remove",person)}/>}
      </li>)}
    </ul>}
    {removed.length>0 && <details className="tm-record-trash">
      <summary>已移除的引荐联系人</summary>
      <ul className="atlas-referral-contacts" aria-label="已移除的引荐联系人">{removed.map(person=><li key={person.id}><span>{person.name}</span>
        <Button size="small" variant="secondary" disabled={busy} onClick={()=>void visibility("restore",person)}>恢复</Button></li>)}</ul>
    </details>}
    {error && <p role="alert">{error} <Button size="small" variant="quiet" type="button" className="atlas-channel-action" onClick={refresh}>重新加载</Button></p>}
    {(creating || editing) && <ContactDialog contact={creating || editing === "new" ? undefined : editing} positionId={positionId} roleTitle={roleTitle}
      onClose={() => {setEditing(undefined);if(creating)onCloseCreate();}} onSaved={refresh} />}
  </>;
}
