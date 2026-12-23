import { clamp, lerp } from "./spring";

export type Point2D = { x: number; y: number };

export function resampleSeries(values: readonly number[], targetCount = 12): number[] {
  if (values.length === targetCount) return [...values];
  if (values.length === 0) return Array<number>(targetCount).fill(0);
  if (targetCount === 1) return [values[0]];

  const last = values.length - 1;
  return Array.from({ length: targetCount }, (_, index) => {
    const position = (index / (targetCount - 1)) * last;
    const left = Math.floor(position);
    return lerp(values[left], values[Math.min(left + 1, last)], position - left);
  });
}

function segmentControls(points: readonly Point2D[], index: number) {
  const start = points[index];
  const end = points[index + 1];
  const before = points[Math.max(index - 1, 0)];
  const after = points[Math.min(index + 2, points.length - 1)];
  // Extend x at the endpoints to keep the chart's evenly spaced x coordinates linear.
  const beforeX = index === 0 ? 2 * start.x - end.x : before.x;
  const afterX = index + 2 === points.length ? 2 * end.x - start.x : after.x;
  return {
    start,
    end,
    first: { x: start.x + (end.x - beforeX) / 6, y: start.y + (end.y - before.y) / 6 },
    second: { x: end.x - (afterX - start.x) / 6, y: end.y - (after.y - start.y) / 6 },
  };
}

function coordinates(point: Point2D): string {
  return `${point.x} ${point.y}`;
}

export function buildCatmullRomPath(points: readonly Point2D[]): string {
  if (points.length === 0) return "";

  let path = `M ${coordinates(points[0])}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const { first, second, end } = segmentControls(points, index);
    path += ` C ${coordinates(first)} ${coordinates(second)} ${coordinates(end)}`;
  }
  return path;
}

function sampleCubic(start: number, first: number, second: number, end: number, t: number): number {
  const left = lerp(start, first, t);
  const middle = lerp(first, second, t);
  const right = lerp(second, end, t);
  return lerp(lerp(left, middle, t), lerp(middle, right, t), t);
}

export function samplePolylineAt(points: readonly Point2D[], u: number): Point2D {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };

  const position = clamp(u, 0, 1) * (points.length - 1);
  const index = Math.floor(position);
  if (position === index) return points[index];

  const t = position - index;
  const { start, first, second, end } = segmentControls(points, index);

  return {
    x: sampleCubic(start.x, first.x, second.x, end.x, t),
    y: sampleCubic(start.y, first.y, second.y, end.y, t),
  };
}

export function buildCometTrailPath(
  points: readonly Point2D[], headU: number, tailLength: number, segments = 28,
): string {
  const head = clamp(headU, 0, 1);
  const tail = Math.max(0, head - tailLength);
  if (points.length < 2 || head <= tail || segments < 1) return "";

  let path = `M ${coordinates(samplePolylineAt(points, tail))}`;
  for (let index = 1; index <= segments; index += 1) {
    path += ` L ${coordinates(samplePolylineAt(points, lerp(tail, head, index / segments)))}`;
  }
  return path;
}
