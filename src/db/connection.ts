import { DatabaseSync } from 'node:sqlite';
import { getPaths, ensureDirs } from '../storage/paths.js';
import { matchesCountry } from '../market.js';

let _db: DatabaseSync | null = null;

/** Open (and lazily cache) the jobhopper SQLite database. */
export function getDb(): DatabaseSync {
  if (_db !== null) return _db;
  ensureDirs();
  const db = new DatabaseSync(getPaths().db);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(SCHEMA);
    // One country rule for the scan gate and SQL: "Milano" is Italy in both.
    // Without this, the country filter falls back to LIKE '%Italy%' and silently
    // drops every posting that names only a city.
    db.function('matches_country', { deterministic: true }, (location, country) => {
      const loc = typeof location === 'string' ? location : '';
      const ctry = typeof country === 'string' ? country : '';
      return matchesCountry(loc, ctry) ? 1 : 0;
    });
    for (const column of [
      'category TEXT',
      'normalized_locations TEXT',
      'extracted_workplace_type TEXT',
      'extraction_model TEXT',
      'applied_at TEXT',
      'last_seen TEXT',
      'skills TEXT',
      'experience_min_years INTEGER',
      'salary_min INTEGER',
      'salary_max INTEGER',
      'salary_currency TEXT',
      'salary_frequency TEXT',
      'language TEXT',
      'employer_type TEXT',
      'eligibility TEXT',
    ]) {
      try {
        db.exec(`ALTER TABLE jobs ADD COLUMN ${column}`);
      } catch (err) {
        if (!/duplicate column/i.test(String(err))) throw err;
      }
    }
    // Existing databases predate the 0-100 fit score.
    try {
      db.exec('ALTER TABLE judgments ADD COLUMN score INTEGER');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  } catch (err) {
    db.close();
    throw err;
  }
  // Cached only once fully migrated: a failed migration must not leave a half-open handle for the next call.
  _db = db;
  return _db;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT NOT NULL,
  source TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  workplace_type TEXT,
  employment_type TEXT,
  url TEXT,
  description TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  tags TEXT,
  category TEXT,
  normalized_locations TEXT,
  extracted_workplace_type TEXT,
  extraction_model TEXT,
  last_seen TEXT,
  skills TEXT,
  experience_min_years INTEGER,
  salary_min INTEGER,
  salary_max INTEGER,
  salary_currency TEXT,
  salary_frequency TEXT,
  language TEXT,
  employer_type TEXT,
  eligibility TEXT,
  UNIQUE(source, external_id)
);

-- Standalone FTS5 index (keeps its own content). Maintained from the
-- repository layer on every insert/update/delete.
CREATE VIRTUAL TABLE IF NOT EXISTS jobs_fts USING fts5(
  title, company, location, description,
  tokenize='porter'
);

CREATE TABLE IF NOT EXISTS judgments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL,
  reasoning TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  quick INTEGER NOT NULL DEFAULT 0,
  judged_at TEXT NOT NULL DEFAULT (datetime('now')),
  score INTEGER,
  UNIQUE(job_id)
);

CREATE TABLE IF NOT EXISTS board_state (
  company TEXT NOT NULL,
  source TEXT NOT NULL,
  capped_at TEXT NOT NULL,
  PRIMARY KEY (company, source)
);

CREATE TABLE IF NOT EXISTS tabs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tab_items (
  tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tab_id, job_id)
);
`;

/** Close the database connection (used in tests / process teardown). */
export function closeDb(): void {
  if (_db !== null) {
    _db.close();
    _db = null;
  }
}