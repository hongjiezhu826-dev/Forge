declare const __FORGE_BUILD_RELEASE_ID__: string | undefined;

export const PRODUCT_VERSION = "10.0.0";
export const FALLBACK_RELEASE_ID = "forge-20261218-v10.0.0-r101";
export const RELEASE_ID: string =
  typeof __FORGE_BUILD_RELEASE_ID__ === "string" && __FORGE_BUILD_RELEASE_ID__.trim()
    ? __FORGE_BUILD_RELEASE_ID__.trim()
    : FALLBACK_RELEASE_ID;

const releaseReloadStoragePrefix = "forge-release-reload";

type ReleaseReloadStorage = Pick<Storage, "getItem" | "setItem">;

export function createReleaseResponse(): Response {
  return Response.json(
    { release: RELEASE_ID },
    {
      headers: {
        "Cache-Control": "no-store, must-revalidate",
        "X-Forge-Release": RELEASE_ID,
      },
    },
  );
}

export function claimReleaseMismatchReload(
  storage: ReleaseReloadStorage,
  clientRelease: string,
  serverRelease: string,
): boolean {
  if (!clientRelease || !serverRelease || clientRelease === serverRelease) {
    return false;
  }

  const storageKey = `${releaseReloadStoragePrefix}:${clientRelease}:${serverRelease}`;

  try {
    if (storage.getItem(storageKey)) {
      return false;
    }

    storage.setItem(storageKey, "1");
    return true;
  } catch {
    return false;
  }
}
