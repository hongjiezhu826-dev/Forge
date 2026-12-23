import { env } from "cloudflare:workers";

/** Runtime binding adapter; stable recruitment modules receive dependencies instead. */
export function recruitmentRuntimeDatabase(onMissing: () => Error): D1Database {
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw onMissing();
  return database;
}
