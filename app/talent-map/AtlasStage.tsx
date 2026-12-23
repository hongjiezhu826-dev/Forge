"use client";
import { CardButton } from "../components/ui/CardButton";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

function Tracks() {
  const layer = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = layer.current;
    const stage = canvas?.parentElement;
    if (!canvas || !stage) return;
    let frame = 0;
    function draw() {
      if (!canvas || !stage) return;
      const origin = stage.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.round(origin.width * scale);
      canvas.height = Math.round(origin.height * scale);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(scale, scale);
      const hub = stage
        .querySelector<HTMLElement>("[data-hub]")
        ?.getBoundingClientRect();
      if (!hub) return;
      const vertical =
        getComputedStyle(stage).getPropertyValue("--atlas-vertical").trim() ===
        "1";
      const rightHub = hub.right - origin.left,
        leftHub = hub.left - origin.left,
        hubY = hub.top - origin.top + hub.height / 2;
      for (const station of stage.querySelectorAll<HTMLElement>(
        "[data-station]",
      )) {
        const box = station.getBoundingClientRect();
        const side = station.dataset.station;
        const ink = getComputedStyle(station)
          .getPropertyValue("--track")
          .trim();
        context.strokeStyle = ink;
        context.fillStyle = ink;
        context.lineWidth = 1.65;
        context.setLineDash(side === "external" ? [4, 4] : []);
        context.beginPath();
        let sx: number, sy: number, ex: number, ey: number;
        if (vertical) {
          sx = leftHub;
          sy = hubY;
          ex = box.left - origin.left;
          ey = box.top - origin.top + box.height / 2;
          const rail = Math.max(4, Math.min(sx, ex) - (side === "external" ? 14 : 8));
          context.moveTo(sx, sy);
          context.lineTo(rail, sy);
          context.lineTo(rail, ey);
          context.lineTo(ex, ey);
        } else {
          const left = box.left < hub.left;
          sx = left ? leftHub : rightHub;
          sy = hubY;
          ex = (left ? box.right : box.left) - origin.left;
          ey = box.top - origin.top + box.height / 2;
          const middle = (sx + ex) / 2;
          context.moveTo(sx, sy);
          context.lineTo(middle, sy);
          context.lineTo(middle, ey);
          context.lineTo(ex, ey);
        }
        context.stroke();
        context.setLineDash([]);
        for (const [x, y] of [
          [sx, sy],
          [ex, ey],
        ]) {
          context.beginPath();
          context.arc(x, y, 2.8, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(stage);
    const observeNodes = () => {
      stage
        .querySelectorAll("[data-hub],[data-station],.atlas-lane")
        .forEach((node) => observer.observe(node));
      schedule();
    };
    const changes = new MutationObserver(observeNodes);
    changes.observe(stage, { childList: true, subtree: true });
    observeNodes();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      changes.disconnect();
    };
  }, []);
  return <canvas aria-hidden="true" className="atlas-tracks" ref={layer} />;
}

export function AtlasStage({
  hub,
  left,
  right,
}: {
  hub: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      className="atlas-stage"
      data-sides={
        left && right ? "both" : left ? "left" : right ? "right" : "none"
      }
    >
      <Tracks />
      <div className="atlas-hub-slot">{hub}</div>
      {left && <div className="atlas-lane atlas-lane--left">{left}</div>}
      {right && <div className="atlas-lane atlas-lane--right">{right}</div>}
    </div>
  );
}

export function Hub({
  icon,
  label,
  title,
  subtitle,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  title: string;
  subtitle?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="atlas-hub-meta">
        <i aria-hidden="true">{icon}</i>
        {label}
      </span>
      <strong>{title}</strong>
      {subtitle && <small>{subtitle}</small>}
      {onClick && (
        <ChevronRight
          className="atlas-hub-arrow"
          size={15}
          aria-hidden="true"
        />
      )}
    </>
  );
  return onClick ? (
    <CardButton
      type="button"
      data-hub=""
      className="atlas-hub"
      aria-label={title}
      onClick={onClick}
    >
      {content}
    </CardButton>
  ) : (
    <div data-hub="" className="atlas-hub">
      {content}
    </div>
  );
}

export function Station({
  type,
  icon,
  label,
  count,
  onClick,
}: {
  type: "internal" | "external" | "organization";
  icon: ReactNode;
  label: string;
  count?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="atlas-station-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
      {count !== undefined && <small>{count}</small>}
      {onClick && (
        <ChevronRight
          size={13}
          className="atlas-station-next"
          aria-hidden="true"
        />
      )}
    </>
  );
  return onClick ? (
    <CardButton
      type="button"
      className="atlas-station"
      data-station={type}
      onClick={onClick}
    >
      {content}
    </CardButton>
  ) : (
    <div className="atlas-station" data-station={type}>
      {content}
    </div>
  );
}
