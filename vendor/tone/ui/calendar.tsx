"use client";

import {
  addDays as dfAddDays,
  addMonths as dfAddMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format as dfFormat,
  isSameMonth,
  isValid as dfIsValid,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import type { ToneLocale } from "../format";
import { TONE_ICON_STROKE } from "../icons";
import {
  resolveToneTransition,
  TONE_ENTER_TRANSITION,
  TONE_EXIT_TRANSITION,
} from "../motion-tokens";
import { triggerToneHaptic, useToneLocale, useToneMotionMode } from "../runtime";
import { ToneTransitionPanel } from "./transition-panel";

export interface ToneCalendarRange {
  from?: string;
  to?: string;
}

export interface ToneCalendarProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "defaultValue" | "onChange"
> {
  /** Single-date or range selection mode (default `"single"`). */
  mode?: "single" | "range";
  /** Controlled ISO date string (`YYYY-MM-DD`) in single mode. */
  value?: string;
  /** Initial uncontrolled ISO date string (`YYYY-MM-DD`) in single mode. */
  defaultValue?: string;
  onChange?: (isoDate: string) => void;
  /** Controlled ISO date range in range mode. */
  rangeValue?: ToneCalendarRange;
  /** Initial uncontrolled range in range mode. */
  defaultRangeValue?: ToneCalendarRange;
  onRangeChange?: (range: ToneCalendarRange) => void;
  minDate?: string;
  maxDate?: string;
  isDateDisabled?: (isoDate: string) => boolean;
  /** First day of week: `0` = Sunday, `1` = Monday (defaults to `1` for `zh`, `0` for `en`). */
  weekStartsOn?: 0 | 1;
  showTodayButton?: boolean;
  /** Render borderless without outer card chrome (for embedding inside popovers or sheets). */
  embedded?: boolean;
  /** Enlarged touch targets for bottom sheets and mobile surfaces. */
  touch?: boolean;
  locale?: ToneLocale;
  className?: string;
}

function parseIsoDate(iso?: string): { year: number; month: number; day: number } | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const dt = parseISO(iso);
  if (!dfIsValid(dt) || dt.getFullYear() < 1900) return null;
  return { year: dt.getFullYear(), month: dt.getMonth(), day: dt.getDate() };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return dfFormat(new Date(year, month, day), "yyyy-MM-dd");
}

function addMonthsClamped(year: number, month: number, day: number, deltaMonths: number): Date {
  return dfAddMonths(new Date(year, month, day), deltaMonths);
}

const SSR_FALLBACK_VIEW = { year: 2026, month: 0 };
const SSR_FALLBACK_ISO = "2026-01-01";

type CalendarPanelView = "days" | "months" | "years";

/**
 * Standalone interactive calendar primitive with real roving-tabindex keyboard grid navigation,
 * quick month/year jump picker, configurable week start, single & range modes, and bilingual labels.
 */
export const ToneCalendar = React.forwardRef<HTMLDivElement, ToneCalendarProps>(
  function ToneCalendar(
    {
      mode = "single",
      value: controlledValue,
      defaultValue,
      onChange,
      rangeValue: controlledRange,
      defaultRangeValue,
      onRangeChange,
      minDate,
      maxDate,
      isDateDisabled,
      weekStartsOn: weekStartsOnProp,
      showTodayButton = true,
      embedded = false,
      touch = false,
      locale: localeProp,
      className = "",
      style,
      ...rest
    },
    ref
  ) {
    const locale = useToneLocale(localeProp);
    const motionMode = useToneMotionMode();
    const isZh = locale === "zh";
    const weekStartsOn: 0 | 1 = weekStartsOnProp ?? (isZh ? 1 : 0);

    // Compute local calendar "today" post-mount to avoid UTC-server vs client-timezone SSR hydration mismatches.
    const [today, setToday] = React.useState<{
      year: number;
      month: number;
      day: number;
      iso: string;
    } | null>(null);

    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(defaultValue ?? "");
    const isSingleControlled = controlledValue !== undefined;
    const activeValue = isSingleControlled ? controlledValue : uncontrolledValue;

    const [uncontrolledRange, setUncontrolledRange] = React.useState<ToneCalendarRange>(
      () => defaultRangeValue ?? {}
    );
    const isRangeControlled = controlledRange !== undefined;
    const activeRange = isRangeControlled ? controlledRange : uncontrolledRange;

    const [hoverIso, setHoverIso] = React.useState<string | null>(null);
    const [panelView, setPanelView] = React.useState<CalendarPanelView>("days");
    const [slideDir, setSlideDir] = React.useState(1);

    const anchorIso = mode === "range" ? (activeRange.from ?? activeRange.to ?? "") : activeValue;
    const parsedAnchor = React.useMemo(() => parseIsoDate(anchorIso), [anchorIso]);
    const userNavigatedRef = React.useRef(false);

    const [view, setView] = React.useState<{ year: number; month: number }>(() => ({
      year: parsedAnchor?.year ?? SSR_FALLBACK_VIEW.year,
      month: parsedAnchor?.month ?? SSR_FALLBACK_VIEW.month,
    }));

    const [focusedIso, setFocusedIso] = React.useState<string>(() =>
      parsedAnchor ? anchorIso : SSR_FALLBACK_ISO
    );
    const cellRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

    const initialHasAnchorRef = React.useRef(Boolean(parsedAnchor));
    React.useEffect(() => {
      const now = new Date();
      const clientToday = {
        year: now.getFullYear(),
        month: now.getMonth(),
        day: now.getDate(),
        iso: formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
      };
      setToday(clientToday);
      if (!initialHasAnchorRef.current && !userNavigatedRef.current) {
        setView({ year: clientToday.year, month: clientToday.month });
        setFocusedIso(clientToday.iso);
      }
    }, []);

    React.useEffect(() => {
      if (!parsedAnchor) return;
      setView((prev) =>
        prev.year === parsedAnchor.year && prev.month === parsedAnchor.month
          ? prev
          : { year: parsedAnchor.year, month: parsedAnchor.month }
      );
      setFocusedIso(anchorIso);
    }, [parsedAnchor, anchorIso]);

    const checkDisabled = React.useCallback(
      (iso: string) => {
        if (minDate && iso < minDate) return true;
        if (maxDate && iso > maxDate) return true;
        return Boolean(isDateDisabled?.(iso));
      },
      [minDate, maxDate, isDateDisabled]
    );

    const selectIso = React.useCallback(
      (iso: string) => {
        if (checkDisabled(iso)) return;
        triggerToneHaptic("selection");
        setFocusedIso(iso);

        if (mode === "range") {
          let nextRange: ToneCalendarRange;
          if (!activeRange.from || (activeRange.from && activeRange.to)) {
            nextRange = { from: iso, to: undefined };
          } else if (iso < activeRange.from) {
            nextRange = { from: iso, to: activeRange.from };
          } else {
            nextRange = { from: activeRange.from, to: iso };
          }
          if (!isRangeControlled) setUncontrolledRange(nextRange);
          onRangeChange?.(nextRange);
          return;
        }

        if (!isSingleControlled) setUncontrolledValue(iso);
        onChange?.(iso);
      },
      [
        checkDisabled,
        mode,
        activeRange.from,
        activeRange.to,
        isRangeControlled,
        onRangeChange,
        isSingleControlled,
        onChange,
      ]
    );

    const shiftMonth = (delta: number) => {
      userNavigatedRef.current = true;
      setSlideDir(delta >= 0 ? 1 : -1);
      setView((prev) => {
        const next = dfAddMonths(new Date(prev.year, prev.month, 1), delta);
        return { year: next.getFullYear(), month: next.getMonth() };
      });
    };

    const shiftYearBlock = (deltaYears: number) => {
      userNavigatedRef.current = true;
      setSlideDir(deltaYears >= 0 ? 1 : -1);
      setView((prev) => ({ year: Math.max(1900, prev.year + deltaYears), month: prev.month }));
    };

    const monthNamesEn = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ];
    const monthShortEn = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const weekdaysBase = isZh
      ? ["日", "一", "二", "三", "四", "五", "六"]
      : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
    const weekdays =
      weekStartsOn === 1 ? [...weekdaysBase.slice(1), weekdaysBase[0]!] : weekdaysBase;

    const viewDate = new Date(view.year, view.month, 1);
    const gridStart = startOfWeek(startOfMonth(viewDate), { weekStartsOn });
    const gridEnd = endOfWeek(endOfMonth(viewDate), { weekStartsOn });
    const cells: Array<{
      iso: string;
      day: number;
      outside: boolean;
    }> = eachDayOfInterval({ start: gridStart, end: gridEnd }).map((dt) => ({
      iso: dfFormat(dt, "yyyy-MM-dd"),
      day: dt.getDate(),
      outside: !isSameMonth(dt, viewDate),
    }));

    // Roving tabindex: exactly one cell in the grid has tabIndex={0}
    const tabStopIso = React.useMemo(() => {
      if (cells.some((c) => c.iso === focusedIso && !checkDisabled(c.iso))) return focusedIso;
      if (anchorIso && cells.some((c) => c.iso === anchorIso && !checkDisabled(c.iso))) {
        return anchorIso;
      }
      if (today && cells.some((c) => c.iso === today.iso && !checkDisabled(c.iso)))
        return today.iso;
      const firstInMonth = cells.find((c) => !c.outside && !checkDisabled(c.iso));
      return firstInMonth?.iso ?? cells[0]?.iso ?? "";
    }, [cells, focusedIso, anchorIso, today, checkDisabled]);

    const focusDateCell = React.useCallback(
      (nextDate: Date, dir: number, stepDays = dir >= 0 ? 1 : -1) => {
        userNavigatedRef.current = true;
        let candidate = nextDate;
        let candidateIso = formatIsoDate(
          candidate.getFullYear(),
          candidate.getMonth(),
          candidate.getDate()
        );
        // Skip contiguous disabled dates so keyboard navigation never stalls on a disabled cell.
        if (checkDisabled(candidateIso)) {
          const step = stepDays === 0 ? 1 : stepDays;
          let found: Date | null = null;
          for (let i = 1; i <= 45; i += 1) {
            const probe = dfAddDays(nextDate, i * step);
            const probeIso = dfFormat(probe, "yyyy-MM-dd");
            if (!checkDisabled(probeIso)) {
              found = probe;
              candidateIso = probeIso;
              break;
            }
          }
          if (!found) return;
          candidate = found;
        }
        setSlideDir(dir);
        setFocusedIso(candidateIso);
        setView((prev) =>
          prev.year === candidate.getFullYear() && prev.month === candidate.getMonth()
            ? prev
            : { year: candidate.getFullYear(), month: candidate.getMonth() }
        );
        if (typeof window !== "undefined") {
          window.requestAnimationFrame(() => {
            cellRefs.current[candidateIso]?.focus();
          });
        }
      },
      [checkDisabled]
    );

    const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, iso: string) => {
      const p = parseIsoDate(iso);
      if (!p) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        focusDateCell(new Date(p.year, p.month, p.day - 1), -1, -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        focusDateCell(new Date(p.year, p.month, p.day + 1), 1, 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        focusDateCell(new Date(p.year, p.month, p.day - 7), -1, -1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        focusDateCell(new Date(p.year, p.month, p.day + 7), 1, 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        const dow = new Date(p.year, p.month, p.day).getDay();
        const offset = (dow - weekStartsOn + 7) % 7;
        focusDateCell(new Date(p.year, p.month, p.day - offset), -1, 1);
      } else if (e.key === "End") {
        e.preventDefault();
        const dow = new Date(p.year, p.month, p.day).getDay();
        const offset = 6 - ((dow - weekStartsOn + 7) % 7);
        focusDateCell(new Date(p.year, p.month, p.day + offset), 1, -1);
      } else if (e.key === "PageUp") {
        e.preventDefault();
        focusDateCell(addMonthsClamped(p.year, p.month, p.day, e.shiftKey ? -12 : -1), -1, -1);
      } else if (e.key === "PageDown") {
        e.preventDefault();
        focusDateCell(addMonthsClamped(p.year, p.month, p.day, e.shiftKey ? 12 : 1), 1, 1);
      }
    };

    const rangePreview = React.useMemo(() => {
      if (mode !== "range" || !activeRange.from) return null;
      const end = activeRange.to ?? hoverIso;
      if (!end) return { start: activeRange.from, end: activeRange.from };
      return end < activeRange.from
        ? { start: end, end: activeRange.from }
        : { start: activeRange.from, end };
    }, [mode, activeRange.from, activeRange.to, hoverIso]);

    const yearBlockStart = Math.floor(view.year / 12) * 12;
    const headerLabel =
      panelView === "years"
        ? `${yearBlockStart} – ${yearBlockStart + 11}`
        : panelView === "months"
          ? isZh
            ? `${view.year} 年`
            : `${view.year}`
          : isZh
            ? `${view.year} 年 ${view.month + 1} 月`
            : `${monthNamesEn[view.month]} ${view.year}`;

    const handlePrev = () => {
      if (panelView === "years") shiftYearBlock(-12);
      else if (panelView === "months") shiftYearBlock(-1);
      else shiftMonth(-1);
    };

    const handleNext = () => {
      if (panelView === "years") shiftYearBlock(12);
      else if (panelView === "months") shiftYearBlock(1);
      else shiftMonth(1);
    };

    const cyclePanelView = () => {
      setPanelView((prev) => (prev === "days" ? "months" : prev === "months" ? "years" : "days"));
    };

    const footerReadout =
      mode === "range"
        ? activeRange.from
          ? activeRange.to
            ? `${activeRange.from} → ${activeRange.to}`
            : `${activeRange.from} → …`
          : isZh
            ? "选择起止日期"
            : "Select date range"
        : activeValue || (isZh ? "未选择日期" : "No date selected");

    return (
      <div
        ref={ref}
        role="group"
        aria-label={isZh ? "日历" : "Calendar"}
        style={{ fontFamily: "var(--tone-font-sans)", ...style }}
        className={toneCn(
          "w-full text-[var(--tone-ink)] select-none",
          embedded
            ? ""
            : "max-w-[300px] rounded-[var(--tone-radius-lg)] border border-[var(--tone-border)] bg-[var(--tone-bg-surface)] p-3.5",
          className
        )}
        {...rest}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handlePrev}
            aria-label={
              panelView === "days"
                ? isZh
                  ? "上个月"
                  : "Previous month"
                : isZh
                  ? "上一段"
                  : "Previous"
            }
            className={toneCn(
              "tone-pressable tone-press-icon tone-focus inline-flex cursor-pointer items-center justify-center rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink-secondary)] hover:border-[var(--tone-border-hover)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]",
              touch ? "h-9 w-9" : "h-7 w-7"
            )}
          >
            <ChevronLeft size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
          </button>

          <button
            type="button"
            onClick={cyclePanelView}
            aria-label={isZh ? "切换年月视图" : "Switch month or year view"}
            className="tone-focus tone-tabular inline-flex cursor-pointer items-center gap-1 rounded-[var(--tone-radius-sm)] px-2 py-1 text-[length:var(--tone-text-caption)] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] transition-colors duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-bg-hover)]"
          >
            <span>{headerLabel}</span>
            <ChevronDown
              size={12}
              strokeWidth={TONE_ICON_STROKE}
              absoluteStrokeWidth
              className={toneCn(
                "text-[var(--tone-ink-faint)] transition-transform duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]",
                panelView !== "days" && "rotate-180"
              )}
            />
          </button>

          <button
            type="button"
            onClick={handleNext}
            aria-label={
              panelView === "days" ? (isZh ? "下个月" : "Next month") : isZh ? "下一段" : "Next"
            }
            className={toneCn(
              "tone-pressable tone-press-icon tone-focus inline-flex cursor-pointer items-center justify-center rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink-secondary)] hover:border-[var(--tone-border-hover)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]",
              touch ? "h-9 w-9" : "h-7 w-7"
            )}
          >
            <ChevronRight size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
          </button>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={panelView}
            initial={
              motionMode === "normal"
                ? { opacity: 0, scale: 0.96 }
                : motionMode === "reduced"
                  ? { opacity: 0 }
                  : false
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={
              motionMode === "normal"
                ? { opacity: 0, scale: 0.96, transition: TONE_EXIT_TRANSITION }
                : motionMode === "reduced"
                  ? {
                      opacity: 0,
                      transition: resolveToneTransition(TONE_EXIT_TRANSITION, motionMode),
                    }
                  : { opacity: 0, transition: { duration: 0 } }
            }
            transition={resolveToneTransition(TONE_ENTER_TRANSITION, motionMode)}
          >
            {panelView === "months" && (
              <ToneTransitionPanel activeKey={String(view.year)} direction={slideDir}>
                <div className="grid grid-cols-3 gap-1.5 py-1">
                  {Array.from({ length: 12 }, (_, mIdx) => {
                    const isCurrent = mIdx === view.month;
                    return (
                      <button
                        key={mIdx}
                        type="button"
                        onClick={() => {
                          setView((prev) => ({ ...prev, month: mIdx }));
                          setPanelView("days");
                        }}
                        className={toneCn(
                          "tone-focus tone-tabular h-9 cursor-pointer rounded-[var(--tone-radius-md)] text-[length:var(--tone-text-sm)] font-medium transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)]",
                          isCurrent
                            ? "bg-[var(--tone-accent-solid)] font-semibold text-[var(--tone-ink-on-accent)]"
                            : "text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
                        )}
                      >
                        {isZh ? `${mIdx + 1} 月` : monthShortEn[mIdx]}
                      </button>
                    );
                  })}
                </div>
              </ToneTransitionPanel>
            )}

            {panelView === "years" && (
              <ToneTransitionPanel activeKey={String(yearBlockStart)} direction={slideDir}>
                <div className="grid grid-cols-3 gap-1.5 py-1">
                  {Array.from({ length: 12 }, (_, idx) => {
                    const y = yearBlockStart + idx;
                    const isCurrent = y === view.year;
                    return (
                      <button
                        key={y}
                        type="button"
                        onClick={() => {
                          setView((prev) => ({ ...prev, year: y }));
                          setPanelView("months");
                        }}
                        className={toneCn(
                          "tone-focus tone-tabular h-9 cursor-pointer rounded-[var(--tone-radius-md)] text-[length:var(--tone-text-sm)] font-medium transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)]",
                          isCurrent
                            ? "bg-[var(--tone-accent-solid)] font-semibold text-[var(--tone-ink-on-accent)]"
                            : "text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
                        )}
                      >
                        {y}
                      </button>
                    );
                  })}
                </div>
              </ToneTransitionPanel>
            )}

            {panelView === "days" && (
              <>
                <div className="mb-1.5 grid grid-cols-7 gap-1 text-center">
                  {weekdays.map((wd) => (
                    <span
                      key={wd}
                      className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]"
                    >
                      {wd}
                    </span>
                  ))}
                </div>

                <ToneTransitionPanel activeKey={`${view.year}-${view.month}`} direction={slideDir}>
                  <div
                    role="grid"
                    aria-label={isZh ? "日期选择网格" : "Calendar dates"}
                    onMouseLeave={() => setHoverIso(null)}
                    className="flex flex-col gap-y-1"
                  >
                    {Array.from({ length: Math.ceil(cells.length / 7) }, (_, weekIndex) => {
                      const week = cells.slice(weekIndex * 7, weekIndex * 7 + 7);
                      return (
                        <div
                          key={week[0]?.iso ?? weekIndex}
                          role="row"
                          className="grid grid-cols-7 gap-x-0.5"
                        >
                          {week.map((cell) => {
                            const isSingleSelected = mode === "single" && activeValue === cell.iso;
                            const isRangeEdge =
                              mode === "range" &&
                              (activeRange.from === cell.iso || activeRange.to === cell.iso);
                            const isInRange =
                              mode === "range" &&
                              rangePreview !== null &&
                              cell.iso > rangePreview.start &&
                              cell.iso < rangePreview.end;
                            const selected = isSingleSelected || isRangeEdge;
                            const isToday = today !== null && cell.iso === today.iso;
                            const disabled = checkDisabled(cell.iso);
                            const isTabStop = cell.iso === tabStopIso;

                            return (
                              <div
                                key={cell.iso}
                                role="gridcell"
                                aria-selected={selected || undefined}
                              >
                                <button
                                  ref={(el) => {
                                    cellRefs.current[cell.iso] = el;
                                  }}
                                  type="button"
                                  tabIndex={disabled ? -1 : isTabStop ? 0 : -1}
                                  disabled={disabled}
                                  aria-label={cell.iso}
                                  aria-pressed={selected}
                                  aria-current={isToday ? "date" : undefined}
                                  onMouseEnter={() => {
                                    if (mode === "range" && !disabled) setHoverIso(cell.iso);
                                  }}
                                  onFocus={() => setFocusedIso(cell.iso)}
                                  onClick={() => selectIso(cell.iso)}
                                  onKeyDown={(e) => handleCellKeyDown(e, cell.iso)}
                                  className={toneCn(
                                    "tone-tabular tone-focus relative flex w-full items-center justify-center rounded-[var(--tone-radius-sm)] font-medium transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)]",
                                    touch
                                      ? "h-10 text-[length:var(--tone-text-base)]"
                                      : "h-8 text-[length:var(--tone-text-sm)]",
                                    selected
                                      ? "bg-[var(--tone-accent-solid)] font-semibold text-[var(--tone-ink-on-accent)]"
                                      : isInRange
                                        ? "rounded-none bg-[var(--tone-accent-soft)] text-[var(--tone-accent-ink)]"
                                        : isToday
                                          ? "border border-[var(--tone-border-strong)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink)]"
                                          : cell.outside
                                            ? "text-[var(--tone-ink-disabled)] hover:bg-[var(--tone-bg-hover)]"
                                            : "text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]",
                                    disabled ? "cursor-not-allowed opacity-35" : "cursor-pointer"
                                  )}
                                >
                                  <span>{cell.day}</span>
                                  {isToday && !selected && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--tone-accent)]"
                                    />
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </ToneTransitionPanel>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {showTodayButton && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-2.5">
            <span className="tone-tabular truncate text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
              {footerReadout}
            </span>
            <button
              type="button"
              disabled={today ? checkDisabled(today.iso) : false}
              onClick={() => {
                const now = new Date();
                const resolvedToday = today ?? {
                  year: now.getFullYear(),
                  month: now.getMonth(),
                  day: now.getDate(),
                  iso: formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
                };
                if (checkDisabled(resolvedToday.iso)) return;
                userNavigatedRef.current = true;
                setPanelView("days");
                setView({ year: resolvedToday.year, month: resolvedToday.month });
                selectIso(resolvedToday.iso);
              }}
              className="tone-focus shrink-0 cursor-pointer rounded-[var(--tone-radius-sm)] px-2 py-0.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-accent-ink)] transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-accent-soft)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isZh ? "今天" : "Today"}
            </button>
          </div>
        )}
      </div>
    );
  }
);

ToneCalendar.displayName = "ToneCalendar";

export const Calendar = ToneCalendar;
export type CalendarProps = ToneCalendarProps;
export type CalendarRange = ToneCalendarRange;
