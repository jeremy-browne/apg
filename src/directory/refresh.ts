import * as workers from "cloudflare:workers";

// Drops every saved directory page, so the next visit to each shows the current data.
// Runs after the change is committed, so a failure is reported and never undoes it.
export async function refreshDirectory(): Promise<boolean> {
  if (import.meta.env.DEV) return true;
  try {
    const result = await workers.cache.purge({ tags: ["directory"] });
    if (!result.success) console.error("[directory] page refresh failed", JSON.stringify(result.errors));
    return result.success;
  } catch (error) {
    console.error("[directory] page refresh failed", error);
    return false;
  }
}
