import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare-compatible database binding `DB` is unavailable. Configure the deployment runtime to inject the production-neutral `DB` logical binding before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}
