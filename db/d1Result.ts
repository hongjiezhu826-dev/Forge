export type D1Row = Record<string, unknown>;

export function rowsOf<T extends D1Row>(result: D1Result<T>): T[] {
  return result.results;
}
