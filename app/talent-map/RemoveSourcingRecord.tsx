"use client";
import { useState } from "react";
import { Button } from "../components/ui/Button";
import "./sourcing-ledger.css";

type RemovalProps = {
  label:string; detail:string; busy:boolean; onRemove:()=>Promise<boolean>;
};

export function SourcingRemovalConfirmation({ label, detail, busy, onRemove, onClose }:RemovalProps & {onClose:()=>void}) {
  return <div className="tm-archive-confirm" role="group" aria-label={"确认"+label}>
    <p>{detail}</p>
    <Button size="small" variant="secondary" disabled={busy} onClick={onClose}>取消</Button>
    <Button size="small" variant="danger" disabled={busy} onClick={async()=>{if(await onRemove())onClose();}}>确认移除</Button>
  </div>;
}
export function RemoveSourcingRecord(props:RemovalProps) {
  const [confirming,setConfirming]=useState(false);
  return confirming
    ? <SourcingRemovalConfirmation {...props} onClose={()=>setConfirming(false)}/>
    : <Button size="small" variant="quiet" aria-label={props.label} disabled={props.busy}
        onClick={()=>setConfirming(true)}>移除</Button>;
}
