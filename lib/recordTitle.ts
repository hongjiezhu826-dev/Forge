/** Present the business title without changing the saved or editable value. */
export function displayWorkTitle(title: string) {
  const plain = title.replace(/\s*[·|｜]\s*[Vv]\d+(?:\.\d+)*$/u, "");
  // Dated export keys and UUIDs. A product name or a short reference is part of the title.
  const suffix = /(?:\d{8}[a-z][a-z0-9_]*-[a-z0-9_-]{6,}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/iu;
  const match = suffix.exec(plain);
  return match ? plain.slice(0, match.index).replace(/[\s·—-]+$/u, "") || plain : plain || title;
}
