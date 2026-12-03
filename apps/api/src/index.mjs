import { createApi } from './http.mjs';
import { makePool, migrate, postgresStore } from './store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const pool = makePool(process.env.DATABASE_URL);
if (process.env.AUTO_MIGRATE === '1') await migrate(pool);
else await pool.query('SELECT 1 FROM skilltools_users LIMIT 0');
const server = createApi({ store: postgresStore(pool), engine, appOrigin: process.env.APP_ORIGIN,
  secureCookies: process.env.NODE_ENV === 'production' });
server.listen(port, host, () => console.log(`SkillTools API listening on http://${host}:${port}/api/v1`));
const shutdown = () => {
  server.close(async () => { await pool.end(); process.exitCode = 0; });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
