"use client";
import { PositionDescription } from "../recruitment/PositionDescription";
import { ReadableText } from "../components/ui/ReadableText";
import { useId, useState } from "react";
import { Button } from "../components/ui/Button";

export function RoleJdText({text}:{text:string}) {
  const id=useId();
  const [expanded,setExpanded]=useState(false);
  const preview=text.split("\n").slice(0,7).join("\n").slice(0,500);
  return <div className="tm-jd-excerpt" role="region" aria-label="关键岗位要求">
    <PositionDescription text={text}>
      <div id={id}><ReadableText text={expanded ? text : preview} /></div>
      {preview.length < text.length && <Button size="small" variant="quiet" type="button" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(value => !value)}>{expanded ? "收起 JD 全文" : "展开 JD 全文"}</Button>}
    </PositionDescription>
  </div>;
}
