import type { D1Database } from "@cloudflare/workers-types";
import type { Practice } from "./types.ts";

export async function readSnapshot(db: D1Database) {
  // One string for the whole list takes far less Worker CPU than a row per practice.
  // D1 allows 2 MB per string. 795 practices use about 0.3 MB.
  const row = await db
    .prepare(
      `SELECT (SELECT checked_at FROM directory_imports WHERE id=(SELECT snapshot FROM directory_live)) checked_at,
      '[' || group_concat(record) || ']' records FROM (SELECT p.record FROM directory_live l
      JOIN directory_practices p ON p.snapshot=l.snapshot ORDER BY p.id)`,
    )
    .first<{ checked_at: string | null; records: string | null }>();
  return {
    practices: JSON.parse(row?.records ?? "[]") as Practice[],
    checkedAt: row?.checked_at ?? null,
  };
}

// A practice page needs one listing, found by primary key, not all of them.
export async function readPractice(db: D1Database, id: string) {
  const row = await db
    .prepare(
      `SELECT record, checked_at FROM directory_live l JOIN directory_imports i ON i.id=l.snapshot
    JOIN directory_practices p ON p.snapshot=l.snapshot AND p.id=?`,
    )
    .bind(id)
    .first<{ record: string; checked_at: string }>();
  return {
    practices: row ? [JSON.parse(row.record) as Practice] : [],
    checkedAt: row?.checked_at ?? null,
  };
}

// Stage in bounded batches. Readers continue to see the last complete snapshot until the final swap.
export async function publish(
  db: D1Database,
  practices: Practice[],
  source: string,
  actor: string,
) {
  if (!practices.length) throw new Error("Refusing an empty directory.");
  if (
    source !== "demo" &&
    practices.some((item) => item.id.startsWith("sample-"))
  ) {
    throw new Error("Sample IDs are reserved for previews.");
  }
  const key = crypto.randomUUID();
  const previous = await db
    .prepare("SELECT snapshot FROM directory_live")
    .first<string>("snapshot");
  await db
    .prepare("INSERT INTO directory_imports VALUES (?,?,?,?,?,?,?)")
    .bind(
      key,
      new Date().toISOString(),
      source,
      actor,
      "staging",
      practices.length,
      "",
    )
    .run();
  try {
    // Use one bound JSON array per chunk to stay below D1 statement and parameter limits.
    for (let pos = 0; pos < practices.length; pos += 100) {
      await db
        .prepare(
          `INSERT INTO directory_practices(snapshot,id,record)
        SELECT ?,json_extract(value,'$.id'),value FROM json_each(?)`,
        )
        .bind(key, JSON.stringify(practices.slice(pos, pos + 100)))
        .run();
    }
    const result = await db.batch([
      db
        .prepare(
          "INSERT INTO directory_live VALUES (1,?) ON CONFLICT(singleton) DO UPDATE SET snapshot=excluded.snapshot WHERE snapshot IS ?",
        )
        .bind(key, previous),
      db
        .prepare(
          "UPDATE directory_imports SET status='published' WHERE id=? AND id=(SELECT snapshot FROM directory_live)",
        )
        .bind(key),
    ]);
    if (!result[0].meta.changes)
      throw new Error(
        "Concurrent publication. Review the latest directory and retry.",
      );
  } catch (error) {
    await db
      .prepare(
        "UPDATE directory_imports SET status='failed' WHERE id=? AND status='staging'",
      )
      .bind(key)
      .run();
    throw error;
  }
}
export async function prune(db: D1Database) {
  await db
    .prepare(
      `DELETE FROM directory_practices WHERE snapshot IN
    (SELECT id FROM directory_imports WHERE datetime(checked_at)<datetime('now','-7 days'))
    AND snapshot NOT IN (SELECT snapshot FROM directory_live)
    AND snapshot NOT IN (SELECT id FROM directory_imports WHERE status='published' ORDER BY checked_at DESC LIMIT 2)`,
    )
    .run();
}
