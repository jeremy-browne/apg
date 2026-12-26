import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { env } from "cloudflare:workers";
import { readSnapshot } from "./storage";
import { previewSnapshot } from "./preview";

export const demo = import.meta.env.DEV || __DIRECTORY_PREVIEW__;
export const published = () => demo || env.DIRECTORY_PUBLIC === "1";
export const enabled = () =>
  !demo &&
  published() &&
  env.DIRECTORY_CONTRIBUTIONS === "1" &&
  !!env.TURNSTILE_SECRET_KEY &&
  !!env.RESEND_API_KEY &&
  !!import.meta.env.PUBLIC_TURNSTILE_SITE_KEY;
export async function db(): Promise<D1Database> {
  if (import.meta.env.DEV) return (await import("./local")).localDb();
  if (__DIRECTORY_PREVIEW__ || !env.DB) throw new Error("Directory storage unavailable.");
  return env.DB as D1Database;
}
export async function directorySnapshot() {
  if (__DIRECTORY_PREVIEW__ && !import.meta.env.DEV) {
    return previewSnapshot(env.MEDIA as R2Bucket, __DIRECTORY_PREVIEW_KEY__);
  }
  return readSnapshot(await db());
}
export async function rawPractices() {
  return (await directorySnapshot()).practices;
}
