import "server-only";
import { parseConfig, type AppConfig } from "./parse";

export * from "./parse";

let cached: AppConfig | undefined;

/** Memoised production config from process.env. */
export function getConfig(): AppConfig {
  cached ??= parseConfig(process.env);
  return cached;
}
