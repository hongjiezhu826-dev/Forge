"use client";

import { CardButton } from "../components/ui/CardButton";
import type { ReactNode } from "react";

export type EvidenceNode = { id: string; title: string; detail: string; hint?: string; label?: string };

export function EvidenceMap({ label, hub, nodes, selected, onSelect }: {
  label: string;
  hub: ReactNode;
  nodes: EvidenceNode[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="tm-evidence-map" role="group" aria-label={label}>
      <div className="atlas-hub-slot tm-evidence-hub">{hub}</div>
      <ul className="tm-evidence-branches" aria-label={label + "列表"}>
        {nodes.map(node => (
          <li key={node.id} data-active={selected === node.id || undefined}>
            <CardButton type="button" aria-label={node.label} aria-pressed={selected === node.id} onClick={() => onSelect(node.id)}>
              <strong>{node.title}</strong><span>{node.detail}</span>
              {node.hint && <small>{node.hint}</small>}
            </CardButton>
          </li>
        ))}
      </ul>
    </div>
  );
}
