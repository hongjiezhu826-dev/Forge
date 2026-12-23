export function knowledgeRecordId(id: string) { return `knowledge-record-${id}`; }

export function knowledgeReturnPath(value: string | string[] | undefined) {
  if (typeof value !== "string") return "/knowledge-hub";
  try {
    const parsed = new URL(value, "https://forge.invalid");
    return parsed.origin === "https://forge.invalid" && parsed.pathname === "/knowledge-hub"
      ? `${parsed.pathname}${parsed.search}` : "/knowledge-hub";
  } catch { return "/knowledge-hub"; }
}
