import { GlobalAppNavigation } from "./navigation/GlobalAppNavigation";
import type { Viewport } from 'next';
import { cookies } from "next/headers";
import { appearanceAttributes, appearanceCookie, readAppearance } from "./design-system/appearance";
import { AUTH_COOKIE_NAME, verifySingleUserSessionToken } from "./auth/singleUserAuth";
import { AccessManifestProvider } from "./auth/AccessManifestProvider";
import { GlobalExperienceLayer } from "./components/GlobalExperienceLayer";
import { SiteCursor } from "./components/SiteCursor";
import { SiteMotionBoundary } from "./components/SiteMotionBoundary";
import { SiteTransitionBoundary } from "./components/SiteTransitionBoundary";
import { ClientAssetRecovery } from "./components/ClientAssetRecovery";
import { RetiredMascotStorageCleanup } from "./client/RetiredMascotStorageCleanup";
import { ReleaseConsistencyGuard } from "./client/ReleaseConsistencyGuard";
import { LazyGlobalUtilities } from "./navigation/LazyGlobalUtilities";
import { WebVitalsReporter } from "./client/WebVitalsReporter";
import { RELEASE_ID } from "./release/releaseIdentity";
import { DialogProvider } from "./components/DialogProvider";
import { ViewportRouting } from "./navigation/ViewportRouting";
import { DesktopOnlyBoundary } from "./components/access/DesktopOnlyBoundary";
import { ToastProvider, ToastViewport } from "./components/ui/Toast";
import { buildSiteMetadata } from "./siteMetadata";
import { AiRunDockProvider } from "./ai/AiRunDockProvider";
import Loading from "./loading";
import { TodayEntryBoundary } from "./today/TodayEntryBoundary";
import "./design-system/index.css";
import "./globals.css";
import "./components/access/access-state.css";
import "./components/ui/menu.css";
import "./components/ui/mobile/mobile-primitives.css";
import "./navigation/navigation.css";
import "./knowledge/case-comments.css";
import "./visual-system.css";
import "./components/ui/smooth-motion.css";
import "./components/ui/toast-motion.css";
import "./components/ui/motion/forge-motion-primitives.css";
import "./design-system/mobile-foundations.css";

export const generateMetadata = buildSiteMetadata;
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const jar = await cookies();
  const session = await verifySingleUserSessionToken(jar.get(AUTH_COOKIE_NAME)?.value);
  const appearance = readAppearance(jar.get(appearanceCookie)?.value);
  return (
    <html lang="zh-CN" {...appearanceAttributes(appearance)} data-tone-font-size="13" data-forge-account-group={session?.accountGroup?.accountGroupId ?? ""}
      data-forge-account-user={session?.userId ?? ""}>
      <head>
        <meta content={RELEASE_ID} name="forge-release" />
      </head>
      <body data-forge-release={RELEASE_ID}>
        <DesktopOnlyBoundary>
          {session && <ViewportRouting />}
          <SiteMotionBoundary>
          <SiteTransitionBoundary>
          <ToastProvider>
            <DialogProvider>
              <AccessManifestProvider initialManifest={session ? undefined : null}>
                <AiRunDockProvider>
                  <ClientAssetRecovery />
                  <RetiredMascotStorageCleanup />
                  <ReleaseConsistencyGuard releaseId={RELEASE_ID} />
                  {session ? <>
                    <GlobalExperienceLayer />
                    <GlobalAppNavigation initialAppearance={appearance}>
                      <TodayEntryBoundary fallback={<Loading />}>{children}</TodayEntryBoundary>
                    </GlobalAppNavigation>
                    <LazyGlobalUtilities />
                    <WebVitalsReporter />
                  </> : children}
                </AiRunDockProvider>
              </AccessManifestProvider>
            </DialogProvider>
            <ToastViewport />
          </ToastProvider>
          </SiteTransitionBoundary>
          </SiteMotionBoundary>
        </DesktopOnlyBoundary>
        <SiteCursor />
      </body>
    </html>
  );
}
