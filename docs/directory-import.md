# CASA directory imports

Start with the [current aviation medical contacts directory](https://www.casa.gov.au/search-centre/aviation-medical-contacts), not the retired ASP results service. CASA links credentialed optometrists separately via [its medical and eye examiner hub](https://www.casa.gov.au/licences-and-certificates/aviation-medicals/get-your-medical-certificate/medical-and-eye-examiners). Add those rows only with permission from that source.

## Before publication

- Confirm permitted reuse and collection for each source. Review [CASA copyright](https://www.casa.gov.au/about-us/about-website/copyright) for third-party exceptions and [the disclaimer](https://www.casa.gov.au/about-us/about-website/product-and-website-disclaimers). Credit CASA, link CC BY 4.0, describe changes and avoid endorsement. Verify contact accuracy and currency before publication. Importing information alone does not verify credentials or prices.
- Keep imports, saved pages, approved CSV snapshots and address databases outside the public site and repository. Do not publish raw data. Use a text editor or spreadsheet with formula interpretation disabled and import every field as text to preserve phone numbers and postcodes.
- The current public index is paginated. On 26 December 2026 it reported 906 results over 91 pages. That count includes shared practices and repeated locations. Plain HTTP clients may receive a challenge page. If access is unavailable or not permitted, obtain a reviewed CSV. Do not circumvent challenges.

## Create a candidate

Use Node 22.13+ and repository dependencies. For permitted collection, the optional Python helper needs Playwright and an installed Chrome browser. It uses ordinary browser navigation to read public cards in order, pauses between pages and stops on missing results. Select a fresh local destination for each run.

```powershell
python scripts/directory-collect.py "$env:TEMP/casa-pages"
node --experimental-strip-types scripts/directory.mjs pages "$env:TEMP/casa-pages" previous.csv > candidate.csv
```

Omit previous.csv on the first run. Use PowerShell 7.4+ or a shell with UTF-8 output. Keep input and output filenames distinct. Alternatively use `node --experimental-strip-types scripts/directory.mjs fetch previous.csv > candidate.csv` where direct access is available and authorised. For incomplete contacts, `node --experimental-strip-types scripts/directory.mjs audit folder > provisional.csv 2> rejected.log` checks pagination and totals while quarantining invalid rows. Pages in the report are numbered from zero like the saved filenames, rows from one. A practice with conflicting phones has its phone withheld during audit. Contacts with a locality but no street show 'Street address not listed' and must remain unpinned. Review rejected.log against the saved HTML, resolve exclusions and verify the candidate before use. Never publish the audit file automatically. The `page saved.html` subcommand converts only one page for QA and must never be used for publication.

Results are checked against the source's displayed ranges and totals. Repeated pages, missing pages, unrecognised service names and malformed records fail the run. Review the specific page and record, then correct the working copy only after verifying the source. An unchanged practice name and address retain the previous slug, coordinates and reviewed links. Manual CO records are carried forward. Review all site moves, renamed clinics, shared addresses and examiner lists. Keep the same ID when a practice changes details. Do not reassign old IDs. When CASA has no clinic name, the contact name is used.

## Reviewed CSV format

UTF-8, comma-separated with this exact header. Double-quote fields containing commas, double internal quotes and use a single line for each row.

```csv
id,name,address,city,state,country,postcode,lat,lng,phone,website,booking,examiner,categories,casaId,displayName
example-sydney,Example Practice,"Suite 1, 1 Example Street",Sydney,NSW,AU,2000,,,,,,Dr A Example,DAME|DAME2,N123,Dr Alex Example
```

The example is fictional. Supply lowercase hyphenated IDs, ISO 3166-1 alpha-2 countries and Australian state abbreviations. Supply both decimal latitude and longitude or leave both empty. Sites with no verified coordinates are list-only. Website and booking links must use HTTP(S). Phone, website, booking, postcode and overseas region may be blank. Duplicate an identical practice row for each additional examiner and change only examiner and categories. A testing facility can have no named examiner. Use pipe-separated codes from src/directory/types.ts. FOREIGN means approval for overseas licensing authorities and is independent of country.

Legacy CSVs ending in `categories` are still readable. Preserve the CASA name in `examiner` and the identifier from the result title in `casaId` when supplied. Only fill `displayName` after checking the full name with a source for that exact practice. Search accepts initials, reviewed names and identifiers. With only an initial and a matching surname, a full-name search can suggest a possible match. It never changes the name on the listing.

## Verify the candidate against the saved pages

```powershell
node --experimental-strip-types scripts/directory.mjs verify "$env:TEMP/casa-pages" candidate.csv 2> exceptions.log
```

This checks the source ranges and totals, then compares site IDs, names, addresses and examiner/service assignments in both directions. It prints pin counts and exits nonzero on rejected cards, conflicting phones or differences, including intentional manual additions. Check each exception against the original page. Review the previous snapshot with `check` as well. A missing examiner or service at an otherwise unchanged practice blocks automatic replacement.

Matching the source cannot establish that CASA details are current or that a pin is accurate. Keep a dated record of sources for reviewed names and map positions alongside the private CSV. Check the practice's own address, suite and map, and leave unresolved locations unpinned. On preview, test the identifier, initials, full name if known, suburb, map selection and radius. Do not publish until discrepancies are resolved.

## Geocoding and checks

```powershell
python scripts/directory-geocode.py candidate.csv /path/to/address_principals australia.csv
node --experimental-strip-types scripts/directory.mjs geocode australia.csv addresses.csv > reviewed.csv
node --experimental-strip-types scripts/directory.mjs check reviewed.csv previous.csv
```

The G-NAF script uses DuckDB and a local set of GeoParquet address_principals files. See scripts/directory-geocode.py for release, licence and download details. Inspect its .matches.csv audit before use. Use a current [G-NAF release](https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf) and satisfy its attribution and usage terms before publishing derived data. Avoid stale coordinates. The optional worldwide address lookup CSV uses `country,state,city,postcode,address,lat,lng` from a permitted source. Both tools fill missing coordinates only, matching exact normalised addresses and skipping conflicting matches. Inspect unresolved, ambiguous and international addresses manually. Never substitute a locality centre for a practice.

Upload the entire approved snapshot through /directory-admin. Check the preview and retain the previous approved file for rollback. Empty snapshots, duplicate IDs, dropped countries and losses above 10% of locations or any category are guarded. A manually reviewed exception requires explicit acknowledgement. Snapshot validation cannot verify the correctness of arbitrary manual edits.

## Scheduled updates

Use the default manual mode until a complete geocoded snapshot is approved. For weekly updates, set CASA_CSV_URL to a trusted operator-managed HTTPS endpoint serving the full reviewed snapshot and DIRECTORY_AUTO_IMPORT=1. Use a Worker secret for any private URL. Maintain a fresh file at this address, including all intended countries, sources, coordinates and manually curated fields. Never serve a partial export. Direct CASA refresh without a feed requires verified retrieval permissions, adequate Worker resources and uninterrupted access to all pages. A failed import retains the prior snapshot. Review the weekly digest and any changes in coverage. Roll back by uploading the previous approved snapshot.
