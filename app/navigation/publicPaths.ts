export const PUBLIC_SHELL_PATHS = ["/login", "/register", "/method", "/candidate"] as const;

export function isPublicShellPath(pathname: string | null): boolean {
  return pathname !== null && PUBLIC_SHELL_PATHS.some((path) => pathname === path || pathname.startsWith(path + "/"));
}

export function isMobileShellPath(pathname: string | null): boolean {
  return pathname !== null && (pathname === "/m" || pathname.startsWith("/m/"));
}
