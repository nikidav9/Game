import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { Problem } from './problems.mjs';
import { assertGameAllowed } from './moderation.mjs';
import { tokenHash } from './password.mjs';

export function makePool(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 10000, connectionTimeoutMillis: 5000,
    statement_timeout: 8000, idle_in_transaction_session_timeout: 8000 });
  pool.on('error', () => console.error('Unexpected PostgreSQL idle client error'));
  return pool;
}

const migrationFiles=Object.freeze(['001_initial.sql','002_session_ids.sql','003_admin_content.sql','004_email_actions.sql','005_oauth.sql','006_experience.sql','007_email_change.sql','008_settings.sql','009_pro_workshops.sql','010_support.sql','011_onboarding.sql','012_moderation.sql','013_learning_review.sql','014_world_pause.sql','015_marketing_config.sql']);

export async function databaseIsReady(pool){
  const {rows:[result]}=await pool.query({
    text:'SELECT count(*)::int AS applied FROM skilltools_migrations WHERE version BETWEEN 1 AND $1',
    values:[migrationFiles.length],query_timeout:650,
  });
  return result.applied===migrationFiles.length;
}

export async function migrate(pool) {
  const files = await Promise.all(migrationFiles.map(name =>
    readFile(new URL('../migrations/' + name, import.meta.url), 'utf8')));
  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query('SELECT pg_advisory_xact_lock(626361810)');
    await conn.query(`CREATE TABLE IF NOT EXISTS skilltools_migrations
      (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const {rows} = await conn.query('SELECT version FROM skilltools_migrations');
    const versions = new Set(rows.map(row => row.version));
    for (const [index,file] of files.entries()) {
      if (versions.has(index+1)) continue;
      await conn.query(file);
      await conn.query('INSERT INTO skilltools_migrations(version) VALUES($1)',[index+1]);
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

function ensureReplay(previous, expectedVersion) {
  if (previous.expected_version !== expectedVersion || !previous.same_input)
    throw new Problem(409, 'KEY_REUSED', 'Ключ запроса уже использован для другого решения.');
  return previous.result;
}
const invalidMailToken = () => new Problem(400,'LINK_INVALID','Ссылка недействительна или устарела. Запроси новую.');
const authRequired = () => new Problem(401,'AUTH_REQUIRED','Войди, чтобы продолжить.');
const badPassword = () => new Problem(401,'BAD_CURRENT_PASSWORD','Текущий пароль неверен.');
const missingSession = () => new Problem(404,'SESSION_NOT_FOUND','Сеанс не найден.');
const conflict = () => new Problem(409, 'VERSION_CONFLICT', 'Мир уже изменился. Обнови данные и попробуй снова.');
const pausedWorld = () => new Problem(409, 'WORLD_PAUSED', 'Мир на паузе. Возобнови кампанию перед новым ходом.');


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
    async createSession(id, token, expiry, observedHash) {
      // Lock the account when issuing a password-authenticated session. A
      // concurrent password rotation/deletion must not leave a session issued
      // against stale credentials valid after it commits.
      const result = await pool.query(`WITH authorized AS (
        SELECT id FROM skilltools_users WHERE id=$2 AND password_hash=$4 FOR UPDATE
      ) INSERT INTO skilltools_sessions(token_hash,user_id,expires_at)
        SELECT $1,id,$3 FROM authorized`, [tokenHash(token), id, expiry, observedHash]);
      if (result.rowCount !== 1)
        throw new Problem(401,'BAD_CREDENTIALS','Неверный адрес или пароль.');
    },
    async createOAuthState(provider,state,browser,expiresAt) {
      // Expired rows are only short-lived challenges, never provider credentials.
      await pool.query('DELETE FROM skilltools_oauth_states WHERE expires_at<=now()');
      await pool.query(`INSERT INTO skilltools_oauth_states(state_hash,browser_hash,provider,expires_at)
        VALUES($1,$2,$3,$4)`,[tokenHash(state),tokenHash(browser),provider,expiresAt]);
    },
    async consumeOAuthState(provider,state,browser) {
      const {rowCount}=await pool.query(`DELETE FROM skilltools_oauth_states
        WHERE state_hash=$1 AND browser_hash=$2 AND provider=$3 AND expires_at>now()`,
        [tokenHash(state),tokenHash(browser),provider]);
      return rowCount===1;
    },
    async createOAuthSession(provider,{subject,email},token,expiry,passwordHash) {
      const conn=await pool.connect();
      try {
        await conn.query('BEGIN');
        const find=() => conn.query(`SELECT u.id,u.email FROM skilltools_oauth_identities i JOIN skilltools_users u ON u.id=i.user_id
          WHERE i.provider=$1 AND i.subject=$2 FOR UPDATE OF u`,[provider,subject]);
        let {rows:[account]}=await find();
        if (!account) {
          const inserted=await conn.query(`INSERT INTO skilltools_users(id,email,password_hash,email_verified_at)
            VALUES($1,$2,$3,now()) ON CONFLICT(email) DO NOTHING RETURNING id,email`,[randomUUID(),email,passwordHash]);
          account=inserted.rows[0];
          if (account) {
            await conn.query(`INSERT INTO skilltools_oauth_identities (provider,subject,user_id)
              VALUES($1,$2,$3)`,[provider,subject,account.id]);
          } else {
            // A simultaneous callback can win insertion. Only bind by the exact
            // provider identity; an email by itself never authorizes linking.
            ({rows:[account]}=await find());
          }
        }
        if (account) await conn.query(`INSERT INTO skilltools_sessions(token_hash,user_id,expires_at)
          VALUES($1,$2,$3)`,[tokenHash(token),account.id,expiry]);
        await conn.query('COMMIT');
        return account ?? null;
      } catch (error) {
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { conn.release(); }
    },
    async userBySession(token) {
      const { rows } = await pool.query(`SELECT u.id,u.email,u.email_verified_at FROM skilltools_sessions s JOIN skilltools_users u ON u.id=s.user_id
         WHERE s.token_hash=$1 AND s.expires_at>now()`, [tokenHash(token)]);
      return rows[0] ?? null;
    },
    async deleteSession(token) {
      await pool.query('DELETE FROM skilltools_sessions WHERE token_hash=$1', [tokenHash(token)]);
    },
    async listSessions(userId, token) {
      const {rows} = await pool.query(`SELECT id, created_at AS "createdAt", expires_at AS "expiresAt",
        token_hash=$2 AS current FROM skilltools_sessions WHERE user_id=$1 AND expires_at>now()
        ORDER BY created_at DESC,id`, [userId, tokenHash(token)]);
      return rows;
    },
    async revokeSession(userId, sessionId, token) {
      const {rows} = await pool.query(`DELETE FROM skilltools_sessions WHERE user_id=$1
        AND id=$2 AND expires_at>now() RETURNING token_hash=$3 AS current`, [userId,sessionId,tokenHash(token)]);
      if (!rows[0]) throw missingSession();
      return rows[0].current;
    },
    async changePassword(userId, observedHash, nextHash, token, expiry) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const result = await conn.query(`UPDATE skilltools_users SET password_hash=$3
          WHERE id=$1 AND password_hash=$2`, [userId,observedHash,nextHash]);
        if (result.rowCount !== 1) throw badPassword();
        await conn.query('DELETE FROM skilltools_email_changes WHERE user_id=$1',[userId]);
        await conn.query("DELETE FROM skilltools_email_actions WHERE user_id=$1 AND purpose='reset'",[userId]);
        await conn.query('DELETE FROM skilltools_sessions WHERE user_id=$1',[userId]);
        await conn.query('INSERT INTO skilltools_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',
          [tokenHash(token),userId,expiry]);
        await conn.query('COMMIT');
      } catch (error) {
        await conn.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { conn.release(); }
    },
    async issueEmailAction(email,purpose,token,lifetimeSeconds) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const {rows:[account]} = await conn.query(`SELECT id,email_verified_at FROM skilltools_users
          WHERE email=$1 FOR UPDATE`,[email]);
        let issued = false;
        if (account && (purpose !== 'verify' || !account.email_verified_at)) {
          const result = await conn.query(`INSERT INTO skilltools_email_actions(token_hash,user_id,purpose,expires_at)
            VALUES($1,$2,$3,now()+make_interval(secs=>$4))
            ON CONFLICT(user_id,purpose) DO UPDATE SET token_hash=excluded.token_hash,
              created_at=now(),expires_at=excluded.expires_at
              WHERE skilltools_email_actions.created_at <= now()-interval '60 seconds'`,
            [tokenHash(token),account.id,purpose,lifetimeSeconds]);
          issued = result.rowCount === 1;
        }
        await conn.query('COMMIT');
        return issued;
      } catch (error) {
        await conn.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { conn.release(); }
    },
    async hasEmailAction(token,purpose) {
      const {rowCount} = await pool.query(`SELECT 1 FROM skilltools_email_actions
        WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()`,[tokenHash(token),purpose]);
      return rowCount === 1;
    },
    async consumeEmailAction(token,purpose,passwordHash) {
      const hash = tokenHash(token);
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const {rows:[action]} = await conn.query(`SELECT user_id FROM skilltools_email_actions
          WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()`,[hash,purpose]);
        if (!action) throw invalidMailToken();
        // Keep account/token lock ordering identical across issue, consume and
        // changePassword. The token must still be valid under the account lock.
        const {rowCount} = await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE',[action.user_id]);
        if (!rowCount) throw invalidMailToken();
        const consumed = await conn.query(`DELETE FROM skilltools_email_actions
          WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()`,[hash,purpose]);
        if (!consumed.rowCount) throw invalidMailToken();
        if (purpose === 'verify') {
          await conn.query(`UPDATE skilltools_users SET email_verified_at=COALESCE(email_verified_at,now())
            WHERE id=$1`,[action.user_id]);
        } else {
          await conn.query('UPDATE skilltools_users SET password_hash=$2 WHERE id=$1',[action.user_id,passwordHash]);
          await conn.query('DELETE FROM skilltools_email_changes WHERE user_id=$1',[action.user_id]);
          await conn.query('DELETE FROM skilltools_sessions WHERE user_id=$1',[action.user_id]);
        }
        await conn.query('COMMIT');
      } catch (error) {
        await conn.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { conn.release(); }
    },
    async issueEmailChange(userId,newEmail,observedHash,sessionToken,token,lifetimeSeconds) {
      const conn=await pool.connect();
      try {
        await conn.query('BEGIN');
        const {rows:[account]}=await conn.query('SELECT email,password_hash FROM skilltools_users WHERE id=$1 FOR UPDATE',[userId]);
        if (!account || account.password_hash!==observedHash) throw badPassword();
        const active=await conn.query(`SELECT 1 FROM skilltools_sessions
          WHERE user_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()`,[userId,tokenHash(sessionToken)]);
        if (!active.rowCount) throw authRequired();
        if (account.email===newEmail) throw new Problem(400,'EMAIL_UNCHANGED','Укажи новый адрес почты.');
        // An occupied mailbox is intentionally indistinguishable from a queued
        // change at the API boundary, to avoid disclosing other accounts.
        const existing=await conn.query('SELECT 1 FROM skilltools_users WHERE email=$1',[newEmail]);
        let issued=false;
        if(!existing.rowCount) {
          const result=await conn.query(`INSERT INTO skilltools_email_changes(user_id,new_email,token_hash,expires_at)
            VALUES($1,$2,$3,now()+make_interval(secs=>$4))
            ON CONFLICT(user_id) DO UPDATE SET new_email=excluded.new_email,
              token_hash=excluded.token_hash,created_at=now(),expires_at=excluded.expires_at
              WHERE skilltools_email_changes.created_at<=now()-interval '60 seconds'`,
            [userId,newEmail,tokenHash(token),lifetimeSeconds]);
          issued=result.rowCount===1;
        }
        await conn.query('COMMIT');
        return issued;
      } catch(error) {
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally {conn.release();}
    },
    async confirmEmailChange(userId,sessionToken,token) {
      const conn=await pool.connect();
      let unavailable=false;
      try {
        await conn.query('BEGIN');
        const account=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE',[userId]);
        if (!account.rowCount) throw authRequired();
        const active=await conn.query(`SELECT 1 FROM skilltools_sessions
          WHERE user_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()`,[userId,tokenHash(sessionToken)]);
        if (!active.rowCount) throw authRequired();
        const {rows:[change]}=await conn.query(`DELETE FROM skilltools_email_changes
          WHERE user_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp() RETURNING new_email`,[userId,tokenHash(token)]);
        if (!change) throw invalidMailToken();
        // Keep the link one-use even if another account won the email unique
        // constraint after issuance. Never reassign an OAuth identity.
        await conn.query('SAVEPOINT apply_email_change');
        try {
          await conn.query('UPDATE skilltools_users SET email=$2,email_verified_at=now() WHERE id=$1',[userId,change.new_email]);
        } catch(error) {
          if(error.code!=='23505'||error.constraint!=='skilltools_users_email_key')throw error;
          await conn.query('ROLLBACK TO SAVEPOINT apply_email_change');
          unavailable=true;
        }
        if(!unavailable) {
          await conn.query('DELETE FROM skilltools_email_actions WHERE user_id=$1',[userId]);
          await conn.query('DELETE FROM skilltools_sessions WHERE user_id=$1',[userId]);
        }
        await conn.query('COMMIT');
      } catch(error) {
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally {conn.release();}
      if(unavailable)throw new Problem(409,'EMAIL_UNAVAILABLE','Не удалось сменить адрес. Укажи другой.');
    },
    async deleteAccount(userId, observedHash) {
      const result = await pool.query('DELETE FROM skilltools_users WHERE id=$1 AND password_hash=$2',[userId,observedHash]);
      if (result.rowCount !== 1) throw badPassword();
    },
    async exportAccount(userId) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const {rows:[profile]} = await conn.query(`SELECT id,email,created_at AS "createdAt"
          FROM skilltools_users WHERE id=$1`, [userId]);
        if (!profile) throw new Problem(401,'AUTH_REQUIRED','Войди, чтобы продолжить.');
        const {rows:worlds} = await conn.query(`SELECT id,state,version,profile,paused,created_at AS "createdAt",
          updated_at AS "updatedAt" FROM skilltools_worlds WHERE user_id=$1 ORDER BY updated_at DESC,id`, [userId]);
        await conn.query('COMMIT');
        return {exportedAt:new Date(),profile,worlds};
      } catch (error) {
        await conn.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { conn.release(); }
    },
    async listWorlds(id) {
      const { rows } = await pool.query(`SELECT id,state,version,profile,paused FROM skilltools_worlds
        WHERE user_id=$1 ORDER BY updated_at DESC,id LIMIT 100`, [id]);
      return rows;
    },
    async hasAdvancedMarketingEligibility(userId) {
      const {rowCount} = await pool.query(`SELECT 1 FROM skilltools_worlds WHERE user_id=$1
        AND profile->>'profession'='marketing' AND profile->>'campaign'='cafe'
        AND (state->>'status' IN ('won','completed') OR
          (jsonb_typeof(state->'week')='number' AND state->'week'>='4'::jsonb AND
           jsonb_typeof(state->'chapter')='number' AND state->'chapter'>='5'::jsonb))
        LIMIT 1`,[userId]);
      return rowCount === 1;
    },
    async createWorld(id, profile, state) {
      const conn=await pool.connect();
      try {
        await conn.query('BEGIN');
        // Shared ordering with the first-run demo import: the prior run is
        // visible to the transfer's existence check as soon as this lock releases.
        const owner=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE',[id]);
        if(!owner.rowCount)throw authRequired();
        await assertGameAllowed(conn,id);
        const { rows } = await conn.query(`INSERT INTO skilltools_worlds(id,user_id,profile,state)
          VALUES($1,$2,$3,$4) RETURNING id,state,version,profile,paused`, [randomUUID(), id, profile, state]);
        await conn.query('COMMIT');
        return rows[0];
      } catch(error) {
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally {conn.release();}
    },
    async getWorld(userId, worldId) {
      const { rows } = await pool.query('SELECT id,state,version,profile,paused FROM skilltools_worlds WHERE id=$1 AND user_id=$2', [worldId, userId]);
      if (!rows[0]) throw notFound();
      return rows[0];
    },
    async setWorldPaused(userId, worldId, expectedVersion, paused) {
      const conn=await pool.connect();
      try {
        await conn.query('BEGIN');
        const owner=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR KEY SHARE',[userId]);
        if(!owner.rowCount)throw authRequired();
        await assertGameAllowed(conn,userId);
        const {rows:[world]}=await conn.query(`SELECT id,state,version,profile,paused FROM skilltools_worlds
          WHERE id=$1 AND user_id=$2 FOR UPDATE`, [worldId,userId]);
        if(!world)throw notFound();
        if(world.version!==expectedVersion)throw conflict();
        let result=world;
        if(world.paused!==paused){
          // A lifecycle edit is not a turn, so it leaves state, timestamps used
          // for gameplay recency, activity and decision history untouched.
          const {rows:[changed]}=await conn.query(`UPDATE skilltools_worlds SET paused=$2,version=version+1
            WHERE id=$1 RETURNING id,state,version,profile,paused`,[worldId,paused]);
          result=changed;
        }
        await conn.query('COMMIT');
        return result;
      }catch(error){
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{conn.release();}
    },
    async readAdvance(userId, worldId, expectedVersion, key, decision) {
      // One statement observes state and the idempotency receipt from the same
      // MVCC snapshot. It deliberately takes no lock while a lab is checked.
      const { rows: [row] } = await pool.query(`SELECT w.id,w.state,w.version,w.profile,w.paused,
        d.expected_version,d.input=$4::jsonb AS same_input,d.result
        FROM skilltools_worlds w LEFT JOIN skilltools_decisions d ON d.world_id=w.id AND d.idempotency_key=$3
        WHERE w.id=$1 AND w.user_id=$2`, [worldId, userId, key, JSON.stringify(decision)]);
      if (!row) throw notFound();
      if (row.result !== null) return { replay: ensureReplay(row, expectedVersion) };
      if (row.paused) throw pausedWorld();
      if (row.version !== expectedVersion) throw conflict();
      const { id,state,version,profile,paused } = row;
      return { world: { id,state,version,profile,paused } };
    },
    async advanceWorld(userId, worldId, expectedVersion, key, decision, evaluate) {
      const conn = await pool.connect();
      try {
        await conn.query('BEGIN');
        const owner=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR KEY SHARE',[userId]);
        if(!owner.rowCount)throw authRequired();
        await assertGameAllowed(conn,userId);
        const { rows: [world] } = await conn.query(`SELECT id,state,version,profile,paused FROM skilltools_worlds
          WHERE id=$1 AND user_id=$2 FOR UPDATE`, [worldId, userId]);
        if (!world) throw notFound();
        const { rows: [previous] } = await conn.query(`SELECT expected_version, input=$3::jsonb AS same_input, result
          FROM skilltools_decisions WHERE world_id=$1 AND idempotency_key=$2`, [worldId, key, JSON.stringify(decision)]);
        if (previous) {
          const replay = ensureReplay(previous, expectedVersion);
          await conn.query('COMMIT');
          return replay;
        }
        if (world.paused) throw pausedWorld();
        if (world.version !== expectedVersion) throw conflict();
        const state = evaluate(world.state, decision);
        const { rows: [result] } = await conn.query(`UPDATE skilltools_worlds SET state=$2,version=version+1,updated_at=now()
          WHERE id=$1 RETURNING id,state,version,profile,paused`, [worldId, state]);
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
