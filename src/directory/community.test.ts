import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import {
  aggregatePrices,
  cleanup,
  confirmSubmission,
  details,
  moderate,
  summary,
  type Price,
} from "./community.ts";
import { parseSubmission } from "./communityFields.ts";
import type { Practice } from "./types.ts";

test("community fields reject invalid ratings, fees, dates and unsolicited fields", () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({
    email: " Private@Example.org ",
    practiceId: "demo",
    consent: "yes",
    booking: "3",
    wait: "5",
    accessibility: "4",
    month: "2025-05",
    status: "approved",
  }))
    form.set(k, v);
  assert.deepEqual(parseSubmission(form, "review"), {
    email: "private@example.org",
    practiceId: "demo",
    data: {
      booking: 3,
      wait: 5,
      accessibility: 4,
      month: "2025-05",
      display: "",
      comment: "",
    },
  });
  form.set("booking", "6");
  assert.throws(() => parseSubmission(form, "review"));
  form.set("booking", "3");
  form.set("month", "2999-01");
  assert.throws(() => parseSubmission(form, "review"));
  form.set("month", "2025-05");
  for (const [k, v] of Object.entries({
    amount: "125.50",
    currency: "aud",
    source: "pilot",
    service: "Class 1 renewal",
  }))
    form.set(k, v);
  assert.equal(parseSubmission(form, "price").data.amount, 125.5);
  for (const amount of ["NaN", "-1", "5.001", "3e3"]) {
    form.set("amount", amount);
    assert.throws(() => parseSubmission(form, "price"));
  }
});

test("fees are grouped by service, inclusions, currency and origin, per unique pilot", () => {
  const price = (
    email: string,
    amount: number,
    date: string,
    changes: Partial<Price> = {},
  ) => ({
    email,
    amount,
    currency: "AUD",
    date,
    service: "Class 2 initial",
    source: "pilot" as const,
    inclusions: "",
    count: 1,
    stale: false,
    ...changes,
  });
  const result = aggregatePrices(
    [
      price("a", 50, "2026-05"),
      price("a", 80, "2026-06"),
      price("b", 90, "2026-07"),
      price("c", 110, "2025-11"),
      price("d", 100, "2026-01", { currency: "NZD" }),
      price("a", 200, "2026-09", { inclusions: "extras" }),
      price("e", 300, "2026-11", { source: "practice" }),
    ],
    "2026-12-25",
  );
  assert.deepEqual(
    result.map((p) => [p.amount, p.stale, p.count]),
    [
      [300, false, 1],
      [200, false, 1],
      [85, false, 2],
      [100, true, 1],
    ],
  );
  assert.ok(!JSON.stringify(result).includes("email"));
});

test("moderation preserves previous reviews until approval, enforces claims and date limits", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(
    readFileSync(
      new URL("../../migrations/0002_community.sql", import.meta.url),
      "utf8",
    ),
  );
  const db = {
    prepare(query: string) {
      const stmt = sql.prepare(query);
      let params: (string | number | null)[] = [];
      return {
        bind(...values: typeof params) {
          params = values;
          return this;
        },
        first() {
          return stmt.get(...params);
        },
        all() {
          return { results: stmt.all(...params) };
        },
        run() {
          return query.includes("RETURNING")
            ? { results: stmt.all(...params) }
            : { meta: stmt.run(...params) };
        },
      };
    },
    batch(statements: { run: () => unknown }[]) {
      return statements.map((s) => s.run());
    },
  } as unknown as D1Database;
  const add = (id: string, kind: string, data: unknown, status = "pending") =>
    sql
      .prepare(
        "INSERT INTO directory_submissions(id,practiceId,email,kind,status,created,data) VALUES(?, 'demo', 'private@example.org', ?, ?, '2020-01-01', ?)",
      )
      .run(id, kind, status, JSON.stringify(data));
  const vote = { booking: 4, wait: 3, accessibility: 5 };
  add("first", "review", vote);
  await moderate(db, "first", "approve", "admin");
  add("second", "review", { ...vote, booking: 1 });
  assert.equal((await details(db, "demo")).reviews[0].booking, 4);
  await moderate(db, "second", "approve", "admin");
  assert.equal((await details(db, "demo")).reviews.length, 1);
  const [practice] = await summary(db, [{ id: "demo" } as Practice]);
  assert.equal(practice.rating, 3);
  assert.equal(practice.reviewCount, 1);
  add("ad", "sponsor", { message: "private" });
  const options = { starts: "2020-01-01", ends: "2999-01-01", invoice: "ABC" };
  await assert.rejects(moderate(db, "ad", "approve", "admin", options));
  add("claim", "claim", {});
  await moderate(db, "claim", "approve", "admin");
  await assert.rejects(
    moderate(db, "ad", "approve", "admin", {
      ...options,
      logo: "https://example.org/test.png",
    }),
  );
  await moderate(db, "ad", "approve", "admin", options);
  assert.equal((await summary(db, [practice]))[0].sponsored, true);
  assert.ok(!JSON.stringify(await details(db, "demo")).includes("private"));
  sql.exec("UPDATE directory_submissions SET ends='2020-01-02' WHERE id='ad'");
  assert.equal((await summary(db, [practice]))[0].sponsored, false);
  add("expired", "review", vote, "unconfirmed");
  await cleanup(db);
  assert.equal(
    sql.prepare("SELECT * FROM directory_submissions WHERE id='expired'").get(),
    undefined,
  );
  add("optout", "remove", {}, "unconfirmed");
  sql
    .prepare(
      "UPDATE directory_submissions SET created=?, tokenHash='key' WHERE id='optout'",
    )
    .run(new Date().toISOString());
  assert.equal(await confirmSubmission(db, "wrong"), undefined);
  assert.equal((await details(db, "demo")).reviews.length, 1);
  assert.equal((await confirmSubmission(db, "key")).kind, "remove");
  assert.equal(await confirmSubmission(db, "key"), undefined);
  assert.equal((await details(db, "demo")).reviews.length, 0);
  sql.close();
});
