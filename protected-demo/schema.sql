CREATE TABLE IF NOT EXISTS story_versions (
  owner TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  fingerprint TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (owner, draft_id, revision)
);
