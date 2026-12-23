// Keep unidentified legacy entries untouched. They cannot safely be attributed
// to whichever user happens to sign in next on a shared computer.
export function tenantStorageKey(key: string): string {
  const dataset = typeof document === "undefined" ? undefined : document.documentElement.dataset;
  return `${key}:enterprise:${encodeURIComponent(dataset?.forgeAccountGroup || "unselected")}:user:${encodeURIComponent(dataset?.forgeAccountUser || "anonymous")}`;
}
