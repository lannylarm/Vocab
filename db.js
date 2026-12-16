import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Railway's internal URL (postgres.railway.internal) needs no SSL.
  // Set PGSSL=true only when connecting through the public proxy URL.
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
});

// Tables are prefixed with vocab_ so they can share a Postgres instance with other apps.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS vocab_profiles (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vocab_lookup_cache (
  query_key TEXT NOT NULL,
  source TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (query_key, source)
);

CREATE TABLE IF NOT EXISTS vocab_senses (
  id SERIAL PRIMARY KEY,
  profile_id INT NOT NULL REFERENCES vocab_profiles(id) ON DELETE CASCADE,
  headword TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  pos TEXT,
  definition TEXT NOT NULL,
  example TEXT,
  labels TEXT[] NOT NULL DEFAULT '{}',
  source TEXT NOT NULL,
  variants JSONB NOT NULL DEFAULT '[]',
  distractors JSONB NOT NULL DEFAULT '[]',
  next_variant INT NOT NULL DEFAULT 0,
  level INT NOT NULL DEFAULT 0,
  due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  correct_count INT NOT NULL DEFAULT 0,
  wrong_count INT NOT NULL DEFAULT 0,
  last_reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS ipa_uk TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS ipa_us TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS audio_uk TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS audio_us TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS ipa_uk_ai BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS ipa_us_ai BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS material_version INT NOT NULL DEFAULT 0;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS ipa_checked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS forms JSONB;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS forms_checked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS mastered_at TIMESTAMPTZ;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS mastered_by TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS image_key TEXT;
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS image_checked BOOLEAN NOT NULL DEFAULT false;
-- Photo rules version (1 = nouns only, 2 = nouns + action verbs); new rows start at the current one.
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS image_v INT NOT NULL DEFAULT 1;
ALTER TABLE vocab_senses ALTER COLUMN image_v SET DEFAULT 2;
-- Photo files this learner turned down with "Another photo" (Commons file names).
ALTER TABLE vocab_senses ADD COLUMN IF NOT EXISTS image_skip JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Photos for concrete nouns and action verbs, one per (word, meaning). status 'none' = looked for, nothing suitable.
CREATE TABLE IF NOT EXISTS vocab_images (
  key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  title TEXT,
  mime TEXT,
  data TEXT,
  width INT,
  height INT,
  credit JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vocab_tts (
  key TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS vocab_senses_uniq
  ON vocab_senses (profile_id, lower(headword), md5(definition));
CREATE INDEX IF NOT EXISTS vocab_senses_due
  ON vocab_senses (profile_id, due_at);
`;

export async function initDb() {
  await pool.query(SCHEMA);
}

const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;

/** Return cached data for (query, source) or compute, store and return it. */
export async function cached(source, query, compute) {
  const key = query.toLowerCase();
  const r = await pool.query(
    'SELECT data, created_at FROM vocab_lookup_cache WHERE query_key=$1 AND source=$2',
    [key, source]
  );
  if (r.rows[0] && Date.now() - new Date(r.rows[0].created_at).getTime() < CACHE_TTL_MS) {
    return r.rows[0].data;
  }
  const data = await compute();
  await pool.query(
    `INSERT INTO vocab_lookup_cache (query_key, source, data) VALUES ($1,$2,$3)
     ON CONFLICT (query_key, source) DO UPDATE SET data=EXCLUDED.data, created_at=now()`,
    [key, source, JSON.stringify(data)]
  );
  return data;
}
