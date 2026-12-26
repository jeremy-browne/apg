import { db, published, demo } from "./db";
import { readSnapshot } from "./storage";
import { summary } from "./community";
import { samples, examples } from "./sample";
import type { Practice } from "./types";

export async function directory(): Promise<{ practices: Practice[]; checkedAt: string | null }> {
  if (!published()) return { practices: [], checkedAt: null };
  if (demo && !import.meta.env.DEV) return { practices: examples(samples), checkedAt: null };
  const connection = await db();
  const data = await readSnapshot(connection);
  const practices = await summary(connection, data.practices);
  return { ...data, practices: demo ? examples(practices) : practices };
}
