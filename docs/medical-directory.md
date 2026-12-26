# Aviation medical directory runbook

## Preview and testing

For recurring updates, use the [weekly directory runbook](directory-weekly.md) to prepare the public subset, preserve location reviews and verify exclusions. The preview commands below assume an already reviewed file.

Run `npm ci`, `npm test`, `npx astro check`, `npm run build` and `npm run dev`. Open /find-a-dame. Development uses an ephemeral Miniflare D1 with both migrations and synthetic practices. Restarting resets local moderation data. To review a private CSV locally, set DIRECTORY_LOCAL_CSV to its absolute path before starting dev. Keep the file outside public and version control. Submissions, real emails and scheduled changes are disabled in dev. For a sample priced listing use /find-a-dame/practice/sample-melbourne with no CSV selected.

Cloudflare non-main builds must supply WORKERS_CI_BRANCH with the branch name at build time. They read a branch-specific directory snapshot from the preview R2 bucket, falling back to examples when no snapshot exists. They have no directory D1 access or new admin plugin registration. Confirm the preview footnote, noindex header, disabled submissions and absent /directory-admin access. Worker Previews share their own CMS D1, session KV and media bucket configured in the previews block. Preview D1 contains a snapshot of published articles. Public media links redirect to the main site.

Preview URLs are public. Keep raw imports, review notes, accounts, drafts and secrets out of previews. After checking the candidate against the source pages as described in [the import guide](directory-import.md), export only the finder records. From the repo in PowerShell 7.4+, set `$candidate` to the absolute path of the reviewed CSV and run the following for the aviation-medical-directory branch.

```powershell
$snapshot = Join-Path $env:TEMP "apg-directory-preview.json"
node --experimental-strip-types scripts/directory.mjs preview $candidate > $snapshot
if ($LASTEXITCODE) { throw "Preview validation failed" }
npx wrangler r2 object put apg-preview-media/directory-preview/aviation-medical-directory.json --remote --file $snapshot --content-type application/json
```

The object key uses the URL-encoded branch name. Replacing the object updates subsequent requests without a rebuild. Removing it restores examples. Compare /api/examiners with the exported file after uploading and check the finder, region pages and practice profiles. The production directory continues to use its own D1 publishing workflow.

To reproduce the preview upload, set WORKERS_CI_BRANCH to the feature branch, run `npm run build`, check the generated `dist/server/wrangler.json` previews block for the dedicated SESSION namespace ID, then run `npx wrangler preview`. Check /api/health for the read-only preview scope. Form handlers, newsletter secrets and the production sitemap are tested on production only.

## Production setup

The live configuration enables the finder and moderated contributions. Direct automatic import is disabled. Use the [weekly review process](directory-weekly.md) for future changes. The initial setup instructions below also apply to a new environment, where the directory flags should stay off until the database is ready.

1. Confirm the selected Cloudflare account and D1 database before applying the two additive SQL migrations. Back up the database first. Review migration status with `npx wrangler d1 migrations list DB --remote` and apply the pending directory migrations with `npx wrangler d1 migrations apply DB --remote`. Existing CMS tables are not changed. Keep the directory flags unset during initial deployment.
2. Sign in to EmDash as administrator and open /directory-admin. Follow [the import guide](directory-import.md). Confirm all reuse permissions and attribution, coverage and coordinates. Use Check file and retain an approved rollback copy before publishing the snapshot. Never publish fictional practices. Changes to IDs disconnect community records, so preserve IDs across imports. Check conflicts for merged sites.
3. Review healthcare advertising, privacy, public moderation and sponsorship terms before launch. Verify PUBLIC_TURNSTILE_SITE_KEY at build time and TURNSTILE_SECRET_KEY and RESEND_API_KEY at runtime. Verify the domain and sender. Use isolated staging with its own CMS, D1, KV, site origin and test email recipient to check actual confirmation/delivery, expired links, removal and sponsorship approval. Never send a real enquiry as a test.
4. Set DIRECTORY_PUBLIC and DIRECTORY_CONTRIBUTIONS to the string 1 in the production Worker environment after acceptance. Both default off. Check /api/examiners, map filters, a real profile, a regional page, sitemap, article links, the authenticated admin and Turnstile. Verify paid and organic separation and inspect counts. Setting DIRECTORY_CONTRIBUTIONS to 0 disables submissions and event collection. Setting DIRECTORY_PUBLIC to 0 also hides the finder, navigation links and sitemap entries. Set flags through Worker configuration or secrets so they survive redeployments.
5. The daily Worker trigger cleans expired records, with digest and optional refresh on Sundays UTC. Keep DIRECTORY_AUTO_IMPORT unset until a trusted, regularly reviewed CSV feed is available. The direct directory currently exceeds a 50-subrequest budget and some records require review. Use CASA_CSV_URL as detailed in the import guide. Check last imported date and moderation queue weekly. A weekly digest requires Resend. If a bad file passes validation, reimport the last approved CSV. Do not delete community records to roll back a snapshot.

## Operations

- Privately confirm practice authority via independently sourced contact details. Approve a claim for the exact practice and representative email before approving practice fees or sponsorships. Require a paid invoice reference and inclusive UTC dates for sponsor placement. Upload logo media in EmDash and enter its local media path. Renew via another enquiry. Disable placements by removing approval.
- Moderate reviews without regard to sponsorship or sentiment. Reject health details and clinical testimonials. Publish only accurate, non-identifying price inclusions. Remove disputed material while reviewing it. The admin shows 30-day aggregate engagement, not verified visits. Never expose submission exports publicly.
- Public directory pages are saved copies. Publishing a directory, a moderation decision or a confirmed review removal clears them, so the next visit shows the change. Check that /directory-admin reports "Changes saved." with no warning, then confirm the new count in /api/examiners. If it warns that pages could not be refreshed, publish the same directory again or redeploy, since each deploy starts with no saved pages. Otherwise old details can remain for a few hours. A sponsorship reaching its end date can take up to 6 hours, plus one visit, to disappear.
- Review rate limits and free-tier usage as traffic grows. The map uses OpenFreeMap (no API key, no uptime guarantee), MapLibre and OpenStreetMap. Regenerate the Australian suburb index with `python scripts/directory-localities.py` using GeoNames. The index estimates suburb centres for search only. Keep licence credits in the About page.
- Production visitor permissions are limited to same-origin geolocation on the finder. Exact location stays in browser memory. Public directory pages suppress the site's analytics scripts. Configure platform logging retention and avoid recording sensitive URLs or form bodies. External map providers receive tile requests. Do not treat location, email confirmation or ratings as proof of care.
