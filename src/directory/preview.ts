import type { R2Bucket } from "@cloudflare/workers-types";
import { examples, samples } from "./sample.ts";
import type { Practice } from "./types.ts";

export async function previewSnapshot(bucket: Pick<R2Bucket, "get">, key: string) {
  // One atomic object per branch, served only by read-only preview builds.
  // A failed read must not silently replace real listings with examples.
  const object = await bucket.get(key);
  if (!object) return { practices: examples(samples), checkedAt: null };
  const data = await object.json<{ practices: Practice[]; checkedAt: string }>();
  if (!Array.isArray(data.practices) || !data.practices.length || !Number.isFinite(Date.parse(data.checkedAt))) {
    throw new Error("Invalid directory preview snapshot");
  }
  return data;
}
