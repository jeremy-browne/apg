// Imported only in astro dev. Use a private local D1 with no production binding.
import type { D1Database } from "@cloudflare/workers-types";
import schema from "../../migrations/0001_directory.sql?raw";
import community from "../../migrations/0002_community.sql?raw";
import { publish } from "./storage";
import { samples } from "./sample";
let pending: Promise<D1Database> | undefined;
export function localDb() {
  return (pending ??= (async () => {
    const { Miniflare } = await import("apg-miniflare");
    const mf = new Miniflare({
      workers: [{ name: "dev", modules: true, script: "export default {}", d1Databases: ["LOCAL"] }],
    });
    const local = (await mf.getD1Database("LOCAL")) as unknown as D1Database;
    for (const statement of (schema + "\n" + community).replace(/^\s*--.*$/gm, "").split(";")) {
      if (statement.trim()) await local.prepare(statement).run();
    }
    // Optional local-only QA snapshot. The file stays outside the web root.
    const path = process.env.DIRECTORY_LOCAL_CSV;
    const rows = path
      ? (await import("./import")).parseCsv(
          await (await import("node:fs/promises")).readFile(path, "utf8"),
        )
      : samples;
    await publish(local, rows, "demo", "local");
    return local;
  })());
}
