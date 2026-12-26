import { db, published, demo, directorySnapshot } from "./db";
import { summary } from "./community";
import { examples } from "./sample";
import { readPractice } from "./storage";
import type { Practice } from "./types";

export async function directory(): Promise<{ practices: Practice[]; checkedAt: string | null }> {
  if (!published()) return { practices: [], checkedAt: null };
  const data = await directorySnapshot();
  if (demo && !import.meta.env.DEV) return data;
  const practices = await summary(await db(), data.practices);
  return { ...data, practices: demo ? examples(practices) : practices };
}

export async function directoryPractice(id: string): Promise<{ practice?: Practice; checkedAt: string | null }> {
  if (demo) {
    const { practices, checkedAt } = await directory();
    return { practice: practices.find((p) => p.id === id), checkedAt };
  }
  if (!published()) return { checkedAt: null };
  const connection = await db();
  const { practices, checkedAt } = await readPractice(connection, id);
  return { practice: (await summary(connection, practices, id))[0], checkedAt };
}
