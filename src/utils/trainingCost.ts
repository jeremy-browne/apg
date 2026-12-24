export const MAX_AMOUNT = 1_000_000;

export interface CostInputs {
  dualRate: string;
  dualHours: string;
  soloRate: string;
  soloHours: string;
  /** One-off amounts: exams, medical, membership, other. */
  extras: string[];
}

export interface CostTotal {
  /** Sum of the lines that can be worked out, in dollars. */
  total: number;
  empty: number;
  invalid: number;
  complete: boolean;
}

const NUMBER = /^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/;

/** A number, `null` for an empty field, or `undefined` for something unusable. */
export function parseAmount(raw: string): number | null | undefined {
  const text = raw.trim().replace(/^\$\s*/, "");
  if (!raw.trim()) return null;
  if (!/\d/.test(text) || !NUMBER.test(text)) return undefined;
  const value = Number(text.replaceAll(",", ""));
  return value <= MAX_AMOUNT ? value : undefined;
}

// The epsilon keeps half-cents such as 1.005 from rounding down.
const toCents = (dollars: number) => Math.round((dollars + Number.EPSILON) * 100);

export function addUp(inputs: CostInputs): CostTotal {
  const dual = [inputs.dualRate, inputs.dualHours].map(parseAmount);
  const solo = [inputs.soloRate, inputs.soloHours].map(parseAmount);
  const extras = inputs.extras.map(parseAmount);
  const all = [...dual, ...solo, ...extras];

  let cents = 0;
  for (const [rate, hours] of [dual, solo]) {
    if (rate != null && hours != null) cents += toCents(rate * hours);
  }
  for (const amount of extras) {
    if (amount != null) cents += toCents(amount);
  }

  const empty = all.filter((value) => value === null).length;
  const invalid = all.filter((value) => value === undefined).length;
  return { total: cents / 100, empty, invalid, complete: empty + invalid === 0 };
}

export function formatDollars(amount: number): string {
  return amount.toLocaleString("en-AU", {
    style: "currency",
    currency: "AUD",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}

/** Table cell text for one column. */
export function describeTotal({ total, empty, invalid, complete }: CostTotal): { main: string; note: string } {
  if (complete) return { main: formatDollars(total), note: "" };
  const missing = [empty && `${empty} empty`, invalid && `${invalid} to fix`].filter(Boolean).join(", ");
  return { main: "Not complete", note: `${formatDollars(total)} so far, ${missing}` };
}

export function describeDifference(rpc: CostTotal, rpl: CostTotal): string {
  if (!rpc.complete || !rpl.complete) return "Fill in every field to see the difference.";
  const cents = Math.round((rpl.total - rpc.total) * 100);
  if (cents === 0) return "Both cost the same.";
  return `The ${cents > 0 ? "RPC" : "RPL"} costs ${formatDollars(Math.abs(cents) / 100)} less.`;
}
