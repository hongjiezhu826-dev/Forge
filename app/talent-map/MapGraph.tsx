"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BriefcaseBusiness } from "lucide-react";
import { CardButton } from "../components/ui/CardButton";

export type MapNode = {
  id: string;
  title: string;
  detail: string;
  label: string;
  accent?: boolean;
  icon?: ReactNode;
  tone?: "brand" | "success" | "info" | "purple" | "warning" | "neutral";
  metric?: string;
  badge?: string;
  progress?: number;
};

type Edge = { id: string; d: string; x: number; y: number };

export function MapGraph({title,label,nodes,selected,onSelect,onRole,hubDetail}: {
  title:string; label:string; nodes:MapNode[]; selected?:string; onSelect:(id:string)=>void; onRole?:()=>void; hubDetail?:ReactNode;
}) {
  const layout = useRef<HTMLDivElement>(null);
  const hubAnchor = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [hovered, setHovered] = useState("");
  const [focused, setFocused] = useState("");
  const spotlight = hovered || focused || selected;
  const active = nodes.some(node => node.id === spotlight) ? spotlight : undefined;
  const nodeOrder = JSON.stringify(nodes.map(node => node.id));
  useLayoutEffect(() => {
    const canvas = layout.current!;
    const hub = hubAnchor.current!;
    const anchors = Array.from(canvas.querySelectorAll<HTMLElement>("[data-graph-node]"));
    function measure() {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width < 720) { setEdges(current => current.length ? [] : current); return; }
      const center = hub.getBoundingClientRect();
      const hubY = center.top + center.height / 2 - bounds.top;
      setEdges(anchors.map(anchor => {
        const box = anchor.getBoundingClientRect();
        const left = box.right <= center.left;
        const hubX = (left ? center.left : center.right) - bounds.left;
        const x = (left ? box.right : box.left) - bounds.left;
        const y = box.top + box.height / 2 - bounds.top;
        const bend = (x - hubX) * 0.55;
        return { id: anchor.dataset.graphNode!, x, y, d: `M ${hubX} ${hubY} C ${hubX + bend} ${hubY}, ${x - bend} ${y}, ${x} ${y}` };
      }));
    }
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    for (const element of [canvas, hub, ...anchors]) observer.observe(element);
    return () => observer.disconnect();
  }, [nodeOrder]);

  function column(items: MapNode[], side: "left" | "right") {
    return <ul role="list" className="tc-graph-column" data-side={side}>
      {items.map(node => <li key={node.id} data-graph-node={node.id} data-tone={node.tone ?? (node.accent ? "brand" : "neutral")}
        data-spotlight={active ? active === node.id ? "active" : "dimmed" : undefined}>
        <CardButton className="tc-graph-node" aria-label={node.label} aria-pressed={selected === undefined ? undefined : selected === node.id}
          onMouseEnter={() => setHovered(node.id)} onMouseLeave={() => setHovered("")}
          onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setFocused(node.id); }} onBlur={() => setFocused("")}
          onClick={() => onSelect(node.id)}>
          {node.icon && <span className="tc-graph-icon" aria-hidden="true">{node.icon}</span>}
          <span className="tc-graph-node-copy"><strong title={node.title}>{node.title}</strong>
            <span className="tc-graph-stat">{node.metric && <b>{node.metric}</b>}{" "}<small>{node.detail}</small></span>
            {node.badge && <span className="tc-graph-badge">{node.badge}</span>}
          </span>
          {node.progress !== undefined && <span className="tc-graph-progress" role="progressbar" aria-label="转入招聘比例" aria-valuenow={node.progress}>
            <span style={{ "--graph-progress": node.progress + "%" } as CSSProperties}/>
          </span>}
        </CardButton>
      </li>)}
    </ul>;
  }

  const hub = <><span className="tc-graph-hub-label"><BriefcaseBusiness size={14} aria-hidden="true"/>目标岗位</span>
    <strong>{title}</strong>{hubDetail}</>;
  const split = Math.ceil(nodes.length / 2);
  return <div className="tc-map-graph" role="group" aria-label={label}>
    <div className="tc-graph-caption">{label}</div>
    <div ref={layout} className="tc-graph-layout">
      <svg className="tc-graph-edges" aria-hidden="true">
        {edges.map(edge => <g key={edge.id} data-edge={edge.id} data-spotlight={active ? active === edge.id ? "active" : "dimmed" : undefined}>
          <path className="tc-graph-rail" d={edge.d}/>
          <path className="tc-graph-flow" d={edge.d}/>
          <path className="tc-graph-spark" d={edge.d}/>
          <circle className="tc-graph-anchor-halo" cx={edge.x} cy={edge.y} r={5.5}/>
          <circle className="tc-graph-anchor" cx={edge.x} cy={edge.y} r={2.8}/>
        </g>)}
      </svg>
      <div className="tc-graph-center" ref={hubAnchor}>{onRole ? <CardButton className="tc-graph-hub" onClick={onRole} aria-label={title}>{hub}</CardButton> :
        <div className="tc-graph-hub">{hub}</div>}</div>
      {column(nodes.slice(0, split), "left")}
      {column(nodes.slice(split), "right")}
    </div>
  </div>;
}
