-- Each snapshot contains practice aggregates (including practitioners and designations).
-- Only the live pointer is switched on publication. Community records use stable practice ids.
CREATE TABLE IF NOT EXISTS directory_imports (
  id TEXT PRIMARY KEY, checked_at TEXT NOT NULL, source TEXT NOT NULL, actor TEXT NOT NULL,
  status TEXT NOT NULL, count INTEGER NOT NULL, note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS directory_practices (
  snapshot TEXT NOT NULL REFERENCES directory_imports(id) ON DELETE CASCADE,
  id TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record)),
  PRIMARY KEY(snapshot,id)
);
CREATE TABLE IF NOT EXISTS directory_live (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), snapshot TEXT NOT NULL REFERENCES directory_imports(id)
);
