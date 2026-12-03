import { makePool, migrate } from './store.mjs';
const pool = makePool(process.env.DATABASE_URL);
try {
  await migrate(pool);
  console.log('SkillTools database migration complete');
} finally {
  await pool.end();
}
