// @ts-check
import { fileURLToPath } from "node:url";
import { defineConfig, fontProviders, sessionDrivers } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import { d1, r2 } from "@emdash-cms/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import icon from "astro-icon";
import expressiveCode from "astro-expressive-code";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import react from "@astrojs/react";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";

const isDev = process.argv.some((arg) => arg === "dev");

// Canonical public origin. Drives Astro's `site` and emdash's `siteUrl`,
// which in turn defines the WebAuthn rpId for admin passkeys. Override at
// build time for non-production origins (e.g. a *.workers.dev preview) so
// passkeys work there — the rpId must match the origin the browser is on:
//   EMDASH_SITE_URL=https://<preview-host> npm run build
const siteUrl = process.env.EMDASH_SITE_URL ?? "https://aussiepilotguide.com";

// emdash compiles each plugin descriptor's `entrypoint` verbatim into a generated
// virtual module, so a relative path there would resolve against the virtual
// module rather than this file. Alias a bare specifier to the real file instead —
// Vite resolves it, so the absolute path never has to survive string escaping.
const resendPluginEntrypoint = "#emdash-plugins/resend";
const resendPluginPath = fileURLToPath(new URL("./src/plugins/resend-email.ts", import.meta.url));
const costCalculatorEntrypoint = "#emdash-plugins/cost-calculator";
const costCalculatorPath = fileURLToPath(new URL("./src/plugins/cost-calculator.ts", import.meta.url));

// Branch previews share an isolated preview D1. Omit editor-only plugins so
// one branch can't change the editor setup used by another.
const isBranchPreview = !["main", undefined].includes(process.env.WORKERS_CI_BRANCH);

/** @type {import("emdash").PluginDescriptor} */
const costCalculatorPlugin = {
  id: "apg-cost-calculator",
  displayName: "Training cost calculator",
  version: "1.0.0",
  format: "standard",
  entrypoint: costCalculatorEntrypoint,
  portableTextBlocks: [
    {
      type: "costCalculator",
      label: "Training cost calculator",
      description: "RPC and RPL costs side by side, with the reader's own prices",
      category: "Sections",
      icon: "form",
      // Starting values come from the RPL vs RPC article. Fields without an
      // initial_value have no figure there, so readers see them empty.
      fields: [
        { type: "text_input", action_id: "heading", label: "Heading", initial_value: "Compare your training costs" },
        { type: "number_input", action_id: "rpcDualHours", label: "RPC dual hours (blank if the article gives none)", min: 0, max: 1000000 },
        { type: "number_input", action_id: "rpcSoloHours", label: "RPC solo hours (blank if the article gives none)", min: 0, max: 1000000 },
        { type: "number_input", action_id: "raausMembership", label: "RAAus membership, $ per year", initial_value: 335, min: 0, max: 1000000 },
        { type: "number_input", action_id: "rplDualHours", label: "RPL dual hours", initial_value: 20, min: 0, max: 1000000 },
        { type: "number_input", action_id: "rplSoloHours", label: "RPL solo hours", initial_value: 5, min: 0, max: 1000000 },
        { type: "number_input", action_id: "rplExamFee", label: "RPL exam fee, $", initial_value: 190, min: 0, max: 1000000 },
      ],
    },
  ],
};

// https://astro.build/config
export default defineConfig({
    output: "server",
    // Cloudflare adapter is only needed for production builds.
    // In dev, using it triggers @cloudflare/vite-plugin's Workers SSR environment,
    // which breaks virtual modules (e.g. virtual:astro-icon) via fetchModule.
    ...(isDev ? { session: { driver: sessionDrivers.fs({base:".astro/dev-sessions"}) } } : {}),
    adapter: isDev ? undefined : cloudflare(),
    site: siteUrl,
    // Only pages listed in src/utils/pageCache.ts are kept. Everything else is sent as no-store.
    cache: { provider: cacheCloudflare() },

    fonts: [
      {
        provider: fontProviders.local(),
        name: "Inter",
        cssVariable: "--font-inter",
        options: {
          variants: [
            {
              src: ["./src/assets/fonts/Inter.woff2"],
              weight: "normal",
              style: "normal",
              display: "swap",
            },
          ],
        },
      },
      {
        provider: fontProviders.local(),
        name: "JetBrainsMono",
        cssVariable: "--font-jet-brains-mono",
        options: {
          variants: [
            {
              src: ["./src/assets/fonts/JetBrainsMono.woff2"],
              weight: "normal",
              style: "normal",
              display: "swap",
            },
          ],
        },
      },
    ],

    integrations: [
      react(),
      emdash({
        siteUrl,
        database: isDev
          ? sqlite({ url: "file:./emdash.db" })
          : d1({ binding: "DB" }),
        storage: isDev
          ? local({ directory: "./uploads", baseUrl: "/_emdash/api/media/file" })
          : r2({ binding: "MEDIA" }),
        plugins: [
          {
            id: "emdash-resend-email",
            version: "1.0.0",
            format: "standard",
            entrypoint: resendPluginEntrypoint,
            // hooks.email-transport:register is mandatory — without it emdash
            // silently skips the plugin's email:deliver hook. network:request
            // (+ allowedHosts) is what populates ctx.http.
            capabilities: ["hooks.email-transport:register", "network:request"],
            allowedHosts: ["api.resend.com"],
            adminPages: [{ path: "/settings", label: "Resend", icon: "email" }],
          },
          ...(isBranchPreview ? [] : [costCalculatorPlugin, {
            id:"apg-medical-directory",displayName:"Aviation medical directory",version:"1.0.0",
            format: /** @type {const} */ ("standard"),entrypoint:"#emdash-plugins/medical-directory",
            adminPages:[{path:"/directory",label:"Directory",icon:"map"}]
          }]),
        ],
      }),
      icon(),
      expressiveCode({
        plugins: [pluginLineNumbers()],
        themes: ["aurora-x"],
      }),
    ],

    markdown: {
      rehypePlugins: [
        rehypeSlug,
        [
          rehypeAutolinkHeadings,
          {
            behavior: "wrap",
            properties: { className: ["anchor"] },
          },
        ],
      ],
    },

    vite: {
      define: {
        __DIRECTORY_PREVIEW__: JSON.stringify(isBranchPreview),
        __DIRECTORY_PREVIEW_KEY__: JSON.stringify(isBranchPreview
          ? "directory-preview/" + encodeURIComponent(process.env.WORKERS_CI_BRANCH ?? "") + ".json"
          : ""),
      },
      plugins: [tailwindcss()],
      resolve: {
        alias: {
          ...(isDev ? { "cloudflare:workers": fileURLToPath(new URL("./src/directory/dev-env.ts", import.meta.url)) } : {}),
          [resendPluginEntrypoint]: resendPluginPath,
          [costCalculatorEntrypoint]: costCalculatorPath,
          "#emdash-plugins/medical-directory": fileURLToPath(new URL("./src/plugins/medical-directory.ts",import.meta.url)),
        },
        // Declaring `resolve` here overrides emdash's own `resolve` block rather
        // than merging with it, so its dedupe list has to be repeated. Without it
        // the admin loads a second copy of React and every island fails to
        // hydrate ("react/index.js does not provide an export named createElement").
        dedupe: ["@emdash-cms/admin", "react", "react-dom"],
      },
      ssr: {
        // @astrojs/react's server entry statically imports the virtual module
        // `astro:react:opts`. In dev we run without the Cloudflare adapter, and
        // emdash's integration narrows ssr.noExternal, which leaves the React
        // renderer externalized — so Node's ESM loader (not Vite) loads it and
        // dies on the `astro:` scheme. Bundling it through Vite resolves the
        // virtual module. Harmless in production.
        noExternal: ["@astrojs/react"],
      },
    },
});
