# Weekly aviation medical directory review

Copy the [weekly bot prompt](directory-bot-prompt.md) into the scheduled job. Give the bot a private writable working directory, read access to the approved baseline and no production credentials. The operator reviews proposals and controls publication.

Use this process for the public finder. Schedule collection and preparation once a week. Keep publication separate so a newly listed staff clinic cannot appear automatically. The public [CASA search](https://www.casa.gov.au/search-centre/aviation-medical-contacts) is the source for services. The [import guide](directory-import.md) covers reuse, CSV fields and geocoding.

## Set up the runner

Use the repository with Node 22.13 or newer, `npm ci`, Python with Playwright and installed Chrome. The examples use PowerShell 7.4 or newer. Run from the repo root. Set `APG_DIRECTORY_HOME` to a private, backed-up folder. Copy the complete last approved run into it, including `approved.csv`, `source.json`, `decisions.json`, `changes.json` and `preview.json`. Put its **folder name** in a one-line file called `current.txt` in the home folder. This is the rollback baseline. A copy of the CSV alone cannot carry exclusions.

Keep the data outside the repository, build output and public storage. Only the public preview JSON goes to the branch-specific preview object. The collection runner needs no Cloudflare credentials. Use a single run at a time.

## 1. Collect and prepare

Confirm the current [CASA reuse terms](https://www.casa.gov.au/about-us/about-website/copyright) and collection access. Use the approved export route if required. Do not bypass challenges or use the Optometry Australia directory.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$homeDir = $env:APG_DIRECTORY_HOME
if (!$homeDir) { throw "Set APG_DIRECTORY_HOME" }
$previous = Join-Path $homeDir (Get-Content -Raw "$homeDir/current.txt").Trim()
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
$pages = Join-Path $homeDir "pages-$stamp"
$run = Join-Path $homeDir "approved-$stamp"
python scripts/directory-collect.py $pages
node --experimental-strip-types scripts/directory-weekly.mjs prepare $pages $run $previous
Get-Content "$run/changes.json"
```

Save these paths with the job output. Report failures and pending or removed IDs privately to the reviewer. Leave the live snapshot alone on collection errors, incomplete ranges, pagination changes or review failures. For a failed collection use a new timestamp on retry. If only a permitted export is available, review it against the last approved file using the [manual import procedure](directory-import.md), reconcile the exclusions and maintain the existing baseline until a complete page-based run can be verified.

## 2. Review the changes

Open `changes.json`, `source.json` and `decisions.json` in the new run. The page and row numbers in `source.json` point to the saved HTML, starting at page 000 and row 1. The tool checks the prior CSV against the prior decisions. It carries forward decisions only for identical cards and parsed sites. A changed phone, employer restriction, assignment or other source change triggers review. A moved clinic may appear as a removal and an addition.

For every pending ID, edit its entry in `decisions.json`. Keep its key and fingerprint. Use the previous decision as a reference. Supply a short `reason` and a dated `evidence` URL or public service contact reference. Check that every service at a shared practice is available. If access is unclear, exclude it pending clarification.

| Action | When to use it |
| --- | --- |
| `map` | A public booking or enquiry route exists for the service and the premises are verified. Set numeric `lat`, `lng` and `positionSource` with dataset, version and record ID. |
| `list` | Public enquiries are possible, including phone, visiting, mobile, appointment-only or telehealth services. The location is unavailable, withheld or uncertain. Both coordinates are cleared. |
| `exclude` | Restricted access without confirmed external bookings, no usable public service contact, closed or conflicting venue, duplicate service or unresolved category. Record why and what could change the decision. |

- Treat CASA’s published service phone or a relevant practice booking page as an enquiry route. A corporate switchboard, airline headquarters, staff clinic, military base or hospital address alone is insufficient. Confirm independent applicants can enquire before including restricted sites. Check dubious contacts against practice pages. An enquiry route does not guarantee availability.
- Match practice, phone or clinician, street, locality and building. Use the finest supported point from an approved source. Reject street-only, interpolated and locality-centre coordinates. A registered hospital, terminal or mall point is suitable when the specific public service is confirmed there. Record uncertainty about suites. Check the source and licence notices in `src/pages/find-a-dame/about.astro` before using any new data. The baseline used G-NAF, LINZ, Hong Kong CSDI and selected CC0 or CDLA-Permissive-2.0 Overture Places records. No paid geocoder is needed.
- Preserve reviewed `displayNames` keyed by CASA ID or examiner name, `website`, `booking` and any evidenced `location` corrections. Where a source ID changes, use `retainId` only for verified continuity with an existing public practice. Never repurpose an old ID. Keep separate designations at shared premises. Compare duplicate names, services, contacts and suites before hiding a duplicate.
- To remove a dead website, set `"website": null` in the decision. Leaving the field out, or setting it to an empty string, keeps CASA's link. The listing still needs a phone or booking link. The cleared value carries forward until the CASA card changes, which triggers a fresh review.
- To correct a wrong phone, set `"phone": "02 5550 1234"` in the decision and cite dated evidence for the new number. Leaving the field out keeps CASA's number, and a blank value is rejected.
- Check all `issue` fields. Conflicting phones are withheld, so confirm another usable route. A malformed source card can be excluded or recovered after independent verification. For recovery, add `recovered` with the full public practice fields from [the practice type](../src/directory/types.ts), including the examiner, service codes and stable ID. Follow an existing recovered example. Never infer a credential or publish a private address. Reconcile recovered entries if CASA later fixes the card.
- Recheck complaints, closures, moves and previously uncertain sites even if CASA has not changed a card. To revisit a decision, edit the new copy only. For removals, document the reason in `changes.json` under `removalReview`. The checker reports exact lost examiner/service assignments. After verifying each one, record only those strings in a sorted `approvedWithdrawals` array. Explain any intentionally lost pin in `pinReview`. Large losses and missing countries still block the file. Investigate them separately.

## 3. Check and export

```powershell
node --experimental-strip-types scripts/directory-weekly.mjs check $pages $run $previous
node --experimental-strip-types scripts/directory.mjs preview "$run/approved.csv" > "$run/preview.json"
npm test
```

The checker refuses an incomplete review, missing contact, changed source or invalid point. It writes a new file only. If a completed run needs revision, start a fresh run from the last approved baseline. Check mapped, list-only and excluded counts, new countries, unusually large changes and direct contacts. The older `directory.mjs verify` command compares against the unfiltered index. It intentionally reports curated omissions and recoveries. Use the weekly checker to reconcile the public subset.

## 4. Preview, verify and retain

Run this step from a signed-in workstation with the project’s pinned Wrangler. Confirm the jbdev account, Worker `aussie-pilot-guide`, branch `aviation-medical-directory` and dedicated preview bucket. Preview URLs are public. Keep `DIRECTORY_AUTO_IMPORT` disabled. Never point a scheduled publish job at a raw export.

```powershell
$preview = 'https://aviation-medical-directory-aussie-pilot-guide.jbapp.workers.dev'
$key = 'apg-preview-media/directory-preview/aviation-medical-directory.json'
npx wrangler whoami
if ((Invoke-RestMethod "$preview/api/health").scope -ne 'read-only preview') { throw "Wrong target" }
npx wrangler r2 object get $key --remote --file "$run/before.json"
if ((Get-FileHash "$run/before.json").Hash -ne (Get-FileHash "$previous/preview.json").Hash) {
  throw "Another update has landed. Reconcile it before uploading."
}
npx wrangler r2 object put $key --remote --file "$run/preview.json" --content-type application/json
curl.exe -fsS "$preview/api/examiners?review=$stamp" -o "$run/response.json"
if ((Get-FileHash "$run/response.json").Hash -ne (Get-FileHash "$run/preview.json").Hash) {
  throw "Verify remote object and cache before accepting the update"
}
if (!(Invoke-RestMethod "$preview/api/health").ok) { throw "Check preview health" }
```

On desktop and mobile, test the all-types list, a newly mapped practice, an international pin, a shared pin, a mobile contact, Kevin Ng in Chadstone and a restricted direct link. Excluded listings must be absent from the API and search and return 404. Compare count changes before and after. Allow for the two-minute API cache. Save the reviewed sources, decisions, previous snapshot, test results and review date. Only after acceptance advance the baseline.

```powershell
Set-Content "$homeDir/current.txt" (Split-Path $run -Leaf) -Encoding utf8
```

For a failed preview update, confirm no intervening upload, restore the saved object and recheck API equality, health and search. Keep the prior baseline selected. If the old file contains a newly identified restricted clinic, correct that issue before restoring it.

```powershell
npx wrangler r2 object put $key --remote --file "$run/before.json" --content-type application/json
```

Production is a separate operation. Follow [the directory release procedure](medical-directory.md) for admin validation and import of the reviewed CSV. Keep the prior production CSV for rollback. No scheduled task, production feed or automatic publication is enabled by this workflow.
