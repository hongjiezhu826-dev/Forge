const retiredMascotPrefixes = ["forge-mascot-", "forge-allium-", "forge-furina-"];

export function clearRetiredMascotStorage(storage: Storage) {
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && retiredMascotPrefixes.some((prefix) => key.startsWith(prefix))) storage.removeItem(key);
    }
  } catch {
    // Browser storage can be unavailable in private or restricted contexts.
  }
}
