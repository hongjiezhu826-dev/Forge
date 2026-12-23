"use client";

import { ArrowUpRight } from "lucide-react";
import { m } from "motion/react";
import type { RecruitmentMatchDimension, RecruitmentMatchRating } from "../../lib/recruitment/matchRating";
import { Button } from "../components/ui/Button";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";
import { OdometerNumber } from "../components/ui/motion/primitives";

type MatchRatingMode = "full" | "brief";

const CONFIDENCE_LABELS = { high: "高", medium: "中", low: "低" } as const;

function validStars(stars: number | null): stars is number {
  return typeof stars === "number" && Number.isFinite(stars) && stars >= 1 && stars <= 5;
}

function normalizePoint(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/：/gu, ":")
    .replace(/[\s。，,；;、.!?！？"'“”‘’()（）[\]【】]/gu, "");
}

function isDuplicatePoint(candidate: string, existingNormalized: string[]): boolean {
  const key = normalizePoint(candidate);
  if (!key) return true;
  return existingNormalized.some(other => other === key || (key.length >= 6 && other.includes(key)));
}

function dedupePoints(values: string[]): string[] {
  const seen: string[] = [];
  const result: string[] = [];
  for (const raw of values) {
    const clean = raw.trim();
    const key = normalizePoint(clean);
    if (!key || seen.includes(key)) continue;
    seen.push(key);
    result.push(clean);
  }
  return result;
}

function recommendationTone(recommendation: string, overallStars: number | null): "strong" | "caution" | "gap" | "pending" {
  if (!validStars(overallStars) || /待补证/u.test(recommendation)) return "pending";
  if (/不推荐|暂不|淘汰|明显不足/u.test(recommendation) || overallStars < 2.5) return "gap";
  if (/核验|谨慎|待确认|部分|保留/u.test(recommendation) || overallStars < 3.8) return "caution";
  return "strong";
}

function dimensionTone(stars: number | null): "strong" | "mid" | "low" | "missing" {
  if (!validStars(stars)) return "missing";
  if (stars >= 4) return "strong";
  if (stars >= 3) return "mid";
  return "low";
}

function splitExplanation(explanation: string): { prefix: string; items: string[] } | null {
  const trimmed = explanation.trim();
  if (!trimmed) return null;
  const colonMatch = /^([^：:；;]{2,18})[：:]\s*([\s\S]+)$/u.exec(trimmed);
  const hasSemicolon = /[；;]/u.test(trimmed);
  if (!hasSemicolon && !(colonMatch && /需确认|待核验|待确认|建议核验/u.test(colonMatch[1]))) return null;
  const prefix = colonMatch ? colonMatch[1].trim() : "";
  const body = colonMatch ? colonMatch[2] : trimmed;
  const items = body
    .split(/[；;]+/u)
    .map(part => part.replace(/^[。，,\s]+|[。\s]+$/gu, "").trim())
    .filter(Boolean);
  return items.length >= 1 ? { prefix, items } : null;
}

function StarRating({ stars, label, compact = false }: { stars: number; label: string; compact?: boolean }) {
  return (
    <span className={`ros-match-stars${compact ? " is-compact" : ""}`} role="img" aria-label={`${label} ${stars.toFixed(1)} / 5 星`}>
      <span className="ros-match-stars-glyphs" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span className="ros-match-star" key={index}>
            <span>☆</span>
            <span className="ros-match-star-fill" style={{ width: `${Math.max(0, Math.min(1, stars - index)) * 100}%` }}>★</span>
          </span>
        ))}
      </span>
      <span className="ros-match-stars-value" aria-hidden="true">{stars.toFixed(1)} / 5</span>
    </span>
  );
}

function CoverageRing({ value, size = "normal" }: { value: number; size?: "normal" | "compact" }) {
  const { reducedMotion } = useSiteMotion();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? Math.round(value) : 0));
  const radius = size === "compact" ? 12 : 14;
  const box = size === "compact" ? 30 : 34;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - clamped / 100);

  return (
    <span className={`ros-match-coverage-badge${size === "compact" ? " is-compact" : ""}`}>
      <svg className="ros-match-ring" width={box} height={box} viewBox="0 0 36 36" aria-hidden="true">
        <circle className="ros-match-ring__track" cx="18" cy="18" r={radius} />
        <m.circle
          className="ros-match-ring__fill"
          cx="18"
          cy="18"
          r={radius}
          strokeDasharray={circumference}
          initial={reducedMotion ? { strokeDashoffset: targetOffset } : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={FORGE_SPRINGS.expressive}
        />
      </svg>
      <span>证据覆盖度 <OdometerNumber value={clamped} suffix="%" /></span>
    </span>
  );
}

function shortAxisLabel(label: string) {
  const clean = label.trim();
  if (clean.length <= 6) return clean;
  return clean.replace(/能力$/u, "").slice(0, 6);
}

function DimensionRadarChart({ dimensions }: { dimensions: RecruitmentMatchDimension[] }) {
  if (dimensions.length < 3) return null;
  const count = dimensions.length;
  const cx = 170;
  const cy = 134;
  const maxR = 80;
  const rings = [1, 2, 3, 4, 5];

  const pointAt = (index: number, level: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    const r = (level / 5) * maxR;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, angle };
  };

  const ringPolygon = (level: number) =>
    dimensions.map((_, index) => {
      const pt = pointAt(index, level);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(" ");

  const scoredCount = dimensions.filter(item => validStars(item.stars)).length;
  const dataPolygon = dimensions.map((dimension, index) => {
    const level = validStars(dimension.stars) ? dimension.stars : 0.45;
    const pt = pointAt(index, level);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(" ");

  return (
    <figure className="ros-match-radar" aria-hidden="true">
      <figcaption>五维能力雷达图</figcaption>
      <svg viewBox="0 0 340 268" className="ros-match-radar__svg">
        {rings.map(level => (
          <polygon
            key={level}
            className={`ros-match-radar__grid${level === 5 ? " is-outer" : ""}`}
            points={ringPolygon(level)}
          />
        ))}
        {dimensions.map((dimension, index) => {
          const outer = pointAt(index, 5);
          return (
            <line
              key={`axis-${dimension.id}`}
              className="ros-match-radar__axis"
              x1={cx}
              y1={cy}
              x2={outer.x.toFixed(1)}
              y2={outer.y.toFixed(1)}
            />
          );
        })}
        {[2, 4, 5].map(level => (
          <text
            key={`tick-${level}`}
            className="ros-match-radar__tick"
            x={cx + 5}
            y={(cy - (level / 5) * maxR + 3).toFixed(1)}
          >
            {level}
          </text>
        ))}
        {scoredCount > 0 && <polygon className="ros-match-radar__area" points={dataPolygon} />}
        {dimensions.map((dimension, index) => {
          const starValue = validStars(dimension.stars) ? dimension.stars : null;
          const pt = pointAt(index, starValue ?? 0.45);
          const axisAngle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
          const labelPt = pointAt(index, Math.sin(axisAngle) < -0.65 ? 6.5 : 6.22);
          const cos = Math.cos(labelPt.angle);
          const sinVal = Math.sin(labelPt.angle);
          const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
          const baseY = labelPt.y + (sinVal > 0.65 ? 8 : sinVal < -0.65 ? -8 : 2);
          return (
            <g key={`pt-${dimension.id}`}>
              <circle
                className={starValue !== null ? "ros-match-radar__dot" : "ros-match-radar__dot is-missing"}
                cx={pt.x.toFixed(1)}
                cy={pt.y.toFixed(1)}
                r={starValue !== null ? 4.2 : 3.4}
              />
              <text className="ros-match-radar__label" x={labelPt.x.toFixed(1)} y={baseY.toFixed(1)} textAnchor={anchor}>
                {shortAxisLabel(dimension.label)}
              </text>
              <text className="ros-match-radar__score" x={labelPt.x.toFixed(1)} y={(baseY + 13).toFixed(1)} textAnchor={anchor}>
                {starValue !== null ? `${starValue.toFixed(1)} · ${dimension.weight}%` : `— · ${dimension.weight}%`}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function DimensionWeightBars({
  dimensions,
  compact = false,
}: {
  dimensions: RecruitmentMatchDimension[];
  compact?: boolean;
}) {
  return (
    <div className={`ros-match-bars${compact ? " is-compact" : ""}`} aria-hidden="true">
      {!compact && <div className="ros-match-bars__caption"><span>维度权重与得分对比</span><span>满分 5.0</span></div>}
      <ul className="ros-match-bars__list">
        {dimensions.map(dimension => {
          const starValue = validStars(dimension.stars) ? dimension.stars : null;
          const tone = dimensionTone(dimension.stars);
          const percent = starValue !== null ? Math.max(4, Math.min(100, (starValue / 5) * 100)) : 0;
          return (
            <li className={`ros-match-bars__row is-${tone}`} key={dimension.id}>
              <div className="ros-match-bars__label">
                <span>{dimension.label}</span>
                <small>{dimension.weight}%</small>
              </div>
              <div className="ros-match-bars__track">
                {starValue !== null && <i className="ros-match-bars__fill" style={{ width: `${percent.toFixed(1)}%` }} />}
              </div>
              <div className="ros-match-bars__value">
                <b>{starValue !== null ? starValue.toFixed(1) : "—"}</b>
                {dimension.judgment && (starValue !== null || dimension.judgment !== "待核验") && (
                  <small>{dimension.judgment}</small>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function MatchRatingAssessment({
  rating,
  mode = "full",
  onOpenFullReport,
}: {
  rating?: RecruitmentMatchRating;
  mode?: MatchRatingMode;
  onOpenFullReport?: () => void;
}) {
  const { reducedMotion } = useSiteMotion();
  if (!rating || rating.version !== "five-star-v1") return null;

  const hasOverall = validStars(rating.overallStars);
  const recTone = recommendationTone(rating.recommendation || "", rating.overallStars);
  const gaps = dedupePoints(rating.criticalGaps);
  const unknowns = dedupePoints(rating.criticalUnknowns);
  const lists = [
    { key: "gaps", label: "关键差距", items: gaps },
    { key: "unknowns", label: "关键待核验项", items: unknowns },
  ].filter(list => list.items.length > 0);
  const followupNormalized = [...gaps, ...unknowns].map(normalizePoint).filter(Boolean);
  const rawExplanation = (rating.explanation || "").trim();
  const parsedExplanation = splitExplanation(rawExplanation);
  const uniqueExplanationItems = parsedExplanation
    ? dedupePoints(parsedExplanation.items).filter(item => !isDuplicatePoint(item, followupNormalized))
    : [];
  const plainExplanation = !parsedExplanation && rawExplanation && !isDuplicatePoint(rawExplanation, followupNormalized)
    ? rawExplanation
    : "";
  const scoredDimensions = rating.dimensions.filter(item => validStars(item.stars)).length;

  if (mode === "brief") {
    const confirmCount = parsedExplanation ? parsedExplanation.items.length : 0;
    const summaryNote = parsedExplanation
      ? `${parsedExplanation.prefix || "重点核验"} ${confirmCount} 项，详见完整报告`
      : rawExplanation
        ? (rawExplanation.length > 68 ? `${rawExplanation.slice(0, 68)}…` : rawExplanation)
        : "";
    return (
      <section className="ros-match-rating ros-match-rating--brief">
        <header className="ros-match-rating-heading">
          <div className="ros-match-brief-title">
            <h4>五星匹配推荐</h4>
            <span className="ros-match-brief-tag">评分简报 · {scoredDimensions}/{rating.dimensions.length} 维已评</span>
          </div>
          <CoverageRing value={rating.evidenceCoverage} size="compact" />
        </header>
        <div className="ros-match-rating-overall">
          {hasOverall ? <StarRating stars={rating.overallStars!} label="综合匹配" compact /> : <strong className="ros-match-pending-pill">待补证</strong>}
          {rating.recommendation && (hasOverall || rating.recommendation !== "待补证") && (
            <span className={`ros-match-recommendation is-${recTone}`}>{rating.recommendation}</span>
          )}
        </div>
        <DimensionWeightBars dimensions={rating.dimensions} compact />
        {(gaps.length > 0 || unknowns.length > 0 || summaryNote || onOpenFullReport) && (
          <footer className="ros-match-brief-footer">
            <div className="ros-match-brief-chips">
              {gaps.length > 0 && <span className="ros-match-chip is-gap">关键差距 {gaps.length} 项</span>}
              {unknowns.length > 0 && <span className="ros-match-chip is-unknown">待核验 {unknowns.length} 项</span>}
              {summaryNote && gaps.length === 0 && unknowns.length === 0 && <span className="ros-match-brief-note">{summaryNote}</span>}
            </div>
            {onOpenFullReport && (
              <Button className="ros-match-brief-link" icon={<ArrowUpRight size={14} />} onClick={onOpenFullReport} size="small" type="button" variant="quiet">
                完整可视化报告
              </Button>
            )}
          </footer>
        )}
      </section>
    );
  }

  return (
    <section className="ros-match-rating ros-match-rating--full">
      <header className="ros-match-rating-heading">
        <div>
          <h4>五星匹配推荐</h4>
          <p className="ros-match-rating-sub">已完成 {scoredDimensions} / {rating.dimensions.length} 个维度</p>
        </div>
        <CoverageRing value={rating.evidenceCoverage} />
      </header>

      <div className="ros-match-rating-overall">
        {hasOverall ? <StarRating stars={rating.overallStars!} label="综合匹配" /> : <strong className="ros-match-pending-pill">待补证</strong>}
        {rating.recommendation && (hasOverall || rating.recommendation !== "待补证") && (
          <span className={`ros-match-recommendation is-${recTone}`}>{rating.recommendation}</span>
        )}
      </div>

      <div className="ros-match-visual-board">
        <DimensionRadarChart dimensions={rating.dimensions} />
        <DimensionWeightBars dimensions={rating.dimensions} />
      </div>

      {uniqueExplanationItems.length >= 2 ? (
        <div className="ros-match-explanation-card">
          <header>
            <b>{parsedExplanation?.prefix || "推荐前需确认"}</b>
            <span>{uniqueExplanationItems.length} 项</span>
          </header>
          <ol className="ros-numbered-list">
            {uniqueExplanationItems.map((entry, index) => <li key={index}>{entry}</li>)}
          </ol>
        </div>
      ) : uniqueExplanationItems.length === 1 ? (
        <p className="ros-match-rating-explanation">
          {parsedExplanation?.prefix ? `${parsedExplanation.prefix}：` : ""}
          {uniqueExplanationItems[0]}
        </p>
      ) : (
        plainExplanation && <p className="ros-match-rating-explanation">{plainExplanation}</p>
      )}

      {lists.length > 0 && (
        <div className={`ros-match-rating-followup${lists.length === 1 ? " is-single" : ""}`}>
          {lists.map(list => (
            <section className={`ros-match-followup-card is-${list.key}`} key={list.label}>
              <h5>
                <i className="ros-status-dot" aria-hidden="true" />
                {list.label}
                <span>{list.items.length}</span>
              </h5>
              <ol className="ros-numbered-list">
                {list.items.map((item, index) => <li key={index}>{item}</li>)}
              </ol>
            </section>
          ))}
        </div>
      )}

      <div className="ros-match-rating-dimensions">
        {rating.dimensions.map((dimension, index) => {
          const starValue = validStars(dimension.stars) ? dimension.stars : null;
          const tone = dimensionTone(dimension.stars);
          const percent = starValue !== null ? Math.max(4, Math.min(100, (starValue / 5) * 100)) : 0;
          return (
            <m.article
              className={`ros-match-rating-dimension is-${tone}`}
              key={dimension.id}
              initial={reducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...FORGE_SPRINGS.vivid, delay: Math.min(index, 6) * 0.045 }}
            >
              <div className="ros-match-dim-meter" aria-hidden="true">
                {starValue !== null && <i style={{ width: `${percent.toFixed(1)}%` }} />}
              </div>
              <header>
                <h5>{dimension.label}</h5>
                <span>权重 {dimension.weight}%</span>
              </header>
              <div className="ros-match-rating-dimension-result">
                {starValue !== null ? <StarRating stars={starValue} label={dimension.label} compact /> : <strong className="ros-match-pending-pill">待核验</strong>}
                {dimension.judgment && (starValue !== null || dimension.judgment !== "待核验") && (
                  <span className={`ros-match-dim-judgment is-${tone}`}>{dimension.judgment}</span>
                )}
              </div>
              <dl>
                {dimension.requirement && <div><dt>岗位要求</dt><dd>{dimension.requirement}</dd></div>}
                {dimension.evidence && <div><dt>候选人证据</dt><dd>{dimension.evidence}</dd></div>}
                {dimension.reason && <div><dt>评分依据</dt><dd>{dimension.reason}</dd></div>}
                {CONFIDENCE_LABELS[dimension.confidence] && (
                  <div className="is-inline-meta"><dt>证据可信度</dt><dd>{CONFIDENCE_LABELS[dimension.confidence]}</dd></div>
                )}
                {dimension.verificationQuestion && (
                  <div className="is-verification-box"><dt>核验问题</dt><dd>{dimension.verificationQuestion}</dd></div>
                )}
              </dl>
            </m.article>
          );
        })}
      </div>
    </section>
  );
}
