import { diffArrays } from 'diff';
import { budgetError } from './budget';
import type { ParsedDocument } from './types';

type Unit = ParsedDocument['units'][number];
type Cell = { row: number; column: number; span: string; units: Unit[] };
type Axis = { index: number; tokens: string[] };

function sheets(units: Unit[]) {
  const result = new Map<string, Map<string, Cell>>();
  for (const unit of units) {
    const separator = unit.location.lastIndexOf('!');
    const name = unit.location.slice(0, separator);
    const address = unit.location.slice(separator + 1);
    const match = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(address);
    if (!match) throw new Error('Excel 单元格定位无效。');
    const columnNumber = (name: string) => [...name].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
    const row = Number(match[2]), column = columnNumber(match[1]);
    if (!result.has(name)) result.set(name, new Map());
    const sheet = result.get(name)!;
    const key = `${row}:${column}`;
    if (!sheet.has(key)) sheet.set(key, { row, column, span: `${Number(match[4] ?? match[2]) - row}:${columnNumber(match[3] ?? match[1]) - column}`, units: [] });
    sheet.get(key)!.units.push(unit);
  }
  return result;
}

function axes(cells: Map<string, Cell>, dimension: 'row' | 'column'): Axis[] {
  const grouped = new Map<number, Cell[]>();
  for (const cell of cells.values()) {
    if (!grouped.has(cell[dimension])) grouped.set(cell[dimension], []);
    grouped.get(cell[dimension])!.push(cell);
  }
  const other = dimension === 'row' ? 'column' : 'row';
  return [...grouped].sort(([a], [b]) => a - b).map(([index, cells]) => ({ index, tokens: cells.sort((a, b) => a[other] - b[other]).map(cell => {
    // Values anchor moved cells independently of formula/style edits. Formula-only
    // cells use their expression when no cached value exists.
    const value = cell.units.find(u => u.kind === 'cell-value') ?? cell.units.find(u => u.kind === 'cell-formula');
    return value ? JSON.stringify([value.kind, value.text]) : '';
  }) }));
}

function sameAxis(a: Axis, b: Axis): boolean {
  // A strict subsequence allows a perpendicular row/column insertion. Equal-sized
  // changed axes remain edit ranges, rather than matching on a common default style.
  const shorter = a.tokens.length <= b.tokens.length ? a.tokens : b.tokens;
  const longer = a.tokens.length <= b.tokens.length ? b.tokens : a.tokens;
  let matched = 0;
  for (const token of longer) if (token === shorter[matched]) matched++;
  return matched === shorter.length;
}

function align(old: Axis[], next: Axis[]): Map<number, number> {
  // A unique unchanged value (for example a row name) remains an anchor even
  // when every numeric value beside it changes. Repeated blanks/defaults do not.
  const uniqueOwners = (axes: Axis[]) => {
    const owners = new Map<string, number>();
    for (const axis of axes) for (const token of new Set(axis.tokens)) {
      if (token) owners.set(token, owners.has(token) ? -1 : axis.index);
    }
    return owners;
  };
  const oldOwners = uniqueOwners(old), nextOwners = uniqueOwners(next);
  const anchors = new Map<number, Set<number>>();
  for (const [token, index] of oldOwners) {
    const target = nextOwners.get(token);
    if (index < 0 || target === undefined || target < 0) continue;
    if (!anchors.has(index)) anchors.set(index, new Set());
    anchors.get(index)!.add(target);
  }
  // Resolve conflicting candidates using the shift supported by neighboring
  // anchors. A recycled numeric value must not outweigh a stable name sequence.
  const shiftVotes = new Map<number, number>();
  for (const [index, targets] of anchors) for (const target of targets) {
    const shift = target - index;
    shiftVotes.set(shift, (shiftVotes.get(shift) ?? 0) + 1);
  }
  for (const [index, targets] of anchors) {
    if (targets.size < 2) continue;
    const ranked = [...targets].sort((a, b) => (shiftVotes.get(b - index) ?? 0) - (shiftVotes.get(a - index) ?? 0));
    // Tied conflicting evidence supplies no identity anchor; the ordered edit
    // range below handles it conservatively instead of asserting both equal.
    anchors.set(index, shiftVotes.get(ranked[0] - index) === shiftVotes.get(ranked[1] - index) ? new Set() : new Set([ranked[0]]));
  }
  const changes = diffArrays(old, next, { comparator: (a, b) => sameAxis(a, b) || anchors.get(a.index)?.has(b.index) === true, timeout: 3000, maxEditLength: 20000 });
  if (!changes) throw budgetError('Excel 行列对齐超过 3 秒或 20000 个编辑步骤');
  const mapping = new Map<number, number>();
  let a = 0, b = 0;
  for (let i = 0; i < changes.length; i++) {
    if (!changes[i].added && !changes[i].removed) {
      for (let j = 0; j < changes[i].count; j++) mapping.set(old[a++].index, next[b++].index);
      continue;
    }
    const startA = a, startB = b;
    while (i < changes.length && (changes[i].added || changes[i].removed)) {
      if (changes[i].removed) a += changes[i].count;
      if (changes[i].added) b += changes[i].count;
      i++;
    }
    i--;
    // Between stable anchors, pair replacements in document order. Extra axes
    // remain explicit insertions/deletions instead of shifting later cells.
    for (let j = 0; j < Math.min(a - startA, b - startB); j++) mapping.set(old[startA + j].index, next[startB + j].index);
  }
  return mapping;
}

export function alignXlsxUnits(before: Unit[], after: Unit[]): Array<{ before?: Unit; after?: Unit; shapeChanged?: boolean }> {
  const oldSheets = sheets(before), nextSheets = sheets(after);
  const pairs: Array<{ before?: Unit; after?: Unit; shapeChanged?: boolean }> = [];
  for (const name of new Set([...nextSheets.keys(), ...oldSheets.keys()])) {
    const old = oldSheets.get(name) ?? new Map<string, Cell>(), next = nextSheets.get(name) ?? new Map<string, Cell>();
    const rows = align(axes(old, 'row'), axes(next, 'row'));
    const columns = align(axes(old, 'column'), axes(next, 'column'));
    const mapped = new Map<string, Cell>();
    const unmatched: Cell[] = [];
    for (const cell of old.values()) {
      const row = rows.get(cell.row), column = columns.get(cell.column);
      if (row === undefined || column === undefined) unmatched.push(cell);
      else mapped.set(`${row}:${column}`, cell);
    }
    for (const [key, cell] of next) {
      const prior = mapped.get(key); mapped.delete(key);
      const priorUnits = new Map(prior?.units.map(u => [u.kind, u]));
      for (const unit of cell.units) { pairs.push({ before: priorUnits.get(unit.kind), after: unit, shapeChanged: prior && prior.span !== cell.span }); priorUnits.delete(unit.kind); }
      for (const unit of priorUnits.values()) pairs.push({ before: unit });
    }
    for (const cell of [...unmatched, ...mapped.values()]) for (const unit of cell.units) pairs.push({ before: unit });
  }
  return pairs;
}
