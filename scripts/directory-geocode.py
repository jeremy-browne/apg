"""Resolve Australian practice addresses offline against G-NAF principal addresses.

Install duckdb, then use a complete local copy of address_principals from
s3://minus34.com/opendata/geoscape-202611/geoparquet/ (34 parquet parts).
aws s3 cp s3://minus34.com/opendata/geoscape-202611/geoparquet/address_principals/ parquet_directory --recursive --exclude '*' --include 'part-*.parquet' --no-sign-request
See https://github.com/minus34/gnaf-loader#option-4---geoparquet-files-in-s3
Usage: python scripts/directory-geocode.py input.csv parquet_directory output.csv
Review the output and its .matches.csv audit before importing. Never use for mail.
Incorporates or developed using G-NAF © Geoscape Australia licensed by the
Commonwealth of Australia under the Open Geo-coded National Address File
(G-NAF) End User Licence Agreement.
https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf/resource/09f74802-08b1-4214-a6ea-3591b2753d30
"""
import argparse
import csv
from collections import defaultdict
from pathlib import Path
import re

import duckdb

STREETS = {
    "ST": "STREET", "RD": "ROAD", "AVE": "AVENUE", "CRES": "CRESCENT",
    "HWY": "HIGHWAY", "TCE": "TERRACE", "PDE": "PARADE", "BLVD": "BOULEVARD",
    "DR": "DRIVE", "PL": "PLACE", "CT": "COURT", "LN": "LANE", "CCT": "CIRCUIT",
    "ESP": "ESPLANADE", "GR": "GROVE", "SQ": "SQUARE",
}


def normal(text):
    return " ".join(text.upper().replace(".", "").split())


def key(row):
    if row["country"] != "AU" or row["lat"] or row["lng"]:
        return None
    # Compare the street address of the premises, never a suite centroid.
    chunks = [normal(c) for c in row["address"].split(",") if c.strip()]
    if not chunks:
        return None
    city = normal(row["city"])
    # CASA sometimes uses a metro area in city and an explicit suburb in
    # address. Accept that suburb only together with the exact state/postcode.
    if len(chunks) > 1 and re.fullmatch(r"[A-Z' -]+", chunks[-1]):
        city = chunks.pop()
    city = re.sub(r"^MT ", "MOUNT ", city)
    street = re.sub(r"^NO ", "", chunks[-1])
    street = re.sub(r"^(?:GROUND|[0-9]+(?:ST|ND|RD|TH)) FLOOR ", "", street)
    street = re.sub(r"^.+? SHOPPING CENTRE (?=[0-9])", "", street)
    street = re.sub(r"^(?:(?:SUITE|UNIT|SHOP|LEVEL|ROOM) [A-Z0-9-]+[ /]+)+", "", street)
    street = re.sub(r"^\d+[A-Z]?\s*/\s*", "", street)
    street = re.sub(r"\s*[-–]\s*", "-", street)
    match = re.fullmatch(r"(\d+[A-Z]?)(?:-(\d+[A-Z]?))? ([A-Z' -]+)", street)
    if not match:
        return None
    first, last, road = match.groups()
    parts = road.split()
    pos = -2 if len(parts) > 2 and parts[-1] in ("NORTH", "SOUTH", "EAST", "WEST") else -1
    parts[pos] = STREETS.get(parts[pos], parts[pos])
    return (normal(row["state"]), city, row["postcode"], first,
            last or "", " ".join(parts))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    parts = sorted(args.directory.glob("part-*.parquet"))
    if len(parts) != 34 or sum(p.stat().st_size for p in parts) != 1219020176 or any(not p.name.startswith(f"part-{i:05}-") for i,p in enumerate(parts)):
        parser.error("Use all 34 parts from the November 2026 address_principals release.")
    with args.input.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        rows = list(reader)
    wanted = {k for row in rows if (k := key(row))}
    matches = defaultdict(dict)
    with duckdb.connect(config={"threads": 4}) as db:
        db.execute("CREATE TABLE wanted (region VARCHAR, city VARCHAR, postal VARCHAR, house VARCHAR)")
        if wanted:
            db.executemany("INSERT INTO wanted VALUES (?,?,?,?)", list({k[:4] for k in wanted}))
        records = db.execute("""
          SELECT region, city, postal, house, coalesce(number_last,''), street_name,
                 street_type, street_suffix, latitude, longitude, gnaf_pid, geocode_type
          FROM read_parquet(?) JOIN wanted
            ON state=region AND locality_name=city AND postcode=postal AND number_first=house
          WHERE reliability IN (1,2) AND confidence >= 0
            AND latitude BETWEEN -45 AND -9 AND longitude BETWEEN 95 AND 168
        """, [[str(p) for p in parts]]).fetchall()
    for *prefix, name, kind, suffix, lat, lng, pid, accuracy in records:
        road = normal(" ".join(s for s in (name, kind, suffix) if s))
        address = (*prefix, road)
        if address in wanted:
            matches[address][lat,lng] = (pid,accuracy)
    matched = set()
    with args.output.with_suffix(".matches.csv").open("x",encoding="utf8",newline="") as f:
        audit = csv.writer(f)
        audit.writerow(["practiceId","gnaf_pid","geocode_type","normalised_address","release"])
        for row in rows:
            address = key(row)
            candidates = matches.get(address,{})
            if len(candidates)==1 and row["id"] not in matched:
                matched.add(row["id"])
                audit.writerow([row["id"],*next(iter(candidates.values())),str(address),"202611"])
            if len(candidates)==1:
                row["lat"],row["lng"]=next(iter(candidates))
    with args.output.open("x",encoding="utf8",newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(matched)} newly located practices, {sum(len(c)>1 for c in matches.values())} ambiguous addresses skipped.")

if __name__ == "__main__":
    main()
