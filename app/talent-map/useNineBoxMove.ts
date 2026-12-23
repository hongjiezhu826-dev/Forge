"use client";

import { useEffect, useRef, useState, type DragEvent, type PointerEvent, type MouseEvent } from "react";
import type { NineBoxAssessment } from "../../db/talentMap/nineBox";
import { cellOf, nineBoxCells, unassessedTarget, type NineBoxDropTarget, type NineBoxMember } from "../../lib/talent/nineBox";
import { mapFetch, message } from "./client";

type TouchStart = { id: number; x: number; y: number; moved: boolean };

export function useNineBoxMove(canEdit: boolean,
  onSaved: (id: string, assessment: NineBoxAssessment, destination: string) => void) {
  const cells = nineBoxCells;
  const grid = useRef<HTMLDivElement>(null);
  const dragged = useRef<NineBoxMember | null>(null);
  const touch = useRef<TouchStart | null>(null);
  const skipClick = useRef(false);
  const [picked, setPicked] = useState<NineBoxMember | null>(null);
  const [over, setOver] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function cancel() {
    dragged.current = null;
    touch.current = null;
    setOver("");
    setPicked(null);
  }

  useEffect(() => {
    if (!picked) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [picked]);

  function pick(member: NineBoxMember) {
    if (!canEdit || saving) return;
    setStatus("");
    setError("");
    setPicked(picked?.id === member.id ? null : member);
    grid.current?.scrollIntoView?.({ block: "nearest" });
  }

  async function move(member: NineBoxMember, target: NineBoxDropTarget) {
    cancel();
    if (!canEdit || saving || cellOf(member.assessment) === target.key) return;
    setSaving(true);
    setStatus("正在保存…");
    setError("");
    try {
      const assessment = await mapFetch<NineBoxAssessment>("/api/talent-map/nine-box", {
        action: "move", employeeId: member.id, version: member.assessment?.version ?? 0,
        x: target.x, y: target.y,
      });
      onSaved(member.id, assessment, target.key);
      setStatus(member.name + " · " + target.label + "，已保存");
    } catch (cause) {
      setStatus("");
      setError(message(cause));
    } finally {
      setSaving(false);
    }
  }

  function destination(event: PointerEvent): NineBoxDropTarget | undefined {
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-nine-target]");
    if (!element || !grid.current?.contains(element)) return;
    if (element.dataset.nineTarget === unassessedTarget.key) return unassessedTarget;
    return cells.find(cell => cell.key === element.dataset.nineTarget);
  }

  function source(member: NineBoxMember, handle = false) {
    if (!canEdit || saving) return {};
    return {
      draggable: true,
      onDragStart(event: DragEvent) {
        touch.current = null;
        dragged.current = member;
        setPicked(null);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-forge-nine-box", member.id);
      },
      onDragEnd: cancel,
      onPointerDown(event: PointerEvent<HTMLElement>) {
        skipClick.current = false;
        if (event.pointerType === "mouse" || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const start = touch.current;
        if (!start || start.id !== event.pointerId) return;
        if (!start.moved && Math.hypot(event.clientX-start.x, event.clientY-start.y) < 7) return;
        start.moved = true;
        setOver(destination(event)?.key ?? "");
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const start = touch.current;
        if (!start || start.id !== event.pointerId) return;
        touch.current = null;
        if (!start.moved && !handle) return;
        // Touch users can tap the handle instead of dragging. Some browsers
        // suppress the synthetic click immediately after a captured drag.
        skipClick.current = true;
        if (!start.moved) {
          pick(member);
          return;
        }
        const target = destination(event);
        if (target) void move(member, target);
        else cancel();
      },
      onPointerCancel() { if (touch.current && !dragged.current) cancel(); },
      onClickCapture(event: MouseEvent) {
        if (skipClick.current && event.detail) {
          event.stopPropagation();
          event.preventDefault();
          skipClick.current = false;
        }
      },
    };
  }

  function dropZone(cell: NineBoxDropTarget) {
    return {
      "data-nine-target": cell.key,
      "data-drop-active": over === cell.key || undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!dragged.current || !canEdit || saving) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(cell.key);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setOver(current => current === cell.key ? "" : current);
      },
      onDrop(event: DragEvent) {
        if (!dragged.current) return;
        event.preventDefault();
        void move(dragged.current, cell);
      },
    };
  }

  return { cells, grid, source, dropZone, picked, pick, cancel, saving, status, error,
    clear() { cancel(); setStatus(""); setError(""); },
    choose(cell: NineBoxDropTarget, select: () => void) {
      if (picked) void move(picked, cell);
      else select();
    },
  };
}
