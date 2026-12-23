"use client";

import { easeInOut } from "motion";
import {
  type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
} from "react";
import {
  buildCatmullRomPath, buildCometTrailPath, type Point2D, resampleSeries, samplePolylineAt,
} from "../../../../lib/mobile/catmullRom";
import { clamp, createSpring, lerp, type SpringState, stepSpring } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import { SegmentedControl } from "./SegmentedControl";
import "./drum-balance.css";

export type DrumSeriesItem = {
  id: string;
  label: string;
  prefix?: string;
  suffix?: string;
  decimals: 0 | 2;
  deltaText: string;
  deltaDetail?: string;
  deltaTone: "positive" | "warning" | "danger" | "neutral";
  points: readonly { label: string; value: number }[];
  footnote?: string;
};

export type DrumBalanceCardProps = {
  eyebrow?: string;
  title: string;
  series: readonly DrumSeriesItem[];
  initialSeriesId?: string;
  onSeriesChange?: (id: string) => void;
  autoCycle?: boolean;
  className?: string;
};

const CELL_H = 44;
const FACE_STEP_DEG = 80;
const RADIUS = CELL_H * 0.60;
const PERSPECTIVE = Math.round(CELL_H / 0.45);
const CASCADE_MS = 45;
const ROLL_SPRING = { response: 0.66, dampingFraction: 0.58 };
const SCRUB_ROLL_SPRING = { response: 0.30, dampingFraction: 0.82 };
const CURVE_SPRING = { response: 0.78, dampingFraction: 0.84 };
const FOLLOW_SPRING = { response: 0.22, dampingFraction: 0.86 };
const RETURN_SPRING = { response: 0.60, dampingFraction: 0.80 };
const COMET_MS = 1050;
const COMET_TAIL = 0.20;
const AUTO_INTERVAL_MS = 1700;
const SELECT_PAUSE_MS = 3600;
const SCRUB_PAUSE_MS = 6000;
const RELEASE_PAUSE_MS = 2600;

const CHART_W = 326;
const CHART_H = 118;
const PLOT_LEFT = 6;
const PLOT_RIGHT = 310;
const PLOT_INSET_Y = 14;
const PLOT_SPAN_Y = CHART_H - 2 * PLOT_INSET_Y;
const FACE_OFFSETS = [-1, 0, 1, 2];

const formatters = {
  0: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

function buildTrend(points: DrumSeriesItem["points"]) {
  const values = resampleSeries(points.map((point) => point.value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const amounts = values.map((y, index) => ({
    x: lerp(PLOT_LEFT, PLOT_RIGHT, index / (values.length - 1)), y,
  }));
  const plot = amounts.map(({ x, y }) => ({
    x,
    y: max === min ? CHART_H / 2 : PLOT_INSET_Y + ((max - y) / (max - min)) * PLOT_SPAN_Y,
  }));
  return { amounts, plot, path: buildCatmullRomPath(plot) };
}

function areaPath(line: string): string {
  return `${line} L ${PLOT_RIGHT} ${CHART_H} L ${PLOT_LEFT} ${CHART_H} Z`;
}

function mod10(digit: number): number {
  return ((digit % 10) + 10) % 10;
}

type DigitRoll = {
  spring: SpringState;
  faces: NodeListOf<HTMLSpanElement>;
  startsAt: number;
};

function paintDigit({ spring, faces }: DigitRoll) {
  const base = Math.floor(spring.value);
  faces.forEach((face, index) => {
    const number = base + FACE_OFFSETS[index];
    const delta = number - spring.value;
    const angle = delta * FACE_STEP_DEG;
    const angleRad = angle * Math.PI / 180;
    const depth = Math.max(0, Math.cos(angleRad));
    const scale = 0.86 + 0.14 * depth;
    const opacity = Math.abs(delta) < 1.12 ? Math.pow(depth, 1.6) : 0;
    const digit = String(mod10(number));
    if (face.textContent !== digit) face.textContent = digit;
    face.style.transform = `translate3d(0, ${Math.sin(angleRad) * RADIUS}px, 0) rotateX(${-angle}deg) scale(${scale})`;
    face.style.opacity = String(opacity);
  });
}

function createDrumMotion(
  svg: SVGSVGElement,
  readout: HTMLSpanElement,
  initialPlot: readonly Point2D[],
  initialAmount: number,
  initialSeriesId: string,
  initialU: number,
) {
  // The SVG layers and the digit slots belong to this card's mounted markup.
  const line = svg.querySelector('[data-part="line"]')!;
  const area = svg.querySelector('[data-part="area"]')!;
  const marker = svg.querySelector('[data-part="marker"]')!;
  const guide = svg.querySelector('[data-part="guide"]')!;
  const comet = svg.querySelector('[data-part="comet"]')!;
  const trail = svg.querySelector('[data-part="trail"]')!;
  const head = svg.querySelector('[data-part="head"]')!;
  const curve = initialPlot.map(({ y }) => createSpring(y));
  const dot = createSpring(initialU);
  let rolls = new Map<string, DigitRoll>();
  let plot = initialPlot;
  let drawn = initialPlot;
  let previousAmount = initialAmount;
  let seriesId = initialSeriesId;
  let scrubbing = false;
  let cometStart: number | undefined;
  let frame: number | undefined;
  let lastFrame = 0;

  function paintTrend(now: number, curveChanged: boolean, dotMoved: boolean): boolean {
    if (curveChanged) {
      drawn = plot.map(({ x }, index) => ({ x, y: curve[index].value }));
      const path = buildCatmullRomPath(drawn);
      line.setAttribute("d", path);
      area.setAttribute("d", areaPath(path));
    }
    if (curveChanged || dotMoved) {
      const dotPoint = samplePolylineAt(drawn, dot.value);
      marker.setAttribute("transform", `translate(${dotPoint.x} ${dotPoint.y})`);
      guide.setAttribute("transform", `translate(${dotPoint.x} 0)`);
    }

    if (cometStart === undefined) return false;
    const elapsed = (now - cometStart) / COMET_MS;
    if (elapsed >= 1) {
      cometStart = undefined;
      comet.setAttribute("opacity", "0");
      return false;
    }
    const u = easeInOut(clamp(elapsed, 0, 1));
    const headPoint = samplePolylineAt(drawn, u);
    trail.setAttribute("d", buildCometTrailPath(drawn, u, COMET_TAIL));
    head.setAttribute("transform", `translate(${headPoint.x} ${headPoint.y})`);
    comet.setAttribute("opacity", String(Math.sin(Math.PI * u)));
    return true;
  }

  function tick(now: number) {
    const dt = (now - lastFrame) / 1000;
    const previousU = dot.value;
    let active = stepSpring(dot, dt, scrubbing ? FOLLOW_SPRING : RETURN_SPRING);
    let curveChanged = false;
    for (const point of curve) {
      const previousY = point.value;
      active = stepSpring(point, dt, CURVE_SPRING) || active;
      curveChanged ||= previousY !== point.value;
    }

    const spec = scrubbing ? SCRUB_ROLL_SPRING : ROLL_SPRING;
    for (const roll of rolls.values()) {
      const { spring, startsAt } = roll;
      if (spring.value === spring.target && spring.velocity === 0) continue;
      if (now < startsAt) {
        active = true;
        continue;
      }
      active = stepSpring(spring, (now - Math.max(lastFrame, startsAt)) / 1000, spec) || active;
      paintDigit(roll);
    }
    lastFrame = now;
    active = paintTrend(now, curveChanged, dot.value !== previousU) || active;
    frame = active ? requestAnimationFrame(tick) : undefined;
  }

  function update(nextPlot: readonly Point2D[], id: string, amount: number, scrubU: number | null) {
    const now = performance.now();
    const rising = amount >= previousAmount;
    const following = scrubU !== null;
    const nextRolls = new Map<string, DigitRoll>();

    readout.querySelectorAll<HTMLSpanElement>("[data-digit]").forEach((cell, digitIndex) => {
      const key = cell.getAttribute("data-place")!;
      const nextDigit = Number(cell.dataset.digit);
      const last = rolls.get(key);
      const spring = last?.spring ?? createSpring(nextDigit);
      const previous = Math.round(spring.target);
      const prevDigit = mod10(previous);
      let step = ((nextDigit - prevDigit) % 10 + 10) % 10;
      if (step > 5 || (step === 5 && !rising)) step -= 10;
      const retarget = step !== 0 || (following && !scrubbing);
      const startsAt = retarget ? now + (following ? 0 : CASCADE_MS * digitIndex) : last?.startsAt ?? now;
      spring.target = previous + step;
      const roll = { spring, faces: cell.querySelectorAll("span"), startsAt };
      nextRolls.set(key, roll);
      paintDigit(roll);
    });

    rolls = nextRolls;
    previousAmount = amount;
    scrubbing = following;
    dot.target = scrubU ?? 1;
    nextPlot.forEach(({ y }, index) => { curve[index].target = y; });
    const plotChanged = plot !== nextPlot;
    plot = nextPlot;
    if (seriesId !== id) {
      seriesId = id;
      cometStart = now;
    }

    if (plotChanged) paintTrend(now, true, true);
    if (frame === undefined) {
      lastFrame = now;
      tick(now);
    }
  }

  paintTrend(performance.now(), false, true);
  return {
    update,
    stop() {
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
  };
}

export function DrumBalanceCard({
  eyebrow, title, series, initialSeriesId, onSeriesChange, autoCycle = false, className,
}: DrumBalanceCardProps) {
  const reducedMotion = useReducedMotion();
  const cardId = useId();
  const [selectedId, setSelectedId] = useState(initialSeriesId ?? series[0]?.id);
  const [scrubU, setScrubU] = useState<number | null>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const chartRef = useRef<SVGSVGElement>(null);
  const pointerId = useRef<number | null>(null);
  const animateRef = useRef<ReturnType<typeof createDrumMotion> | null>(null);
  const scheduleCycle = useRef<((delay: number) => void) | null>(null);

  const selected = series.find((item) => item.id === selectedId) ?? series.at(0);
  const activeId = selected?.id;
  const cycleIndex = useRef(activeId);
  useLayoutEffect(() => { cycleIndex.current = activeId; }, [activeId]);
  const data = selected?.points;
  const trend = useMemo(() => {
    const current = series.find((item) => item.id === selectedId) ?? series.at(0);
    return buildTrend(current?.points ?? []);
  }, [series, selectedId]);
  const latest = data?.at(-1)?.value;
  const amount = scrubU === null || !data?.length ? latest : data[Math.round(scrubU * (data.length - 1))].value;
  const number = selected && amount !== undefined ? formatters[selected.decimals].format(Math.abs(amount)) : "";
  const prefix = `${amount !== undefined && amount < 0 ? "-" : ""}${selected?.prefix ?? ""}`;
  const suffix = selected?.suffix ?? "";
  const valueText = amount === undefined ? "暂无数据" : `${prefix}${number}${suffix}`;
  const u = scrubU ?? 1;
  const lastIndex = (data?.length ?? 0) - 1;
  const scrubbable = lastIndex > 0;
  const nodeLabel = data?.[Math.round(u * lastIndex)]?.label;

  useLayoutEffect(() => () => {
    animateRef.current?.stop();
    animateRef.current = null;
  }, []);

  useLayoutEffect(() => {
    const svg = chartRef.current;
    const readout = readoutRef.current;
    if (reducedMotion || !svg || !readout || amount === undefined || activeId === undefined) {
      animateRef.current?.stop();
      animateRef.current = null;
      return;
    }
    animateRef.current ??= createDrumMotion(svg, readout, trend.plot, amount, activeId, scrubU ?? 1);
    animateRef.current.update(trend.plot, activeId, amount, scrubU);
  }, [activeId, amount, reducedMotion, scrubU, trend]);

  useEffect(() => {
    if (!autoCycle || series.length < 2) return;

    let timer: number | undefined;
    function schedule(delay: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (pointerId.current !== null) {
          schedule(SCRUB_PAUSE_MS);
          return;
        }
        setScrubU(null);
        const index = series.findIndex((item) => item.id === cycleIndex.current);
        const next = series[(index + 1) % series.length].id;
        setSelectedId(next);
        onSeriesChange?.(next);
        schedule(AUTO_INTERVAL_MS);
      }, delay);
    }
    scheduleCycle.current = schedule;
    schedule(AUTO_INTERVAL_MS);
    return () => {
      window.clearTimeout(timer);
      scheduleCycle.current = null;
    };
  }, [autoCycle, onSeriesChange, series]);

  function selectSeries(id: string) {
    scheduleCycle.current?.(SELECT_PAUSE_MS);
    setScrubU(null);
    setSelectedId(id);
    onSeriesChange?.(id);
  }

  function trackPointer(event: PointerEvent<HTMLDivElement>) {
    if (pointerId.current !== event.pointerId) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width === 0) return;
    const x = (event.clientX - left) * CHART_W / width;
    setScrubU(clamp((x - PLOT_LEFT) / (PLOT_RIGHT - PLOT_LEFT), 0, 1));
    scheduleCycle.current?.(SCRUB_PAUSE_MS);
  }

  function startScrub(event: PointerEvent<HTMLDivElement>) {
    if (!scrubbable || event.button !== 0 || pointerId.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerId.current = event.pointerId;
    trackPointer(event);
  }

  function endScrub(event: PointerEvent<HTMLDivElement>) {
    if (pointerId.current !== event.pointerId) return;
    pointerId.current = null;
    setScrubU(null);
    scheduleCycle.current?.(RELEASE_PAUSE_MS);
  }

  function scrubByKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!scrubbable) return;
    let index = Math.round(u * lastIndex);
    switch (event.key) {
      case "ArrowDown":
      case "ArrowLeft": index -= 1; break;
      case "ArrowUp":
      case "ArrowRight": index += 1; break;
      case "Home": index = 0; break;
      case "End": index = lastIndex; break;
      default: return;
    }
    event.preventDefault();
    setScrubU(clamp(index, 0, lastIndex) / lastIndex);
    scheduleCycle.current?.(SELECT_PAUSE_MS);
  }

  const decimalAt = number.indexOf(".");
  const radix = decimalAt < 0 ? number.length : decimalAt;
  const { plot, path } = trend;
  const initialDot = samplePolylineAt(plot, reducedMotion ? u : 1);
  const lineId = `${cardId}-line`;
  const areaId = `${cardId}-area`;
  const guideId = `${cardId}-guide`;

  return (
    <section
      aria-labelledby={`${cardId}-title`}
      className={["m-drum-balance", className].filter(Boolean).join(" ")}
      data-tone={selected?.deltaTone}
    >
      <header className="m-drum-balance__header">
        <div>
          {eyebrow && <p className="m-drum-balance__eyebrow">{eyebrow}</p>}
          <h2 className="m-drum-balance__title" id={`${cardId}-title`}>{title}</h2>
        </div>
        {selected?.footnote && <p className="m-drum-balance__footnote">{selected.footnote}</p>}
      </header>
      <span
        className="m-drum-balance__readout"
        ref={readoutRef}
        style={{
          "--drum-cell-height": `${CELL_H}px`,
          "--drum-perspective": `${PERSPECTIVE}px`,
          "--drum-value-width": Math.max(1, number.length * 0.62 + (prefix.length + suffix.length) * 0.7),
        } as CSSProperties}
      >
        {reducedMotion || amount === undefined ? valueText : (
          <>
            <span className="sr-only">{valueText}</span>
            <span aria-hidden="true" className="m-drum-balance__slots">
              {prefix && <span className="m-drum-balance__affix">{prefix}</span>}
              {Array.from(number, (character, index) => {
                const place = index - radix;
                if (character === "," || character === ".") {
                  return <span className="m-drum-balance__separator" key={place}>{character}</span>;
                }
                return (
                  <span
                    className="m-drum-balance__digit"
                    data-digit={character}
                    data-fraction={index > radix || undefined}
                    data-place={place}
                    key={place}
                  >
                    {FACE_OFFSETS.map((offset) => (
                      <span className="m-drum-balance__face" key={offset}>{offset === 0 ? character : ""}</span>
                    ))}
                  </span>
                );
              })}
              {suffix && <span className="m-drum-balance__affix">{suffix}</span>}
            </span>
          </>
        )}
      </span>
      {selected?.deltaText && <div className="m-drum-balance__change"><span className="m-drum-balance__delta">{selected.deltaText}</span>
        {selected.deltaDetail && <small>{selected.deltaDetail}</small>}</div>}
      {amount !== undefined && (
        <div
          aria-label={scrubbable ? `${title}走势` : undefined}
          aria-valuemax={scrubbable ? 100 : undefined}
          aria-valuemin={scrubbable ? 0 : undefined}
          aria-valuenow={scrubbable ? Math.round(u * 100) : undefined}
          aria-valuetext={scrubbable ? [nodeLabel, valueText].filter(Boolean).join("，") : undefined}
          className="m-drum-balance__chart"
          onBlur={() => { if (pointerId.current === null) setScrubU(null); }}
          onKeyDown={scrubByKey}
          onLostPointerCapture={endScrub}
          onPointerCancel={endScrub}
          onPointerDown={startScrub}
          onPointerMove={trackPointer}
          onPointerUp={endScrub}
          role={scrubbable ? "slider" : undefined}
          tabIndex={scrubbable ? 0 : undefined}
        >
          <svg
            aria-hidden="true"
            className="m-drum-balance__plot"
            preserveAspectRatio="none"
            ref={chartRef}
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          >
            <defs>
              <path d={path} data-part="line" id={lineId} />
              <linearGradient id={areaId} gradientUnits="userSpaceOnUse" x2="0" y2={CHART_H}>
                <stop offset="0" stopColor="var(--drum-accent)" stopOpacity="0.27" />
                <stop offset="0.65" stopColor="var(--drum-accent)" stopOpacity="0.06" />
                <stop offset="1" stopColor="var(--drum-accent)" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={guideId} gradientUnits="userSpaceOnUse" x2="0" y2={CHART_H}>
                <stop offset="0" stopColor="var(--m-ink)" stopOpacity="0" />
                <stop offset="0.5" stopColor="var(--m-ink)" stopOpacity="0.28" />
                <stop offset="1" stopColor="var(--m-ink)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[24, CHART_H / 2, 94].map((y) => (
              <line key={y} x1="8" x2="318" y1={y} y2={y} stroke="var(--m-hairline)" strokeWidth="0.8" />
            ))}
            <path d={areaPath(path)} data-part="area" fill={`url(#${areaId})`} />
            <use className="m-drum-balance__glow" href={`#${lineId}`} fill="none" stroke="var(--drum-accent)" strokeWidth="5" />
            <use href={`#${lineId}`} fill="none" stroke="var(--drum-accent)" strokeWidth="2.3" />
            {!reducedMotion && (
              <g className="m-drum-balance__comet" data-part="comet" opacity="0">
                <path data-part="trail" fill="none" stroke="var(--m-surface)" strokeWidth="2.4" opacity="0.8" />
                <g data-part="head" fill="var(--m-surface)">
                  <circle className="m-drum-balance__halo" r="7" />
                  <circle r="2.6" />
                </g>
              </g>
            )}
            <line
              data-part="guide"
              opacity={scrubU === null ? 0 : 1}
              stroke={`url(#${guideId})`}
              transform={`translate(${initialDot.x} 0)`}
              y2={CHART_H}
            />
            <g data-part="marker" transform={`translate(${initialDot.x} ${initialDot.y})`}>
              {!reducedMotion && (
                <circle className="m-drum-balance__pulse" fill="none" r="5" stroke="var(--drum-accent)" strokeWidth="1.2" />
              )}
              <circle className="m-drum-balance__halo" fill="var(--drum-accent)" r="10" />
              <circle fill="var(--drum-accent)" r="4.5" />
              <circle fill="var(--m-surface)" r="2" />
            </g>
          </svg>
          {scrubbable && (
            <span aria-hidden="true" className="m-drum-balance__chart-label">
              {scrubU === null ? "左右拖动查看走势" : nodeLabel}
            </span>
          )}
        </div>
      )}
      {series.length > 1 && activeId !== undefined && (
        <div onClickCapture={(event) => {
          if ((event.target as Element).closest('[role="tab"][aria-selected="true"]')) {
            scheduleCycle.current?.(SELECT_PAUSE_MS);
          }
        }}>
          <SegmentedControl
            ariaLabel={`${title}周期`}
            onChange={selectSeries}
            options={series.map(({ id, label }) => ({ value: id, label }))}
            value={activeId}
          />
        </div>
      )}
    </section>
  );
}
