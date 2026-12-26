import type { D1Database } from "@cloudflare/workers-types";
import type { Practice } from "./types.ts";
import type { Kind } from "./communityFields.ts";

export type Review = {
  booking: number;
  wait: number;
  accessibility: number;
  comment: string;
  display: string;
  month: string;
};
export type Price = {
  service: string;
  amount: number;
  currency: string;
  date: string;
  source: "pilot" | "practice";
  inclusions: string;
  count: number;
  stale: boolean;
};
export type Submission = {
  id: string;
  practiceId: string;
  email: string;
  kind: Kind;
  created: string;
  status: string;
  data: Record<string, string | number>;
  starts?: string;
  ends?: string;
};
type Row = Omit<Submission, "data"> & { data: string };
export type Options = {
  starts?: string;
  ends?: string;
  invoice?: string;
  description?: string;
  logo?: string;
};
const today = () => new Date().toISOString().slice(0, 10);

export function aggregatePrices(
  rows: (Price & { email: string })[],
  now = today(),
): Price[] {
  // Count each pilot once per comparable service. Never mix currencies, bundles or sources.
  const groups = new Map<string, Map<string, Price>>();
  for (const row of rows) {
    const { email, ...price } = row;
    const months =
      (Number(now.slice(0, 4)) - Number(price.date.slice(0, 4))) * 12 +
      Number(now.slice(5, 7)) -
      Number(price.date.slice(5, 7));
    if (months > 12 || months < 0) continue;
    price.stale = months > 6;
    const key = JSON.stringify([
      price.source,
      price.service,
      price.currency,
      price.inclusions.trim().toLowerCase(),
    ]);
    const group = groups.get(key) ?? new Map<string, Price>();
    const who = price.source === "practice" ? "clinic" : email;
    if ((group.get(who)?.date ?? "") < price.date) group.set(who, price);
    groups.set(key, group);
  }
  return Array.from(groups.values(), (group) => {
    const values = [...group.values()].sort((a, b) => a.amount - b.amount);
    const latest = values.reduce((a, b) => (a.date > b.date ? a : b));
    const n = values.length;
    const median =
      (values[Math.floor(n / 2)].amount +
        values[Math.floor((n - 1) / 2)].amount) /
      2;
    return {
      ...latest,
      amount: Math.round(median * 100) / 100,
      count: n,
      stale: values.some((p) => p.stale),
    };
  }).sort(
    (a, b) => b.source.localeCompare(a.source) || b.date.localeCompare(a.date),
  );
}

async function published(db: D1Database, id?: string) {
  const day = today();
  const { results } = await db
    .prepare(
      `SELECT kind,practiceId,data,email FROM directory_submissions
    WHERE status='approved' AND kind IN ('review','price','sponsor')
    AND (kind!='sponsor' OR (starts<=? AND ends>=?)) ${id ? "AND practiceId=?" : ""}
    ORDER BY created DESC`,
    )
    .bind(day, day, ...(id ? [id] : []))
    .all<Row>();
  const groups = new Map<
    string,
    {
      reviews: Review[];
      prices: (Price & { email: string })[];
      description?: string;
      logo?: string;
      sponsored: boolean;
    }
  >();
  for (const row of results) {
    if (!groups.has(row.practiceId))
      groups.set(row.practiceId, { reviews: [], prices: [], sponsored: false });
    const group = groups.get(row.practiceId)!;
    const value = JSON.parse(row.data);
    if (row.kind === "review") group.reviews.push(value);
    if (row.kind === "price") group.prices.push({ ...value, email: row.email });
    if (row.kind === "sponsor" && !group.sponsored) {
      group.sponsored = true;
      group.description = value.description;
      group.logo = value.logo;
    }
  }
  return groups;
}

export async function details(db: D1Database, practiceId: string) {
  const g = (await published(db, practiceId)).get(practiceId);
  return {
    reviews: g?.reviews ?? [],
    prices: aggregatePrices(g?.prices ?? []),
    logo: g?.logo,
    description: g?.description,
  };
}

export async function summary(
  db: D1Database,
  practices: Practice[],
  id?: string,
): Promise<Practice[]> {
  const groups = await published(db, id);
  return practices.map((p) => {
    const group = groups.get(p.id);
    const reviews = group?.reviews ?? [];
    const total = reviews.reduce(
      (s, r) => s + r.booking + r.wait + r.accessibility,
      0,
    );
    return {
      ...p,
      sponsored: !!group?.sponsored,
      reviewCount: reviews.length,
      rating: reviews.length
        ? Math.round((total * 10) / (reviews.length * 3)) / 10
        : undefined,
      prices: aggregatePrices(group?.prices ?? [])
        .filter((p) => !p.stale)
        .map(({ service, amount, currency, date, source }) => ({
          service,
          amount,
          currency,
          date,
          source,
        })),
    };
  });
}

export async function adminData(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT id,practiceId,email,kind,created,status,data,starts,ends
    FROM directory_submissions WHERE status IN ('approved','pending') ORDER BY status DESC, created DESC`,
    )
    .all<Row>();
  const { results: stats } = await db
    .prepare(
      `SELECT practiceId,event,sum(total) total FROM directory_events
    WHERE day>=date('now','-29 days') GROUP BY practiceId,event`,
    )
    .all<{ practiceId: string; event: string; total: number }>();
  return {
    submissions: results.map((r): Submission => ({
      ...r,
      data: JSON.parse(r.data),
    })),
    stats,
  };
}

function validDate(s?: string) {
  return (
    !!s &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s)
  );
}

export async function moderate(
  db: D1Database,
  id: string,
  action: "approve" | "reject" | "remove",
  actor: string,
  options: Options = {},
): Promise<void> {
  if (!actor || !["approve", "reject", "remove"].includes(action))
    throw new Error("Invalid moderation request.");
  const row = await db
    .prepare("SELECT * FROM directory_submissions WHERE id=?")
    .bind(id)
    .first<Row>();
  if (!row || row.status !== (action === "remove" ? "approved" : "pending"))
    throw new Error("Submission is no longer available.");
  const data = JSON.parse(row.data);
  const batch = [];
  const sponsor = action === "approve" && row.kind === "sponsor";
  const requiresClaim =
    sponsor ||
    (action === "approve" &&
      row.kind === "price" &&
      data.source === "practice");
  if (sponsor) {
    if (
      !validDate(options.starts) ||
      !validDate(options.ends) ||
      options.starts! > options.ends! ||
      options.ends! < today() ||
      !options.invoice?.trim() ||
      options.invoice.length > 100
    )
      throw new Error(
        "Enter a paid invoice reference and valid sponsorship dates.",
      );
    if (
      (options.description?.length ?? 0) > 500 ||
      (options.logo &&
        !/^\/(images|_emdash\/api\/media\/file)\/[\w/-]+\.(png|webp|jpe?g)$/i.test(
          options.logo,
        ))
    ) {
      throw new Error(
        "Use a local PNG, WebP or JPEG and up to 500 description characters.",
      );
    }
    data.description = options.description?.trim();
    data.logo = options.logo;
  }
  if (action === "approve" && row.kind === "review") {
    batch.push(
      db
        .prepare(
          `UPDATE directory_submissions SET status='removed'
      WHERE practiceId=? AND email=? AND kind='review' AND status='approved'
      AND EXISTS(SELECT 1 FROM directory_submissions WHERE id=? AND status='pending')`,
        )
        .bind(row.practiceId, row.email, id),
    );
  }
  const status = { approve: "approved", reject: "rejected", remove: "removed" }[
    action
  ];
  batch.push(
    db
      .prepare(
        `UPDATE directory_submissions SET status=?, data=?, starts=?,ends=?,invoice=coalesce(?,invoice)
    WHERE id=? AND status=? ${
      requiresClaim
        ? `AND EXISTS (SELECT 1 FROM directory_submissions WHERE kind='claim'
      AND status='approved' AND practiceId=? AND email=?)`
        : ""
    }`,
      )
      .bind(
        status,
        JSON.stringify(data),
        sponsor ? options.starts : null,
        sponsor ? options.ends : null,
        sponsor ? options.invoice : null,
        id,
        row.status,
        ...(requiresClaim ? [row.practiceId, row.email] : []),
      ),
  );
  batch.push(
    db
      .prepare(
        "INSERT INTO directory_moderation(submission,actor,action) SELECT ?,?,? WHERE changes()=1",
      )
      .bind(id, actor, action),
  );
  const updates = await db.batch(batch);
  if (updates[updates.length - 2].meta.changes !== 1)
    throw new Error(
      "Check submission status and verify the practice claim for this email first.",
    );
}

export async function cleanup(db: D1Database): Promise<string> {
  await db.batch([
    db.prepare("DELETE FROM directory_limits WHERE expires<unixepoch()"),
    db
      .prepare(
        "DELETE FROM directory_submissions WHERE status='unconfirmed' AND created < ?",
      )
      .bind(new Date(Date.now() - 7 * 86400000).toISOString()),
    db.prepare(
      "DELETE FROM directory_events WHERE day<date('now','-365 days')",
    ),
    db
      .prepare(
        "DELETE FROM directory_submissions WHERE status IN ('removed','rejected') AND created < ?",
      )
      .bind(new Date(Date.now() - 90 * 86400000).toISOString()),
  ]);
  const { results } = await db
    .prepare(
      `SELECT kind,count(*) total FROM directory_submissions WHERE status='pending' GROUP BY kind`,
    )
    .all<{ kind: string; total: number }>();
  const { results: expiring } = await db
    .prepare(
      `SELECT practiceId, ends FROM directory_submissions WHERE kind='sponsor' AND status='approved' AND ends BETWEEN date('now') AND date('now','+7 days')`,
    )
    .all<{ practiceId: string; ends: string }>();
  return [
    "Awaiting moderation",
    ...results.map((r) => r.kind + " " + r.total),
    "Sponsorships expiring within seven days",
    ...expiring.map((r) => r.practiceId + " " + r.ends),
  ].join("\n");
}

// Consume an email token and honour opt-out in a single D1 transaction. A replay
// cannot affect reviews created after the removal was confirmed.
export async function confirmSubmission(
  database: D1Database,
  tokenHash: string,
) {
  const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
  const [, confirmed] = await database.batch<{ kind: Kind }>([
    database
      .prepare(
        `UPDATE directory_submissions SET status='removed',tokenHash=NULL,data='{}'
      WHERE kind='review' AND (practiceId,email) IN (
        SELECT practiceId,email FROM directory_submissions
        WHERE kind='remove' AND tokenHash=? AND status='unconfirmed' AND created>=?
      )`,
      )
      .bind(tokenHash, cutoff),
    database
      .prepare(
        `UPDATE directory_submissions SET tokenHash=NULL,
      status=CASE WHEN kind='remove' THEN 'removed' ELSE 'pending' END
      WHERE tokenHash=? AND status='unconfirmed' AND created>=? RETURNING kind`,
      )
      .bind(tokenHash, cutoff),
  ]);
  return confirmed.results[0];
}
