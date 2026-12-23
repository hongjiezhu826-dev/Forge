/**
 * @template {{ id: string }} T
 * @param {readonly T[]} items
 * @param {string} sourceId
 * @param {number} requestedIndex
 * @returns {T[]}
 */
export function moveMilestoneByIndex(items, sourceId, requestedIndex) {
  const fromIndex = items.findIndex((item) => item.id === sourceId);
  if (fromIndex < 0) return [...items];
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return [...items];
  const toIndex = Math.max(0, Math.min(requestedIndex, next.length));
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * @template {{ id: string }} T
 * @param {readonly T[]} items
 * @param {string} sourceId
 * @param {string} targetId
 * @param {"before" | "after"} edge
 * @returns {T[]}
 */
export function reorderMilestonesByDrop(items, sourceId, targetId, edge) {
  if (!sourceId || sourceId === targetId) return [...items];
  const moved = items.find((item) => item.id === sourceId);
  if (!moved) return [...items];
  const next = items.filter((item) => item.id !== sourceId);
  const targetIndex = next.findIndex((item) => item.id === targetId);
  if (targetIndex < 0) return [...items];
  next.splice(targetIndex + (edge === "after" ? 1 : 0), 0, moved);
  return next;
}
