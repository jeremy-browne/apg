import { db, published, demo, directorySnapshot } from "./db";
import { summary } from "./community";
import { examples } from "./sample";
import type { Practice } from "./types";

export async function directory(): Promise<{ practices: Practice[]; checkedAt: string | null }> {
  if (!published()) return { practices: [], checkedAt: null };
  const data = await directorySnapshot();
  if (demo && !import.meta.env.DEV) return data;
  const practices = await summary(await db(), data.practices);
  return { ...data, practices: demo ? examples(practices) : practices };
}
