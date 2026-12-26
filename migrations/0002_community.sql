-- Private contact details and moderation state never enter the finder payload.
CREATE TABLE IF NOT EXISTS directory_submissions (
  id TEXT PRIMARY KEY,
  practiceId TEXT NOT NULL,
  email TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('review','price','sponsor','report','claim','remove')),
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK(status IN ('unconfirmed','pending','approved','rejected','removed')),
  created TEXT NOT NULL,
  tokenHash TEXT UNIQUE,
  starts TEXT,
  ends TEXT,
  invoice TEXT
);
CREATE INDEX IF NOT EXISTS directory_queue ON directory_submissions(status, practiceId, kind);
CREATE UNIQUE INDEX IF NOT EXISTS directory_review ON directory_submissions(practiceId,email)
  WHERE kind='review' AND status='approved';
CREATE TABLE IF NOT EXISTS directory_moderation (
  id INTEGER PRIMARY KEY,
  submission TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS directory_events (
  practiceId TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, total INTEGER NOT NULL,
  PRIMARY KEY(practiceId,event,day)
);
CREATE TABLE IF NOT EXISTS directory_limits (
  bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
);
