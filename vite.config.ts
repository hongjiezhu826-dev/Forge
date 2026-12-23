import { execFileSync } from "node:child_process";
import vinext from "vinext";
import { defineConfig } from "vite";
import runtimeBindings from "./build/runtime-bindings.json";
import { runtimeArtifacts } from "./build/runtime-artifacts-vite-plugin";

const LOCAL_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const securityE2EConfigPath =
  process.env.FORGE_SECURITY_E2E_WRANGLER_CONFIG?.trim();
const securityE2EStatePath = process.env.FORGE_SECURITY_E2E_STATE_DIR?.trim();

function readRequiredSecurityE2EVariable(
  name:
    | "FORGE_AUTH_USERS_B64"
    | "FORGE_AUTH_OWNERS"
    | "FORGE_AUTH_SESSION_SECRET"
    | "FORGE_SECURITY_E2E_READINESS_NONCE",
) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Security E2E environment is missing ${name}.`);
  }
  return value;
}

const securityE2EAuthVariables = securityE2EConfigPath
  ? {
      FORGE_AUTH_USERS_B64: readRequiredSecurityE2EVariable(
        "FORGE_AUTH_USERS_B64",
      ),
      FORGE_AUTH_OWNERS: readRequiredSecurityE2EVariable("FORGE_AUTH_OWNERS"),
      FORGE_AUTH_SESSION_SECRET: readRequiredSecurityE2EVariable(
        "FORGE_AUTH_SESSION_SECRET",
      ),
    }
  : undefined;
const securityE2EReadinessNonce = securityE2EConfigPath
  ? readRequiredSecurityE2EVariable("FORGE_SECURITY_E2E_READINESS_NONCE")
  : undefined;
const securityE2EReadinessPlugin = securityE2EConfigPath
  ? {
      name: "forge-security-e2e-readiness",
      configureServer(server: {
        middlewares: {
          use: (
            handler: (
              request: { method?: string; url?: string },
              response: {
                end: (body: string) => void;
                setHeader: (name: string, value: string) => void;
                statusCode: number;
              },
              next: () => void,
            ) => void,
          ) => void;
        };
      }) {
        server.middlewares.use((request, response, next) => {
          if (
            request.method !== "GET" ||
            request.url !== "/__forge/security-e2e-readiness" ||
            !securityE2EReadinessNonce
          ) {
            next();
            return;
          }
          response.statusCode = 200;
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end(securityE2EReadinessNonce);
        });
      },
    }
  : undefined;

// Keep local Cloudflare/Miniflare bindings aligned with the production-neutral
// logical contract. Tencent release infrastructure maps these names at deploy.
const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_date: "2026-08-21",
  compatibility_flags: ["nodejs_als", "nodejs_compat"],
  d1_databases: [
    {
      binding: runtimeBindings.database,
      database_name: "forge-hr-os-local-db",
      database_id: LOCAL_PLACEHOLDER_DATABASE_ID,
    },
  ],
  r2_buckets: [
    {
      binding: runtimeBindings.files,
      bucket_name: "forge-hr-os-local-files",
    },
  ],
  triggers: {
    crons: ["*/2 * * * *", "* * * * *", "*/5 * * * *", "0 * * * *"],
  },
};

function resolveBuildReleaseId(command: "build" | "serve"): string | undefined {
  const configured = process.env.FORGE_RELEASE_ID?.trim();
  if (configured) return configured;
  if (command !== "build") return undefined;

  let shortSha = "local";
  try {
    shortSha =
      execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || "local";
  } catch {
    // 非 git 目录构建时退回时间戳版本指纹
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join("");
  return `forge-v10.0.0-${shortSha}-${stamp}`;
}

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  const viteCacheDir = process.env.FORGE_VITE_CACHE_DIR?.trim();
  const buildReleaseId = resolveBuildReleaseId(command);

  return {
    ...(buildReleaseId
      ? { define: { __FORGE_BUILD_RELEASE_ID__: JSON.stringify(buildReleaseId) } }
      : {}),
    ...(viteCacheDir ? { cacheDir: viteCacheDir } : {}),
    server: isCodexSeatbeltSandbox || securityE2EConfigPath
      ? {
          ...(isCodexSeatbeltSandbox
            ? { watch: { useFsEvents: false, usePolling: true } }
            : {}),
          ...(securityE2EConfigPath ? { strictPort: true } : {}),
        }
      : undefined,
    // Group the small modules shared by interactive routes. Leave feature bundles
    // (reports, file viewers and the recruiting workspace) on their own boundaries.
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  { name: "ui-icons", test: /node_modules\/lucide-react\//, priority: 15 },
                  { name: "ui-motion", test: /node_modules\/(?:motion|motion-dom|motion-utils|framer-motion)\//, priority: 15 },
                  { name: "ui-primitives", test: /node_modules\/(?:@base-ui|@floating-ui|@radix-ui)\//, priority: 15 },
                  { name: "ui-controls", test: /\/(?:vendor\/tone|app\/components\/ui)\/(?:ui\/)?(?:[Bb]utton|[Tt]oast|[Dd]ialog|[Ff]ield|tooltip|runtime|cn|visual-viewport|kbd|input|sheet|[Mm]otion|MotionLink|ActionBar|motion-tokens|direction|spinner|glass)\.[tj]sx?$/, priority: 12 },
                  { name: "site-navigation", test: /\/app\/navigation\/(?:Global\w+|WorkspaceSectionLinks|DisplayTools|DueTasks|useGlobalSummary|useUtilitySearch)\.tsx?$/, priority: 10 },
                ],
              },
            },
          },
        },
      },
    },
    plugins: [
      ...(securityE2EReadinessPlugin ? [securityE2EReadinessPlugin] : []),
      vinext(),
      runtimeArtifacts(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        ...(securityE2EConfigPath
          ? {
              configPath: securityE2EConfigPath,
              config: (config) => ({
                vars: {
                  ...(config.vars ?? {}),
                  ...securityE2EAuthVariables,
                },
              }),
            }
          : { config: localBindingConfig }),
        persistState: securityE2EStatePath
          ? { path: securityE2EStatePath }
          : true,
      }),
    ],
  };
});
