import { test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "apg-miniflare";
import { readFileSync } from "node:fs";
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { previewSnapshot } from "./preview.ts";
import { publish, readPractice, readSnapshot, prune } from "./storage.ts";
import { samples } from "./sample.ts";

test("Preview snapshots are branch-specific, with examples only when no file exists", async () => {
  const mf = new Miniflare({ modules: true, script: "export default {}", r2Buckets: ["MEDIA"] });
  try {
    const bucket = (await mf.getR2Bucket("MEDIA")) as unknown as R2Bucket;
    const key = "directory-preview/test.json";
    const data = { checkedAt: "2026-12-26T00:00:00Z", practices: [{ ...samples[0], id: "clinic" }] };
    await bucket.put(key, JSON.stringify(data));
    assert.deepEqual(await previewSnapshot(bucket, key), data);
    const other = await previewSnapshot(bucket, "directory-preview/other.json");
    assert.equal(other.checkedAt, null);
    assert.equal(other.practices.length, samples.length);
    await bucket.put(key, JSON.stringify({ ...data, practices: [] }));
    await assert.rejects(previewSnapshot(bucket, key), /Invalid directory preview/);
  } finally {
    await mf.dispose();
  }
});

test("D1 atomically switches directory versions and preserves the last good import", async () => {
  const mf = new Miniflare({
    workers: [{ name: "test", modules: true, script: "export default {}", d1Databases: ["DB"] }],
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const sql = readFileSync(new URL("../../migrations/0001_directory.sql", import.meta.url), "utf8");
    for (const statement of sql.split(";")) if (statement.trim()) await db.prepare(statement).run();
    assert.deepEqual(await readSnapshot(db), { practices: [], checkedAt: null });
    await assert.rejects(publish(db, samples, "CASA", "admin"));
    await publish(db, samples, "demo", "admin");
    const first = await readSnapshot(db);
    assert.equal(first.practices.length, samples.length);
    assert.deepEqual(first.practices, [...samples].sort((a, b) => (a.id < b.id ? -1 : 1)));
    assert.deepEqual(await readPractice(db, samples[0].id), { practices: [samples[0]], checkedAt: first.checkedAt });
    await assert.rejects(publish(db, [samples[0], samples[0]], "demo", "admin"));
    assert.deepEqual(await readSnapshot(db), first);
    await assert.rejects(publish(db, [], "demo", "admin"));
    await publish(db, [samples[1]], "demo", "admin");
    await prune(db);
    assert.deepEqual((await readSnapshot(db)).practices, [samples[1]]);
    // A listing left out of the new directory is gone at once.
    assert.deepEqual(await readPractice(db, samples[0].id), { practices: [], checkedAt: null });
  } finally {
    await mf.dispose();
  }
});
