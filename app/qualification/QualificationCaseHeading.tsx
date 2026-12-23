import { CardButton } from "../components/ui/CardButton";
import { Archive, ArrowRight, ChevronRight } from "lucide-react";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, IconButton } from "../components/ui/Button";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import type { QualificationReviewCase } from "./reviewWorkflowTypes";

type Props={
  item:QualificationReviewCase;
  statusLabel:string;
  organization?:string;
  active:boolean;
  busy:boolean;
  onOpen:()=>void;
  onArchive?:()=>void;
  task?:{label:string;open:()=>void};
};

export function QualificationCaseHeading({item,statusLabel,organization,active,busy,onOpen,onArchive,task}:Props) {
  const submitted=item.assignments.filter(assignment=>assignment.status==="submitted").length;
  const titleId=`qr-case-heading-${item.id}`;
  const metadataId=`${titleId}-metadata`;
  const stateId=`${titleId}-state`;
  const metadata=[
    organization,
    `${item.standardSnapshot.position} ${item.standardVersion} · 申报 ${item.targetLevel}`,
    item.hrbpDisplayName && `经办人 ${item.hrbpDisplayName}`,
  ].filter(Boolean).join(" · ");
  return <header className="qr-case-heading">
    <h4 id={titleId} aria-label={`${item.employeeName} · ${item.position}`}>
      <CardButton type="button" aria-haspopup="dialog" aria-expanded={active} aria-controls={active ? "qr-review-drawer" : undefined} aria-label={`查看${item.employeeName}的评审详情`}
          aria-describedby={`${metadataId} ${stateId}`} className="qr-case-select" onClick={onOpen}>
        <PersonAvatar name={item.employeeName} size="sm" />
        <span className="qr-case-heading-copy">
          <strong>{item.employeeName} · {item.position}</strong>
          <small id={metadataId}>{metadata}</small>
        </span>
        <span className="qr-case-heading-state" id={stateId}><span className={`qr-status is-${item.status}`}>{statusLabel}</span>
          {item.status==="in_review" && item.assignments.length>0 && <small>{submitted} / {item.assignments.length} 份已提交</small>}
        </span>
        <ChevronRight aria-hidden="true" size={16}/>
      </CardButton>
    </h4>
    {(task || onArchive) && <ActionBar className="qr-case-heading-actions" label="评审案例操作" surface="inline"
      secondary={task && <Button size="small" variant="quiet" aria-describedby={titleId} disabled={busy} onClick={task.open}>{task.label}<ArrowRight aria-hidden="true" size={14}/></Button>}
      danger={onArchive && <IconButton tone="danger" className="qr-delete-case" disabled={busy} label={`将${item.employeeName}的评审案例移出队列`} title="" tooltip="移出队列" onClick={onArchive}><Archive aria-hidden="true" size={16}/></IconButton>}
    />}
  </header>;
}
