"""Regenerate the compact Australian place search index. See finder about page for credit."""
from urllib.request import urlopen
from zipfile import ZipFile
from io import BytesIO
import json
from pathlib import Path

with urlopen("https://download.geonames.org/export/zip/AU.zip",timeout=30) as response:
    lines = ZipFile(BytesIO(response.read())).read("AU.txt").decode().splitlines()
places = set()
for line in lines:
    fields = line.split("\t")
    _, postcode, city, _, state = fields[:5]
    lat, lng = map(float,fields[9:11])
    if -45 < lat < -9 and 95 < lng < 169:
        places.add((city,state,postcode,lat,lng))
assert len(places) > 10000
Path("public/locations.json").write_text(json.dumps(sorted(places),separators=(",",":")), encoding="utf8")
print(len(places), sorted(set(p[1] for p in places)))
