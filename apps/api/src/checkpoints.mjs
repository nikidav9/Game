import {randomUUID} from 'node:crypto';
import {Problem} from './problems.mjs';
import {assertGameAllowed} from './moderation.mjs';

const route = /^\/worlds\/([^/]+)\/(snapshots|restore)$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const worldMissing = () => new Problem(404, 'WORLD_NOT_FOUND', 'Мир не найден.');
const checkpointMissing = () => new Problem(404, 'SNAPSHOT_NOT_FOUND', 'Сохранённый ход не найден.');
const invalid = () => new Problem(400, 'INVALID_SNAPSHOT_VERSION', 'Укажи целую версию сохранённого хода больше нуля.');

/**
 * A committed action's PostgreSQL receipt is the authoritative historical state
 * of that world, not a reconstruction from the current engine or client data.
 * Version zero is intentionally not listed or accepted.
 */
export function createCheckpoints(pool) {
  return async ({user,method,path,body}) => {
    const match = route.exec(path ?? '');
    if (!match) return null;
    const [,worldId,action] = match;
    if (!user?.id) throw new Problem(401, 'AUTH_REQUIRED', 'Войди, чтобы продолжить.');
    if (!uuid.test(worldId)) throw worldMissing();
    if (method === 'GET' && action === 'snapshots') {
      const {rows} = await pool.query(`
        SELECT s.version,s.period,s.chapter,s."createdAt"
        FROM skilltools_worlds AS w
        LEFT JOIN LATERAL (
          SELECT d.expected_version + 1 AS version,
            COALESCE(d.result->'state'->'week',d.result->'state'->'period') AS period,
            d.result->'state'->'chapter' AS chapter,
            d.created_at AS "createdAt"
          FROM skilltools_decisions AS d
          WHERE d.world_id=w.id
          ORDER BY d.expected_version DESC
          LIMIT 50
        ) AS s ON true
        WHERE w.id=$1 AND w.user_id=$2
        ORDER BY s.version DESC
      `, [worldId,user.id]);
      if (!rows.length) throw worldMissing();
      return {status:200,data:rows.filter(row=>row.version!==null)};
    }
    if (method === 'POST' && action === 'restore') {
      if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).length !== 1 || !Object.hasOwn(body,'version')
          || !Number.isInteger(body.version) || body.version < 1 || body.version > 2147483647) throw invalid();

      // Read the committed receipt and fork its state atomically. Source-world
      // updates are independent and are never locked or written by this action.
      // Forks intentionally have no decision receipts of their own at creation:
      // history is visible in the forked state but old request keys cannot replay.
      const conn=await pool.connect();
      try {
        await conn.query('BEGIN');
        const owner=await conn.query('SELECT id FROM skilltools_users WHERE id=$1 FOR KEY SHARE',[user.id]);
        if(!owner.rowCount)throw new Problem(401,'AUTH_REQUIRED','Войди, чтобы продолжить.');
        await assertGameAllowed(conn,user.id);
        const {rows:[result]} = await conn.query(`
        WITH source AS (
          SELECT w.id,w.user_id
          FROM skilltools_worlds AS w
          WHERE w.id=$1 AND w.user_id=$2
        ), historical AS (
          SELECT s.user_id, d.result->'state' AS state, d.result->'profile' AS profile
          FROM source AS s
          JOIN skilltools_decisions AS d ON d.world_id=s.id AND d.expected_version=$3-1
        ), fork AS (
          INSERT INTO skilltools_worlds(id,user_id,profile,state)
          SELECT $4,user_id,profile,state FROM historical
          RETURNING id,state,version,profile
        )
        SELECT EXISTS(SELECT 1 FROM source) AS owned,
          (SELECT row_to_json(fork) FROM fork) AS world
      `, [worldId,user.id,body.version,randomUUID()]);
        if (!result.owned) throw worldMissing();
        if (!result.world) throw checkpointMissing();
        await conn.query('COMMIT');
        return {status:201,data:result.world};
      } catch(error) {
        await conn.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally {conn.release();}
    }
    throw new Problem(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.');
  };
}
