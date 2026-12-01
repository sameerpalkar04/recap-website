import { randomUUID } from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;
let pool;
let ready = false;

let retryTimer = null;

export async function initializeDatabase() {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL is not configured; account history endpoints are unavailable.');
    return false;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DATABASE_POOL_SIZE) || 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30_000,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
    });
    pool.on('error', (error) => console.error('PostgreSQL pool error:', error.message));
  }
  try {
    await migrate();
    return true;
  } catch (error) {
    // Keep serving catalogue and guest recaps; retry the database in the background.
    console.error(`PostgreSQL unavailable (${error.code || error.message}); retrying in 5s`);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { void initializeDatabase(); }, 5000);
    retryTimer.unref();
    return false;
  }
}

async function migrate() {
  const client = await pool.connect();
  try {
    // Serialize schema creation so scaled API replicas can start together safely.
    await client.query('SELECT pg_advisory_lock(72198431)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        picture TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS saved_recaps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        show_name VARCHAR(120) NOT NULL,
        show_key VARCHAR(120) NOT NULL,
        season_no INTEGER NOT NULL CHECK (season_no > 0),
        episode_no INTEGER NOT NULL CHECK (episode_no > 0),
        summary TEXT NOT NULL,
        generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, show_key, season_no, episode_no)
      );
      CREATE INDEX IF NOT EXISTS saved_recaps_user_date_idx ON saved_recaps (user_id, generated_at DESC);

      -- v2: catch-up ranges, recap length, sharing, and exact show ids.
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS tmdb_id INTEGER;
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS from_season INTEGER;
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS from_episode INTEGER;
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS recap_length VARCHAR(16) NOT NULL DEFAULT 'standard';
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS variant VARCHAR(64) NOT NULL DEFAULT '';
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS shared BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE saved_recaps ADD COLUMN IF NOT EXISTS story JSONB;
      ALTER TABLE saved_recaps DROP CONSTRAINT IF EXISTS saved_recaps_user_id_show_key_season_no_episode_no_key;
      CREATE UNIQUE INDEX IF NOT EXISTS saved_recaps_variant_key
        ON saved_recaps (user_id, show_key, season_no, episode_no, variant);

      -- v3: email and password accounts alongside Google sign-in.
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS password_hash TEXT;
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS google_sub TEXT;
      ALTER TABLE app_users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;
      UPDATE app_users SET google_sub = id WHERE google_sub IS NULL AND password_hash IS NULL AND id NOT LIKE 'u_%';
      CREATE UNIQUE INDEX IF NOT EXISTS app_users_google_sub_key ON app_users (google_sub) WHERE google_sub IS NOT NULL;
      DO $$
      BEGIN
        -- One account per email. Skipped (not failed) if old data has duplicates.
        IF NOT EXISTS (SELECT 1 FROM app_users GROUP BY lower(email) HAVING count(*) > 1) THEN
          CREATE UNIQUE INDEX IF NOT EXISTS app_users_email_key ON app_users (lower(email));
        END IF;
      END $$;

      -- v4: the last episode each user has watched, per show.
      CREATE TABLE IF NOT EXISTS watch_progress (
        user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        tmdb_id INTEGER NOT NULL,
        show_name VARCHAR(120) NOT NULL DEFAULT '',
        season_no INTEGER NOT NULL CHECK (season_no > 0),
        episode_no INTEGER NOT NULL CHECK (episode_no > 0),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, tmdb_id)
      );
      CREATE INDEX IF NOT EXISTS watch_progress_user_idx ON watch_progress (user_id, updated_at DESC);
    `);
    ready = true;
  } finally {
    await client.query('SELECT pg_advisory_unlock(72198431)').catch(() => undefined);
    client.release();
  }
  console.info('PostgreSQL account and recap storage is ready');
  return true;
}

function getPool() {
  if (!ready || !pool) {
    const error = new Error('Account storage is unavailable. Configure and start PostgreSQL.');
    error.status = 503;
    throw error;
  }
  return pool;
}

export function isDatabaseReady() {
  return ready;
}

const USER_COLUMNS = 'id, email, name, picture, password_hash, google_sub, session_version';

function publicUser(row) {
  return { id: row.id, email: row.email, name: row.name, picture: row.picture || '', sessionVersion: row.session_version ?? 1 };
}

/**
 * Signs in a Google account. A matching Google id wins; otherwise an
 * existing account with the same (Google-verified) email is linked.
 */
export async function upsertGoogleUser(profile) {
  const db = getPool();
  const name = profile.name || profile.email;
  const bySub = await db.query(`
    UPDATE app_users SET email = $2, name = $3, picture = $4, updated_at = NOW()
    WHERE google_sub = $1 RETURNING ${USER_COLUMNS}
  `, [profile.sub, profile.email, name, profile.picture || '']);
  if (bySub.rows[0]) return publicUser(bySub.rows[0]);

  const byEmail = await db.query(`
    -- Nobody proved they owned this email when the password was set, so linking
    -- clears that password and signs out its sessions (prevents pre-hijacking).
    UPDATE app_users SET google_sub = $1, picture = COALESCE(NULLIF(picture, ''), $3),
      password_hash = NULL, session_version = session_version + 1, updated_at = NOW()
    WHERE lower(email) = lower($2) AND google_sub IS NULL RETURNING ${USER_COLUMNS}
  `, [profile.sub, profile.email, profile.picture || '']);
  if (byEmail.rows[0]) return publicUser(byEmail.rows[0]);

  const created = await db.query(`
    INSERT INTO app_users (id, email, name, picture, google_sub)
    VALUES ($1, $2, $3, $4, $1)
    RETURNING ${USER_COLUMNS}
  `, [profile.sub, profile.email, name, profile.picture || '']);
  return publicUser(created.rows[0]);
}

export async function findUserByEmail(email) {
  const result = await getPool().query(`SELECT ${USER_COLUMNS} FROM app_users WHERE lower(email) = lower($1) LIMIT 1`, [email]);
  return result.rows[0] ?? null;
}

export async function findUserById(id) {
  const result = await getPool().query(`SELECT ${USER_COLUMNS} FROM app_users WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

/** Creates an email/password account; returns null if the email is taken. */
export async function createPasswordUser({ name, email, passwordHash }) {
  try {
    const result = await getPool().query(`
      INSERT INTO app_users (id, email, name, password_hash)
      VALUES ($1, $2, $3, $4)
      RETURNING ${USER_COLUMNS}
    `, [`u_${randomUUID()}`, email, name, passwordHash]);
    return publicUser(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') return null; // unique email
    throw error;
  }
}

/** Sets a new password and signs out every other session; returns the new session version. */
export async function setUserPassword(id, passwordHash) {
  const result = await getPool().query(`
    UPDATE app_users SET password_hash = $2, session_version = session_version + 1, updated_at = NOW()
    WHERE id = $1 RETURNING session_version
  `, [id, passwordHash]);
  return result.rows[0]?.session_version ?? null;
}

export async function getSessionVersion(id) {
  const result = await getPool().query('SELECT session_version FROM app_users WHERE id = $1', [id]);
  return result.rows[0] ? result.rows[0].session_version : 0;
}

export { publicUser };

const RECAP_COLUMNS = 'id, show_name, tmdb_id, season_no, episode_no, from_season, from_episode, recap_length, summary, story, shared, generated_at';

function recapRow(row) {
  return {
    id: row.id,
    show: row.show_name,
    tmdbId: row.tmdb_id,
    seasonNo: row.season_no,
    episodeNo: row.episode_no,
    fromSeason: row.from_season,
    fromEpisode: row.from_episode,
    length: row.recap_length,
    summary: row.summary,
    story: row.story ?? null,
    shared: row.shared,
    generatedAt: new Date(row.generated_at).toISOString(),
  };
}

function variantOf(recap) {
  const range = recap.fromSeason ? `from:${recap.fromSeason}.${recap.fromEpisode}` : 'start';
  return `${range}|${recap.length || 'standard'}`;
}

export async function saveUserRecap(userId, recap) {
  const showKey = recap.tmdbId ? `tmdb:${recap.tmdbId}` : recap.show.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  const result = await getPool().query(`
    INSERT INTO saved_recaps (user_id, show_name, show_key, tmdb_id, season_no, episode_no, from_season, from_episode, recap_length, variant, summary, story)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    ON CONFLICT (user_id, show_key, season_no, episode_no, variant) DO UPDATE SET
      show_name = EXCLUDED.show_name, summary = EXCLUDED.summary, story = EXCLUDED.story, generated_at = NOW()
    RETURNING ${RECAP_COLUMNS}
  `, [userId, recap.show.slice(0, 120), showKey.slice(0, 120), recap.tmdbId ?? null, recap.seasonNo, recap.episodeNo,
    recap.fromSeason ?? null, recap.fromEpisode ?? null, recap.length || 'standard', variantOf(recap), recap.summary, recap.story ? JSON.stringify(recap.story) : null]);
  return recapRow(result.rows[0]);
}

export async function listUserRecaps(userId, limit = 100) {
  const result = await getPool().query(`
    SELECT ${RECAP_COLUMNS}
    FROM saved_recaps WHERE user_id = $1 ORDER BY generated_at DESC LIMIT $2
  `, [userId, Math.min(100, Math.max(1, Number(limit) || 100))]);
  return result.rows.map(recapRow);
}

export async function getUserRecap(userId, recapId) {
  const result = await getPool().query(`
    SELECT ${RECAP_COLUMNS} FROM saved_recaps WHERE user_id = $1 AND id::text = $2
  `, [userId, recapId]);
  return result.rows[0] ? recapRow(result.rows[0]) : null;
}

export async function deleteUserRecap(userId, recapId) {
  const result = await getPool().query('DELETE FROM saved_recaps WHERE user_id = $1 AND id::text = $2', [userId, recapId]);
  return result.rowCount > 0;
}

export async function setRecapShared(userId, recapId, shared) {
  const result = await getPool().query(`
    UPDATE saved_recaps SET shared = $3 WHERE user_id = $1 AND id::text = $2
    RETURNING ${RECAP_COLUMNS}
  `, [userId, recapId, Boolean(shared)]);
  return result.rows[0] ? recapRow(result.rows[0]) : null;
}

export async function getSharedRecap(recapId) {
  const result = await getPool().query(`
    SELECT ${RECAP_COLUMNS}, u.name AS owner_name
    FROM saved_recaps r JOIN app_users u ON u.id = r.user_id
    WHERE r.id::text = $1 AND r.shared = TRUE
  `.replace(RECAP_COLUMNS, RECAP_COLUMNS.split(', ').map((c) => `r.${c}`).join(', ')), [recapId]);
  if (!result.rows[0]) return null;
  const firstName = String(result.rows[0].owner_name || '').trim().split(/\s+/)[0];
  return { ...recapRow(result.rows[0]), sharedBy: firstName || null };
}

function progressRow(row) {
  return { tmdbId: row.tmdb_id, show: row.show_name, season: row.season_no, episode: row.episode_no, updatedAt: new Date(row.updated_at).toISOString() };
}

const PROGRESS_COLUMNS = 'tmdb_id, show_name, season_no, episode_no, updated_at';

export async function listWatchProgress(userId, limit = 50) {
  const result = await getPool().query(`
    SELECT ${PROGRESS_COLUMNS} FROM watch_progress WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2
  `, [userId, Math.min(100, Math.max(1, Number(limit) || 50))]);
  return result.rows.map(progressRow);
}

export async function getWatchProgress(userId, tmdbId) {
  const result = await getPool().query(`SELECT ${PROGRESS_COLUMNS} FROM watch_progress WHERE user_id = $1 AND tmdb_id = $2`, [userId, tmdbId]);
  return result.rows[0] ? progressRow(result.rows[0]) : null;
}

/**
 * Records the last episode a user watched. With advanceOnly (used after a recap), an earlier
 * episode never replaces a later one, so recapping an old stretch doesn't move you backwards.
 */
export async function setWatchProgress(userId, { tmdbId, show, season, episode }, { advanceOnly = false } = {}) {
  const result = await getPool().query(`
    INSERT INTO watch_progress (user_id, tmdb_id, show_name, season_no, episode_no)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (user_id, tmdb_id) DO UPDATE SET
      show_name = COALESCE(NULLIF(EXCLUDED.show_name, ''), watch_progress.show_name),
      season_no = EXCLUDED.season_no, episode_no = EXCLUDED.episode_no, updated_at = NOW()
    ${advanceOnly ? 'WHERE (EXCLUDED.season_no, EXCLUDED.episode_no) > (watch_progress.season_no, watch_progress.episode_no)' : ''}
    RETURNING ${PROGRESS_COLUMNS}
  `, [userId, tmdbId, String(show || '').slice(0, 120), season, episode]);
  return result.rows[0] ? progressRow(result.rows[0]) : getWatchProgress(userId, tmdbId);
}

export async function deleteWatchProgress(userId, tmdbId) {
  const result = await getPool().query('DELETE FROM watch_progress WHERE user_id = $1 AND tmdb_id = $2', [userId, tmdbId]);
  return result.rowCount > 0;
}

export async function deleteUser(userId) {
  const result = await getPool().query('DELETE FROM app_users WHERE id = $1', [userId]);
  return result.rowCount > 0;
}

export async function closeDatabase() {
  ready = false;
  clearTimeout(retryTimer);
  if (pool) await pool.end();
}
