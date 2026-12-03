import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { Problem } from './problems.mjs';
import { tokenHash } from './password.mjs';

export function makePool(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 10000, connectionTimeoutMillis: 5000,
    statement_timeout: 8000, idle_in_transaction_session_timeout: 8000 });
  pool.on('error', () => console.error('Unexpected PostgreSQL idle client error'));
  return pool;
}

export async function migrate(pool) {
  const file = await readFile(new URL('../migrations/001_initial.sql', import.meta.url), 'utf8');
  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query('SELECT pg_advisory_xact_lock(626361810)');
    await conn.query(`CREATE TABLE IF NOT EXISTS skilltools_migrations
      (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const applied = await conn.query('SELECT version FROM skilltools_migrations WHERE version=1');
    if (!applied.rowCount) {
      await conn.query(file);
      await conn.query('INSERT INTO skilltools_migrations(version) VALUES(1)');
    }
    await conn.query('COMMIT');
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

const duplicate = () => new Problem(409, 'EMAIL_IN_USE', 'Этот адрес уже зарегистрирован.');
const notFound = () => new Problem(404, 'WORLD_NOT_FOUND', 'Мир не найден.');

export function postgresStore(pool) {
  return {
    async userByEmail(email) {
      const { rows } = await pool.query('SELECT id,email,password_hash FROM skilltools_users WHERE email=$1', [email]);
      return rows[0] ?? null;
    },
    async createUser(email, passwordHash, token, expiry) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const { rows } = await conn.query('INSERT INTO skilltools_users(id,email,password_hash) VALUES($1,$2,$3) RETURNING id,email',
          [randomUUID(), email, passwordHash]);
        await conn.query('INSERT INTO skilltools_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',
          [tokenHash(token), rows[0].id, expiry]);
        await conn.query('COMMIT');
        return rows[0];
      } catch (e) {
        await conn.query('ROLLBACK').catch(() => {});
        if (e.code === '23505' && e.constraint === 'skilltools_users_email_key') throw duplicate();
        throw e;
      } finally {
        conn.release();
      }
    },
    async createSession(id, token, expiry) {
      await pool.query('INSERT INTO skilltools_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',
        [tokenHash(token), id, expiry]);
    },
    async userBySession(token) {
      const { rows } = await pool.query(`SELECT u.id,u.email FROM skilltools_sessions s JOIN skilltools_users u ON u.id=s.user_id
         WHERE s.token_hash=$1 AND s.expires_at>now()`, [tokenHash(token)]);
      return rows[0] ?? null;
    },
    async deleteSession(token) {
      await pool.query('DELETE FROM skilltools_sessions WHERE token_hash=$1', [tokenHash(token)]);
    },
    async listWorlds(id) {
      const { rows } = await pool.query(`SELECT id,state,version,profile FROM skilltools_worlds
        WHERE user_id=$1 ORDER BY updated_at DESC,id LIMIT 100`, [id]);
      return rows;
    },
    async createWorld(id, profile, state) {
      const { rows } = await pool.query(`INSERT INTO skilltools_worlds(id,user_id,profile,state)
        VALUES($1,$2,$3,$4) RETURNING id,state,version,profile`, [randomUUID(), id, profile, state]);
      return rows[0];
    },
    async getWorld(userId, worldId) {
      const { rows } = await pool.query('SELECT id,state,version,profile FROM skilltools_worlds WHERE id=$1 AND user_id=$2', [worldId, userId]);
      if (!rows[0]) throw notFound();
      return rows[0];
    },
    async advanceWorld(userId, worldId, expectedVersion, key, decision, evaluate) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const { rows: [world] } = await conn.query(`SELECT id,state,version,profile FROM skilltools_worlds
          WHERE id=$1 AND user_id=$2 FOR UPDATE`, [worldId, userId]);
        if (!world) throw notFound();
        const { rows: [previous] } = await conn.query(`SELECT expected_version, input=$3::jsonb AS same_input, result
          FROM skilltools_decisions WHERE world_id=$1 AND idempotency_key=$2`, [worldId, key, JSON.stringify(decision)]);
        if (previous) {
          if (previous.expected_version !== expectedVersion || !previous.same_input)
            throw new Problem(409, 'KEY_REUSED', 'Ключ запроса уже использован для другого решения.');
          await conn.query('COMMIT');
          return previous.result;
        }
        if (world.version !== expectedVersion)
          throw new Problem(409, 'VERSION_CONFLICT', 'Мир уже изменился. Обнови данные и попробуй снова.');
        const state = evaluate(world.state, decision);
        const { rows: [result] } = await conn.query(`UPDATE skilltools_worlds SET state=$2,version=version+1,updated_at=now()
          WHERE id=$1 RETURNING id,state,version,profile`, [worldId, state]);
        await conn.query(`INSERT INTO skilltools_decisions(world_id,idempotency_key,expected_version,input,result)
          VALUES($1,$2,$3,$4,$5)`, [worldId, key, expectedVersion, decision, result]);
        await conn.query('COMMIT');
        return result;
      } catch (e) {
        await conn.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    }
  };
}
