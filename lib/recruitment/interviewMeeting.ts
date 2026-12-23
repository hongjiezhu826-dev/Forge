/** Empty optional links remain empty; invalid links must never be rendered or synchronized. */
export function normalizeInterviewMeetingUrl(value: unknown): string | null {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f-\u009f]/u.test(value)) return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > 2048 || !/^https?:\/\//iu.test(trimmed) || /[\s\\]/u.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}
