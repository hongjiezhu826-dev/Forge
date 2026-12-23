import { useCallback, useSyncExternalStore } from "react";
import { tenantStorageKey } from "../../lib/client/tenantStorage";

const sameTabStorageEvent = "forge:local-storage";

export function writeStoredString(key: string, value: string): void {
  const storageKey = tenantStorageKey(key);
  window.localStorage.setItem(storageKey, value);
  window.dispatchEvent(new CustomEvent(sameTabStorageEvent, { detail: { key: storageKey } }));
}

export function subscribeStoredString(key: string, listener: () => void): () => void {
  const storageKey = tenantStorageKey(key);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) listener();
  };
  const onSameTab = (event: Event) => {
    if ((event as CustomEvent<{ key: string }>).detail?.key === storageKey) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(sameTabStorageEvent, onSameTab);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(sameTabStorageEvent, onSameTab);
  };
}

export function useStoredString(key: string, fallback: string): string {
  const subscribe = useCallback(
    (listener: () => void) => subscribeStoredString(key, listener),
    [key],
  );
  const getSnapshot = useCallback(
    () => window.localStorage.getItem(tenantStorageKey(key)) ?? fallback,
    [fallback, key],
  );
  const getServerSnapshot = useCallback(() => fallback, [fallback]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
