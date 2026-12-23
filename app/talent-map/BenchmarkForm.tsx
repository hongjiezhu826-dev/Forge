"use client";
import { useState } from "react";
import { CompanyResearch } from "./MarketResearch";
import { Field, mapFetch, useCommandKey } from "./client";
import { MapFormDialog } from "./MapFormDialog";
import { CompanyContactFields } from "./CompanyContacts";

export function BenchmarkDialog({ positionId, title, roleId, existingCompany, withContact=false, onClose, onSaved }: {
  positionId: string;
  title: string;
  roleId?: string;
  existingCompany?:string;
  withContact?:boolean;
  onClose: () => void;
  onSaved: (roleId: string, companyId?: string) => void;
}) {
  const key = useCommandKey();
  const [name,setName]=useState(existingCompany || "");
  const [composing,setComposing]=useState(false);
  return <MapFormDialog title={existingCompany ? "添加寻访职务" : withContact ? "新建公司并登记联系人" : "添加对标公司"} context={existingCompany ? title+" · "+existingCompany : title}
    submitLabel={existingCompany ? "保存寻访职务" : withContact ? "保存公司与联系人" : "保存对标公司"} onClose={onClose}
    onSave={async form => {
      const fields = Object.fromEntries(form);
      if ((withContact || String(fields.contactTitle || "").trim()) &&
          !["contactName","contactPhone","contactWechat","contactEmail"].some(key => String(fields[key] || "").trim())) {
        throw new Error("请填写联系人姓名、称呼或一种联系方式。");
      }
      if (roleId) {
        const company = await mapFetch<{ id: string }>("/api/talent-map/sourcing", key({ action: "company", roleId, ...fields }));
        onSaved(roleId, company.id);
      } else {
        const role = await mapFetch<{ id: string }>("/api/talent-map", key({ action: "start_sourcing", positionId, ...fields }));
        onSaved(role.id);
      }
    }}>
    {existingCompany ? <input type="hidden" name="name" value={existingCompany}/> :
      <Field label="公司名称"><input name="name" maxLength={160} required value={name} onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)} onChange={e=>setName(e.target.value)}/></Field>}
    <Field label="寻访职务"><input name="targetTitle" defaultValue={existingCompany ? "" : title} maxLength={160} required /></Field>
    {!existingCompany && <CompanyResearch company={name} title={title} positionId={positionId} roleId={roleId} enabled={!composing} onChooseCompany={setName}/>}
    <Field label="对标理由（选填）">
      <input name="reason" placeholder="例如，产品线相近，承担同类装配工序" maxLength={1500} />
    </Field>
    {withContact ? <CompanyContactFields/> : !existingCompany && <details className="tm-benchmark-manual-contact">
      <summary tabIndex={0}>手工登记公司联系人（选填）</summary>
      <CompanyContactFields optional/>
    </details>}
  </MapFormDialog>;
}
