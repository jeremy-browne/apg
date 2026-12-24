import assert from "node:assert/strict";
import { test } from "node:test";
import { addUp, describeDifference, describeTotal, parseAmount, type CostInputs } from "./trainingCost.ts";

const full: CostInputs = {
  dualRate: "300", dualHours: "20", soloRate: "200", soloHours: "5", extras: ["190", "0", "0", "100"],
};

test("reads plain, decimal, dollar and comma amounts", () => {
  for (const [raw, value] of [["0", 0], [" 25 ", 25], ["329.50", 329.5], [".5", 0.5], ["20.", 20], ["$1,250", 1250], ["1000000", 1e6]] as const) {
    assert.equal(parseAmount(raw), value, raw);
  }
});

test("tells empty apart from invalid", () => {
  for (const raw of ["", "   "]) assert.equal(parseAmount(raw), null);
  for (const raw of ["-5", "abc", "1,5", "1.2.3", "1e5", "330/hr", "$", ".", ",", "1000000.01", "9".repeat(400), "Infinity", "NaN"]) {
    assert.equal(parseAmount(raw), undefined, raw);
  }
});

test("adds rates times hours and one-off costs", () => {
  assert.deepEqual(addUp(full), { total: 7290, empty: 0, invalid: 0, complete: true });
});

test("keeps cents exact with decimals", () => {
  const sum = addUp({ dualRate: "329.95", dualHours: "20.5", soloRate: "0.1", soloHours: "3", extras: ["0.1", "0.2", "1.005"] });
  assert.equal(sum.total, 6763.98 + 0.3 + 0.1 + 0.2 + 1.01);
});

test("counts zero as an answer", () => {
  const zero = addUp({ dualRate: "0", dualHours: "0", soloRate: "0", soloHours: "0", extras: ["0"] });
  assert.deepEqual(zero, { total: 0, empty: 0, invalid: 0, complete: true });
  assert.equal(describeTotal(zero).main, "$0");
});

test("handles the largest amounts allowed", () => {
  const big = addUp({ dualRate: "1000000", dualHours: "1000000", soloRate: "1000000", soloHours: "1000000", extras: ["1000000"] });
  assert.equal(big.total, 2_000_001_000_000);
  assert.equal(describeTotal(big).main, "$2,000,001,000,000");
});

test("never shows a partial sum as the total", () => {
  const partial = addUp({ ...full, dualRate: "" });
  assert.equal(partial.complete, false);
  assert.deepEqual(describeTotal(partial), { main: "Not complete", note: "$1,290 so far, 1 empty" });

  const bad = addUp({ ...full, dualRate: "", soloRate: "-1" });
  assert.deepEqual(describeTotal(bad), { main: "Not complete", note: "$290 so far, 1 empty, 1 to fix" });
  assert.equal(describeDifference(partial, addUp(full)), "Fill in every field to see the difference.");
});

test("names the cheaper option", () => {
  const dearer = addUp({ ...full, extras: ["190.50"] });
  const base = addUp({ ...full, extras: ["190"] });
  assert.equal(describeDifference(base, dearer), "The RPC costs $0.50 less.");
  assert.equal(describeDifference(dearer, base), "The RPL costs $0.50 less.");
  assert.equal(describeDifference(base, base), "Both cost the same.");
});
