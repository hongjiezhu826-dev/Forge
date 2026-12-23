export const STALE_ASSET_RELOAD_COOLDOWN_MS = 20_000;
const STALE_ASSET_RECOVERY_KEY = "forge:asset-recovery-at";
const REFRESH_QUERY_PARAM = "_forge_refresh";

type RecoveryStorage = Pick<Storage, "getItem" | "setItem">;

const STALE_ASSET_PATTERNS = [
  /dynamically imported module/i,
  /importing a module script failed/i,
  /failed to load module script/i,
  /expected a javascript-or-wasm module script/i,
  /loading chunk[\s\S]*failed/i,
  /chunkloaderror/i,
  /unable to preload css/i,
  /loading css chunk[\s\S]*failed/i,
  /failed to fetch rsc payload/i,
  /invalid server action/i,
  /server action[\s\S]*not found/i,
];

function extractErrorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  if (typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "");
  }
  return String(error);
}

/** 识别发版后旧页面请求旧哈希 JS/CSS 分片或 RSC 版本错配导致的加载异常 */
export function isStaleAssetError(error: unknown): boolean {
  const text = extractErrorText(error);
  if (!text) return false;
  return STALE_ASSET_PATTERNS.some((pattern) => pattern.test(text));
}

/** 冷却时间内只自动硬刷新一次，避免离线或真实故障陷入无限刷新循环 */
export function claimStaleAssetReload(
  storage: RecoveryStorage,
  nowMs = Date.now(),
  cooldownMs = STALE_ASSET_RELOAD_COOLDOWN_MS,
): boolean {
  try {
    const raw = storage.getItem(STALE_ASSET_RECOVERY_KEY);
    if (raw) {
      const lastMs = Number(raw);
      if (Number.isFinite(lastMs) && nowMs - lastMs >= 0 && nowMs - lastMs < cooldownMs) {
        return false;
      }
    }
    storage.setItem(STALE_ASSET_RECOVERY_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}

export function buildRefreshUrl(href: string, nowMs = Date.now()): string {
  const url = new URL(href);
  url.searchParams.set(REFRESH_QUERY_PARAM, String(nowMs));
  return url.toString();
}

export function cleanRefreshParamFromUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (!url.searchParams.has(REFRESH_QUERY_PARAM)) return null;
    url.searchParams.delete(REFRESH_QUERY_PARAM);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function triggerStaleAssetReload(
  navigate: (nextHref: string) => void = (nextHref) => window.location.replace(nextHref),
  nowMs = Date.now(),
): boolean {
  if (typeof window === "undefined") return false;
  if (!claimStaleAssetReload(window.sessionStorage, nowMs)) {
    return false;
  }
  navigate(buildRefreshUrl(window.location.href, nowMs));
  return true;
}
