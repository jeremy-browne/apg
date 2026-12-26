import type { D1Database } from "@cloudflare/workers-types";
import { ALERT_TO } from "../health";
import { cleanup } from "./community";
import { publish, prune, readSnapshot } from "./storage";
import { fetchCasa, validateImport } from "./import";

export async function maintainDirectory(env: Record<string, unknown>, now: Date) {
  if (__DIRECTORY_PREVIEW__ || env.DIRECTORY_PUBLIC !== "1") return;
  const db = env.DB as D1Database;
  const digest = await cleanup(db);
  if (now.getUTCDay() !== 0) return;
  await prune(db);
  let message = "Manual updates only.";
  if (env.DIRECTORY_AUTO_IMPORT === "1") {
    try {
      const { practices } = await readSnapshot(db);
      const next = await fetchCasa(
        practices,
        typeof env.CASA_CSV_URL === "string" ? env.CASA_CSV_URL : undefined,
      );
      validateImport(next, practices);
      if (!practices.length || !next.some((p) => p.lat !== null && p.categories.includes("DAME"))) {
        throw Error("Review an initial geocoded snapshot first.");
      }
      await publish(db, next, "CASA", "scheduled");
      message = next.length + " listings imported.";
    } catch {
      message = "CASA refresh failed. Previous listings retained. Review sources and coverage.";
      await db
        .prepare("INSERT INTO directory_imports VALUES (?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), now.toISOString(), "CASA", "scheduled", "failed", 0, message)
        .run();
      console.error(message);
    }
  }
  if (typeof env.RESEND_API_KEY !== "string") throw Error("Missing notification credentials");
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.RESEND_API_KEY },
    body: JSON.stringify({
      from: "Aussie Pilot Guide <hello@aussiepilotguide.com>",
      to: [ALERT_TO],
      subject: "Aviation directory · " + message,
      text: message + "\n\n" + digest + "\nhttps://aussiepilotguide.com/directory-admin",
    }),
  });
  if (!result.ok) throw Error("Directory digest failed.");
}
