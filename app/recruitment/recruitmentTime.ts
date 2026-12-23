/** Forms use Beijing local time. API records may also carry an explicit offset. */
export function timestampMs(value: string | undefined) {
  const raw = value?.trim();
  if (!raw) return Number.NaN;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/iu.exec(raw);
  if (!iso) return Number.NaN;
  const [, day, time = "00:00", zone = "+08:00"] = iso;
  const midnight = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10) !== day || Number(time.slice(0,2)) > 23) return Number.NaN;
  return Date.parse(day + "T" + time + zone);
}
