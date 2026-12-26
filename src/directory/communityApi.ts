import type { APIRoute } from "astro";
import type { D1Database } from "@cloudflare/workers-types";
import { db, enabled } from "./db";
import { readEnv } from "../utils/env";
import { refreshDirectory } from "./refresh";
import { contributions, parseSubmission, type Kind } from "./communityFields";
import { confirmSubmission } from "./community";
import { ALERT_TO } from "../health";

const json = (message: string, status: number) =>
  Response.json(
    { message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
const hash = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

async function allowed(database: D1Database, key: string, limit: number) {
  const hour = Math.floor(Date.now() / 3600000);
  const counter = await database
    .prepare(
      `INSERT INTO directory_limits(bucket,count,expires) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`,
    )
    .bind(await hash(hour + ":" + key), (hour + 1) * 3600)
    .first<{ count: number }>();
  return !!counter && counter.count <= limit;
}
async function send(to: string, subject: string, text: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + readEnv("RESEND_API_KEY"),
    },
    body: JSON.stringify({
      from: "Aussie Pilot Guide <hello@aussiepilotguide.com>",
      to: [to],
      subject,
      text,
    }),
  });
  if (!response.ok) throw new Error("Delivery failed");
}

export function submit(kind: Kind): APIRoute {
  return async ({ request, url, site }) => {
    if (
      !enabled() ||
      !site ||
      !readEnv("RESEND_API_KEY") ||
      !readEnv("TURNSTILE_SECRET_KEY")
    )
      return json("Submissions are currently unavailable.", 503);
    if (
      request.headers.get("origin") !== url.origin ||
      url.origin !== site.origin
    )
      return json("Open this form on Aussie Pilot Guide.", 403);
    if (
      !request.headers.has("content-length") ||
      Number(request.headers.get("content-length")) > 16384
    )
      return json("Submission too large.", 413);
    try {
      const form = await request.formData();
      let fields;
      try {
        fields = parseSubmission(form, kind);
      } catch (error) {
        return json((error as Error).message, 400);
      }
      const { practiceId, email, data } = fields;
      const token = form.get("cf-turnstile-response");
      if (typeof token !== "string" || !token)
        return json("Please complete verification.", 400);
      const result = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: readEnv("TURNSTILE_SECRET_KEY")!,
            response: token,
          }),
        },
      );
      const check = (await result.json()) as {
        success: boolean;
        action: string;
        hostname: string;
      };
      if (
        !check.success ||
        check.action !== "directory" ||
        check.hostname !== site.hostname
      )
        return json("Verification failed. Refresh and retry.", 403);
      const database = await db();
      if (
        !(await allowed(
          database,
          "ip:" + request.headers.get("CF-Connecting-IP"),
          30,
        )) ||
        !(await allowed(database, "mail:" + email, 6))
      )
        return json("Please try again in an hour.", 429);
      const record = await database
        .prepare(
          "SELECT record FROM directory_practices p JOIN directory_live l ON p.snapshot=l.snapshot WHERE p.id=?",
        )
        .bind(practiceId)
        .first<string>("record");
      const practice = record && JSON.parse(record);
      if (!practice) return json("Practice no longer available.", 404);
      const key = crypto.randomUUID() + crypto.randomUUID();
      const id = crypto.randomUUID();
      await database
        .prepare(
          `INSERT INTO directory_submissions(id,practiceId,email,kind,data,created,tokenHash)
        VALUES(?,?,?,?,?,?,?)`,
        )
        .bind(
          id,
          practiceId,
          email,
          kind,
          JSON.stringify(data),
          new Date().toISOString(),
          await hash(key),
        )
        .run();
      const link = new URL("/api/directory-confirm", site);
      link.hash = key;
      await send(
        email,
        "Confirm your directory request",
        contributions[kind] +
          " — " +
          practice.name +
          "\n\nConfirm within seven days at " +
          link.href +
          "\n\nIgnore this email if you did not request this.",
      );
      return json(
        "Check your email and confirm your request within seven days.",
        200,
      );
    } catch {
      return json(
        "Unable to process this request. Please try again later.",
        503,
      );
    }
  };
}

export const confirm: APIRoute = async ({ request, url, site }) => {
  if (
    !enabled() ||
    request.headers.get("origin") !== url.origin ||
    url.origin !== site?.origin
  )
    return json("Unavailable.", 403);
  if (Number(request.headers.get("content-length") ?? Infinity) > 256)
    return json("Invalid link.", 400);
  const key = await request.text();
  const database = await db();
  const row = await confirmSubmission(database, await hash(key));
  if (!row) return json("This link is invalid, expired or already used.", 400);
  if (row.kind === "remove") {
    await refreshDirectory();
    return json(
      "Any review linked to your email for this practice has been removed.",
      200,
    );
  }
  if (row.kind === "sponsor" || row.kind === "claim") {
    await send(
      ALERT_TO,
      "New directory enquiry",
      "A confirmed practice enquiry is awaiting review in the directory admin.",
    ).catch(() => console.warn("Directory enquiry alert failed"));
  }
  return json("Email confirmed. Your submission is awaiting moderation.", 200);
};

export const track: APIRoute = async ({ request, url, site }) => {
  const empty = () => new Response(null, { status: 204 });
  if (
    !enabled() ||
    request.headers.get("origin") !== url.origin ||
    url.origin !== site?.origin ||
    Number(request.headers.get("content-length") ?? Infinity) > 512
  )
    return empty();
  try {
    const { practiceId, event } = (await request.json()) as Record<
      string,
      string
    >;
    if (
      !["impression", "profile", "call", "directions", "booking"].includes(
        event,
      )
    )
      return empty();
    const database = await db();
    if (
      !(await allowed(
        database,
        "stats:" + request.headers.get("CF-Connecting-IP"),
        600,
      ))
    )
      return empty();
    if (typeof practiceId !== "string") return empty();
    await database
      .prepare(
        `INSERT INTO directory_events(practiceId,event,day,total) SELECT p.id,?,date('now'),1 FROM directory_practices p JOIN directory_live l ON p.snapshot=l.snapshot WHERE p.id=?
      ON CONFLICT(practiceId,event,day) DO UPDATE SET total=total+1`,
      )
      .bind(event, practiceId)
      .run();
  } catch {
    /* A tracking outage must not affect navigation. */
  }
  return empty();
};
