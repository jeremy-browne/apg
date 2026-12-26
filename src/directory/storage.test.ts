import { test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "apg-miniflare";
import { readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { publish, readSnapshot, prune } from "./storage.ts";
import { samples } from "./sample.ts";

test("D1 atomically switches directory versions and preserves the last good import", async () => {
  const mf = new Miniflare({
    workers: [{ name: "test", modules: true, script: "export default {}", d1Databases: ["DB"] }],
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const sql = readFileSync(new URL("../../migrations/0001_directory.sql", import.meta.url), "utf8");
    for (const statement of sql.split(";")) if (statement.trim()) await db.prepare(statement).run();
    await assert.rejects(publish(db, samples, "CASA", "admin"));
    await publish(db, samples, "demo", "admin");
    const first = await readSnapshot(db);
    assert.equal(first.practices.length, samples.length);
    await assert.rejects(publish(db, [samples[0], samples[0]], "demo", "admin"));
    assert.deepEqual(await readSnapshot(db), first);
    await assert.rejects(publish(db, [], "demo", "admin"));
    await publish(db, [samples[1]], "demo", "admin");
    await prune(db);
    assert.deepEqual((await readSnapshot(db)).practices, [samples[1]]);
  } finally {
    await mf.dispose();
  }
});
