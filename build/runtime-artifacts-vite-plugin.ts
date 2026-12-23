import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function packageRuntimeArtifacts(root: string) {
  const distDirectory = resolve(root, "dist");
  const legacySitesDirectory = resolve(distDirectory, ".openai");
  const runtimeDirectory = resolve(distDirectory, "runtime");
  const drizzleSource = resolve(root, "drizzle");

  await rm(legacySitesDirectory, { recursive: true, force: true });
  await rm(runtimeDirectory, { recursive: true, force: true });

  if (await exists(drizzleSource)) {
    const drizzleOutput = resolve(runtimeDirectory, "drizzle");
    await mkdir(runtimeDirectory, { recursive: true });
    await cp(drizzleSource, drizzleOutput, { recursive: true });
  }

  // 生产自托管运行在 wrangler dev 上，关闭本地 observability 追踪落盘，避免 miniflare-wobs-trace-store 无限膨胀占满磁盘
  const wranglerConfigPath = resolve(distDirectory, "server", "wrangler.json");
  if (await exists(wranglerConfigPath)) {
    const raw = await readFile(wranglerConfigPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      parsed.observability = { enabled: false };
      await writeFile(wranglerConfigPath, JSON.stringify(parsed), "utf8");
    }
  }
}

export function runtimeArtifacts(): Plugin {
  let root = process.cwd();

  return {
    name: "forge-runtime-artifacts",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    async closeBundle() {
      await packageRuntimeArtifacts(root);
    },
  };
}
