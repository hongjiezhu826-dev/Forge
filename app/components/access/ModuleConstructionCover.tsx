import type { ReactNode } from "react";
import { ArrowLeft, Construction } from "lucide-react";
import { ButtonLink } from "../ui/Button";
import "./module-construction-cover.css";

export function ModuleConstructionCover({title, children}: {title: string; children?: ReactNode}) {
  return <section className="module-construction" aria-label={`${title}施工中`}>
    <div className="module-construction__content" inert aria-hidden="true">{children}</div>
    <div className="module-construction__veil">
      <div className="module-construction__notice">
        <Construction aria-hidden="true" size={48} strokeWidth={1.5}/>
        <p>{title}</p>
        <h2>施工中</h2>
        <p>暂未开放。当前无法办理此模块业务。</p>
        <ButtonLink href="/today" icon={<ArrowLeft size={16} strokeWidth={1.8}/>} variant="secondary">返回工作台</ButtonLink>
      </div>
    </div>
  </section>;
}
