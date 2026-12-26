import { definePlugin } from "emdash";
export default definePlugin({
  id: "apg-medical-directory",
  version: "1.0.0",
  capabilities: [],
  routes: {
    admin: {
      handler: async () => ({
        blocks: [
          {
            type: "section",
            text: "[Manage practices, imports, reviews and sponsorships](/directory-admin) · Administrator access required.",
          },
        ],
      }),
    },
  },
});
