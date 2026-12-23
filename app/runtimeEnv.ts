import { env } from "cloudflare:workers";
import {longContextModel} from '../lib/ai/longContext.mjs';

export function getRuntimeEnv(name: string): string | undefined {
  const workerValue = (env as unknown as Record<string, unknown>)[name];
  const configured=(value:string)=>/^DEEPSEEK_(?:[A-Z_]+_)?MODEL$/.test(name)?longContextModel(value):value;
  if (typeof workerValue === "string") return configured(workerValue);

  if (typeof process !== "undefined") {
    const localValue = process.env[name];
    if (typeof localValue === "string") return configured(localValue);
  }

  return undefined;
}
