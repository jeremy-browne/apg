// Minimal types for the Workers runtime module.
// (Referencing @cloudflare/workers-types globally would replace the DOM lib
// types that client scripts such as src/scripts/search.ts rely on.)
declare module "cloudflare:workers" {
  export const env: Record<string, unknown>;
  export const cache: {
    purge(options: { tags: string[] }): Promise<{ success: boolean; errors: unknown[] }>;
  };
  export class WorkerEntrypoint {
    protected env: Record<string, unknown>;
    protected ctx: { waitUntil(promise: Promise<unknown>): void };
  }
}
