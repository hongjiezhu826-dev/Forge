"use client";

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { skillLevels, type SkillLevel } from "../../lib/talent/roleSkills";
import { useSiteMotion } from "../components/ui/Motion";

type RadarSkill = { id: string; name: string; targetLevel: SkillLevel | null; currentLevel: SkillLevel | null };
export type RadarSeries = "standard" | "actual";
type Point = { x: number; y: number };
type Drag = {
  skillId: string;
  series: RadarSeries;
  pointerId: number;
  start: Point;
  axis: Point;
  initial: number;
  moved: boolean;
};
type Preview = { skillId: string; series: RadarSeries; value: number; dragging: boolean };
type Ripple = { id: string; skillId: string; series: RadarSeries; tone: "brand" | "emerald" };

const center = { x: 210, y: 180 };
const radius = 119;
const levelSpacing = radius / skillLevels.length;
const labelFontSize = 12;
const labelHeight = 34;
const labelPadding = 5;

function levelNumeric(level: SkillLevel | null): number {
  return level ? skillLevels.indexOf(level) + 1 : 0;
}

function point(angle: number, distance: number): Point {
  return { x: center.x + distance * Math.cos(angle), y: center.y + distance * Math.sin(angle) };
}

function coordinates({ x, y }: Point) {
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}

function levelPoint(angle: number, level: SkillLevel | null, preview?: number) {
  const value = preview ?? levelNumeric(level);
  return value ? { ...point(angle, value * levelSpacing), level: skillLevels[Math.max(0, Math.min(skillLevels.length - 1, Math.round(value) - 1))] } : null;
}

function springLevelPoint(angle: number, value: number): Point | null {
  return value > 0.05 ? point(angle, Math.max(0.05, value) * levelSpacing) : null;
}

function dragValue(event: PointerEvent<SVGGElement>, drag: Drag) {
  const dx = event.clientX - drag.start.x;
  const dy = event.clientY - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return null;
  drag.moved = true;
  const { x, y } = drag.axis;
  const delta = (dx * x + dy * y) / (x * x + y * y);
  return Math.min(skillLevels.length, Math.max(1, drag.initial + delta));
}

function radarLabel(name: string, angle: number) {
  const vertex = point(angle, radius);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const side = cos > 0.22 ? "right" : cos < -0.22 ? "left" : sin < 0 ? "top" : "bottom";
  const sideLabel = side === "left" || side === "right";
  const bottomCorner = sideLabel && sin > 0.5 && Math.abs(cos) < 0.78;
  const maxTextWidth = sideLabel ? 120 : 210;
  const estimatedWidth = Array.from(name).length * labelFontSize;
  const textLength = estimatedWidth > maxTextWidth ? maxTextWidth : undefined;
  const width = Math.max(44, Math.min(estimatedWidth, maxTextWidth) + 2 * labelPadding);
  const x = !sideLabel
    ? center.x
    : vertex.x + (side === "right" ? 1 : -1) * (bottomCorner ? 8 : 12);
  const y = !sideLabel
    ? vertex.y + (side === "top" ? -20 : 22)
    : bottomCorner
      ? vertex.y + 18
      : vertex.y + sin * 10;
  const left = side === "left" ? x - width + labelPadding : side === "right" ? x - labelPadding : x - width / 2;
  const anchor: "start" | "middle" | "end" = side === "left" ? "end" : side === "right" ? "start" : "middle";
  return { x, y, left, width, side, anchor, textLength };
}

function spaceLabels(labels: ReturnType<typeof radarLabel>[]) {
  const minGap = labelHeight + 3;
  const sideLabels = labels.filter(label => label.side === "left" || label.side === "right");
  for (const side of ["left", "right"] as const) {
    const ordered = sideLabels.filter(label => label.side === side).sort((a, b) => a.y - b.y);
    let previous = -Infinity;
    let displacement = 0;
    for (const label of ordered) {
      const next = Math.max(label.y, previous + minGap);
      displacement = next - label.y;
      label.y = next;
      previous = next;
    }
    for (const label of ordered) label.y -= displacement / 2;
  }
  for (const side of ["top", "bottom"] as const) {
    const direction = side === "top" ? -1 : 1;
    const ordered = labels.filter(label => label.side === side).sort((a, b) => (a.y - b.y) * direction);
    const placed = [...sideLabels];
    for (const label of ordered) {
      const right = label.left + label.width;
      const neighbors = placed.filter(other => label.left < other.left + other.width && other.left < right);
      label.y = direction * Math.max(label.y * direction, ...neighbors.map(other => other.y * direction + minGap));
      placed.push(label);
    }
  }
}

function seriesOutline(points: Array<Point | null>, series: RadarSeries, fill: string) {
  const style = {
    "data-series": series,
    stroke: series === "actual" ? "var(--radar-actual)" : "var(--radar-standard)",
    strokeWidth: series === "actual" ? 2.4 : 1.8,
    strokeDasharray: series === "standard" ? "5 4" : undefined,
    strokeLinejoin: "round" as const,
  };
  if (points.length >= 3 && points.every(p => p !== null)) {
    return <polygon {...style} points={points.map(coordinates).join(" ")} fill={fill} />;
  }
  // An unset level breaks the line at that axis.
  return <path {...style} fill="none" d={points.map((p, index) => {
    const next = points[(index + 1) % points.length];
    return p && next && (points.length > 2 || index === 0) ? `M ${coordinates(p)} L ${coordinates(next)}` : "";
  }).join(" ")} />;
}

function bindVertexTouch(svg: SVGSVGElement | null) {
  if (!svg) return;
  const start = (event: TouchEvent) => {
    if ((event.target as Element).closest('.tm-skill-radar-vertex[data-editable="true"]')) event.preventDefault();
  };
  svg.addEventListener("touchstart", start, { passive: false });
  return () => svg.removeEventListener("touchstart", start);
}

/**
 * 物理阻尼弹簧多边形插值：切换员工或定级变更时赋予弹性过冲变形，拖拽与减弱动效时零延迟直达。
 */
function useSpringRadarValues(targets: number[], instant: boolean): number[] {
  const [rendered, setRendered] = useState<number[]>(targets);
  const stateRef = useRef<{ values: number[]; velocities: number[] }>({
    values: [...targets],
    velocities: targets.map(() => 0),
  });
  const targetKey = targets.join(",");

  useEffect(() => {
    const current = stateRef.current;
    if (instant || current.values.length !== targets.length) {
      stateRef.current = { values: [...targets], velocities: targets.map(() => 0) };
      const id = window.requestAnimationFrame(() => setRendered(targets));
      return () => window.cancelAnimationFrame(id);
    }
    const stiffness = 260;
    const damping = 20;
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      let settled = true;
      const nextValues = current.values.map((val, idx) => {
        const target = targets[idx] ?? 0;
        const vel = current.velocities[idx] ?? 0;
        const force = (target - val) * stiffness;
        const nextVel = (vel + force * dt) * Math.exp(-damping * dt);
        const nextVal = val + nextVel * dt;
        current.velocities[idx] = nextVel;
        if (Math.abs(target - nextVal) > 0.008 || Math.abs(nextVel) > 0.02) {
          settled = false;
          return nextVal;
        }
        current.velocities[idx] = 0;
        return target;
      });
      current.values = nextValues;
      setRendered(nextValues);
      if (!settled) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [instant, targetKey, targets]);

  return instant || rendered.length !== targets.length ? targets : rendered;
}

export function SkillRadarChart({ skills, selectedSkill, editable, canAssess, busy, onSelect, onDrop }: {
  skills: RadarSkill[];
  selectedSkill?: string;
  editable: boolean;
  canAssess: boolean;
  busy: boolean;
  onSelect: (id: string) => void;
  onDrop: (series: RadarSeries, skillId: string, level: SkillLevel) => Promise<void>;
}) {
  const { enabled, reducedMotion } = useSiteMotion();
  const gradientId = `skill-radar-fill-${useId()}`;
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [hoveredAxis, setHoveredAxis] = useState<string>("");
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [prevSnapshot, setPrevSnapshot] = useState<string>(() =>
    skills.map(item => `${item.id}:${item.targetLevel ?? ""}:${item.currentLevel ?? ""}`).join("|"),
  );

  const currentSnapshot = skills.map(item => `${item.id}:${item.targetLevel ?? ""}:${item.currentLevel ?? ""}`).join("|");
  if (currentSnapshot !== prevSnapshot) {
    const prevMap = new Map(
      prevSnapshot.split("|").filter(Boolean).map(entry => {
        const [id, std, act] = entry.split(":");
        return [id, { std, act }];
      }),
    );
    const nextRipples: Ripple[] = [];
    if (enabled && !reducedMotion && !preview?.dragging) {
      for (const skill of skills) {
        const prev = prevMap.get(skill.id);
        if (!prev) continue;
        if (skill.currentLevel && skill.currentLevel !== prev.act) {
          const met = Boolean(skill.targetLevel && levelNumeric(skill.currentLevel) >= levelNumeric(skill.targetLevel));
          nextRipples.push({ id: `${skill.id}:actual:${skill.currentLevel}:${prev.act}`, skillId: skill.id, series: "actual", tone: met ? "emerald" : "brand" });
        } else if (skill.targetLevel && skill.targetLevel !== prev.std) {
          nextRipples.push({ id: `${skill.id}:standard:${skill.targetLevel}:${prev.std}`, skillId: skill.id, series: "standard", tone: "emerald" });
        }
      }
    }
    setPrevSnapshot(currentSnapshot);
    if (nextRipples.length > 0 && nextRipples.length <= 2) {
      setRipples(nextRipples);
    }
  }

  useEffect(() => {
    if (!ripples.length) return;
    const timer = window.setTimeout(() => setRipples([]), 720);
    return () => window.clearTimeout(timer);
  }, [ripples]);

  const standardTargets = useMemo(
    () => skills.map(skill => (preview?.skillId === skill.id && preview.series === "standard" ? preview.value : levelNumeric(skill.targetLevel))),
    [preview, skills],
  );
  const actualTargets = useMemo(
    () => skills.map(skill => (preview?.skillId === skill.id && preview.series === "actual" ? preview.value : levelNumeric(skill.currentLevel))),
    [preview, skills],
  );

  const instant = !enabled || reducedMotion || Boolean(preview?.dragging);
  const animatedStandard = useSpringRadarValues(standardTargets, instant);
  const animatedActual = useSpringRadarValues(actualTargets, instant);

  const step = 2 * Math.PI / skills.length;
  const axes = skills.map((skill, index) => {
    const angle = index * step - Math.PI / 2;
    const draft = preview?.skillId === skill.id ? preview : undefined;
    return {
      id: skill.id,
      name: skill.name,
      angle,
      label: radarLabel(skill.name, angle),
      standard: levelPoint(angle, skill.targetLevel, draft?.series === "standard" ? draft.value : undefined),
      actual: levelPoint(angle, skill.currentLevel, draft?.series === "actual" ? draft.value : undefined),
      animatedStandardPoint: springLevelPoint(angle, animatedStandard[index] ?? 0),
      animatedActualPoint: springLevelPoint(angle, animatedActual[index] ?? 0),
    };
  });
  const labels = axes.map(axis => axis.label);
  spaceLabels(labels);
  const left = Math.min(0, ...labels.map(label => label.left - 3));
  const right = Math.max(420, ...labels.map(label => label.left + label.width + 3));
  const top = Math.min(0, ...labels.map(label => label.y - labelHeight / 2 - 3));
  const bottom = Math.max(360, ...labels.map(label => label.y + labelHeight / 2 + 3));
  const spotlightAxis = axes.find(axis => axis.id === (hoveredAxis || selectedSkill));

  function beginDrag(event: PointerEvent<SVGGElement>, skillId: string, series: RadarSeries, angle: number, level: SkillLevel) {
    if (event.button !== 0 || !event.isPrimary || drag.current || busy) return;
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
    if (!matrix) return;
    // Project pointer movement from its grab position onto one rendered level interval.
    const dx = Math.cos(angle) * levelSpacing;
    const dy = Math.sin(angle) * levelSpacing;
    drag.current = { skillId, series, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY },
      axis: { x: matrix.a * dx + matrix.c * dy, y: matrix.b * dx + matrix.d * dy },
      initial: skillLevels.indexOf(level) + 1, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<SVGGElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const value = dragValue(event, active);
    if (value !== null) setPreview({ skillId: active.skillId, series: active.series, value, dragging: true });
  }

  function endDrag(event: PointerEvent<SVGGElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = null;
    const value = dragValue(event, active);
    if (value === null) {
      event.currentTarget.closest<SVGGElement>(".tm-skill-radar-axis")?.focus();
      onSelect(active.skillId);
      return;
    }
    const snapped = Math.round(value);
    if (snapped === active.initial) {
      setPreview(undefined);
      return;
    }
    setPreview({ skillId: active.skillId, series: active.series, value: snapped, dragging: false });
    void onDrop(active.series, active.skillId, skillLevels[snapped - 1]).finally(() => setPreview(undefined));
  }

  function cancelDrag(event: PointerEvent<SVGGElement>) {
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null;
      setPreview(undefined);
    }
  }

  return <svg ref={bindVertexTouch} className="tm-skill-radar" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} role="group" aria-label="岗位技能雷达图" aria-busy={busy}>
    <defs>
      <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="var(--radar-actual)" stopOpacity="0.28" />
        <stop offset="100%" stopColor="var(--radar-fill-end)" stopOpacity="0.08" />
      </linearGradient>
    </defs>
    <g className="tm-skill-radar-mesh" aria-hidden="true" fill="none">
      {skillLevels.map((level, index) => {
        const distance = levelSpacing * (index + 1);
        return axes.length < 3 ? <circle key={level} cx={center.x} cy={center.y} r={distance} />
          : <polygon key={level} points={axes.map(({ angle }) => coordinates(point(angle, distance))).join(" ")} />;
      })}
      {axes.map(({ id, angle }) => {
        const end = point(angle, radius);
        return <line key={id} x1={center.x} y1={center.y} x2={end.x} y2={end.y} />;
      })}
    </g>
    {spotlightAxis && (
      <g className="tm-skill-radar-spotlight" aria-hidden="true" pointerEvents="none">
        <line
          className="tm-skill-radar-ray"
          x1={center.x}
          y1={center.y}
          x2={point(spotlightAxis.angle, radius + 6).x}
          y2={point(spotlightAxis.angle, radius + 6).y}
        />
        <circle
          className="tm-skill-radar-ray-tip"
          cx={point(spotlightAxis.angle, radius).x}
          cy={point(spotlightAxis.angle, radius).y}
          r={4}
        />
      </g>
    )}
    <g className="tm-skill-radar-series" aria-hidden="true" pointerEvents="none">
      {seriesOutline(axes.map(axis => axis.animatedStandardPoint), "standard", "none")}
      {seriesOutline(axes.map(axis => axis.animatedActualPoint), "actual", `url(#${gradientId})`)}
    </g>
    <g className="tm-skill-radar-ticks" aria-hidden="true" pointerEvents="none">
      {skillLevels.map((level, index) => <text key={level} x={center.x + 9}
        y={center.y - levelSpacing * (index + 1) - 4}>{level}</text>)}
    </g>
    {axes.map(({ id, name, angle, label, standard, actual }) => {
      const overlap = standard && actual && standard.x === actual.x && standard.y === actual.y;
      return <g key={id} className="tm-skill-radar-axis" role="button" tabIndex={0} aria-label={name} aria-haspopup="dialog"
        data-active={selectedSkill === id}
        onPointerEnter={() => setHoveredAxis(id)}
        onPointerLeave={() => setHoveredAxis(current => current === id ? "" : current)}
        onFocus={() => setHoveredAxis(id)}
        onBlur={() => setHoveredAxis(current => current === id ? "" : current)}
        onClick={event => { event.currentTarget.focus(); onSelect(id); }}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!event.repeat) onSelect(id);
          }
        }}>
        <title>{name}</title>
        <line x1={point(angle, 18).x} y1={point(angle, 18).y} x2={label.x} y2={label.y}
          stroke="transparent" strokeWidth="12" aria-hidden="true" />
        <rect className="tm-skill-radar-label-hit" x={label.left} y={label.y - labelHeight / 2}
          width={label.width} height={labelHeight} rx="5" fill="transparent" aria-hidden="true" />
        {(["standard", "actual"] as const).map(series => {
          const isStandard = series === "standard";
          const vertex = isStandard ? standard : actual;
          if (!vertex) return null;
          const canDrag = isStandard ? editable : canAssess;
          const ring = overlap && isStandard;
          const dragging = preview?.skillId === id && preview.series === series && preview.dragging;
          const activeRipple = ripples.find(entry => entry.skillId === id && entry.series === series);
          return <g key={series} className="tm-skill-radar-vertex" data-vertex={series} data-editable={canDrag}
            data-dragging={dragging} aria-hidden="true"
            onPointerDown={canDrag ? event => beginDrag(event, id, series, angle, vertex.level) : undefined}
            onPointerMove={canDrag ? moveDrag : undefined} onPointerUp={canDrag ? endDrag : undefined}
            onPointerCancel={canDrag ? cancelDrag : undefined} onLostPointerCapture={canDrag ? cancelDrag : undefined}
            onClick={canDrag ? event => event.stopPropagation() : undefined}>
            {activeRipple && (
              <>
                <circle
                  key={`${activeRipple.id}-a`}
                  className="tm-skill-radar-ripple"
                  data-tone={activeRipple.tone}
                  cx={vertex.x}
                  cy={vertex.y}
                  r={6}
                  pointerEvents="none"
                />
                <circle
                  key={`${activeRipple.id}-b`}
                  className="tm-skill-radar-ripple tm-skill-radar-ripple--outer"
                  data-tone={activeRipple.tone}
                  cx={vertex.x}
                  cy={vertex.y}
                  r={6}
                  pointerEvents="none"
                />
              </>
            )}
            <circle cx={vertex.x} cy={vertex.y} r={overlap && !ring ? 6 : 10} fill={ring ? "none" : "transparent"}
              stroke={ring ? "transparent" : undefined} strokeWidth={ring ? 8 : undefined} pointerEvents={ring ? "stroke" : undefined} />
            <circle cx={vertex.x} cy={vertex.y} r={isStandard ? overlap ? 8 : 3.6 : 4.6}
              data-series={series} data-level={vertex.level} pointerEvents="none"
              fill={isStandard ? "var(--radar-standard)" : "var(--radar-actual)"} stroke="var(--hr-surface)"
              strokeWidth={isStandard ? 1.5 : 2} />
            {dragging && <text x={vertex.x + 12} y={vertex.y} dominantBaseline="middle" pointerEvents="none"
              className="tm-skill-radar-drag-level">{vertex.level}</text>}
          </g>;
        })}
        <text x={label.x} y={label.y} textAnchor={label.anchor} dominantBaseline="central" className="tm-skill-radar-label"
          fontSize={labelFontSize} textLength={label.textLength} lengthAdjust={label.textLength ? "spacingAndGlyphs" : undefined}
          pointerEvents="none" aria-hidden="true">{name}</text>
      </g>;
    })}
  </svg>;
}
