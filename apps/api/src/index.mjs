import { createApi } from './http.mjs';
import { createAdmin } from './admin.mjs';
import { createCheckpoints } from './checkpoints.mjs';
import { createExperience } from './experience.mjs';
import { createEmailActions, makeSmtpSender } from './email-actions.mjs';
import { createOAuth, loadOAuthProviders } from './oauth.mjs';
import { makePool, migrate, postgresStore } from './store.mjs';
import * as engine from '../../../packages/world-engine/marketing.mjs';
import { configuredGrader } from '../../../packages/tech-grade/client.mjs';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const secureCookies = process.env.NODE_ENV === 'production';
const appOrigin = process.env.APP_ORIGIN;
const verificationRequired = process.env.REQUIRE_VERIFIED_EMAIL === '1';
const oauthProviders=loadOAuthProviders();
const useOAuth=Object.keys(oauthProviders).length > 0;
if (useOAuth && (!appOrigin || (secureCookies && !appOrigin.startsWith('https://'))))
  throw new Error('Configured OAuth requires APP_ORIGIN (HTTPS in production)');
const smtpRequested = verificationRequired || Boolean(process.env.SMTP_URL || process.env.MAIL_FROM);
let send;
if (smtpRequested) {
  if (!appOrigin || !process.env.SMTP_URL || !process.env.MAIL_FROM
    || (secureCookies && !appOrigin.startsWith('https://')))
    throw new Error('Email actions need SMTP_URL, MAIL_FROM and APP_ORIGIN (HTTPS in production)');
  send = await makeSmtpSender({url:process.env.SMTP_URL,from:process.env.MAIL_FROM});
}
const pool = makePool(process.env.DATABASE_URL);
if (process.env.AUTO_MIGRATE === '1') await migrate(pool);
else await pool.query('SELECT user_id FROM skilltools_pro_workshop_progress LIMIT 0');
const store = postgresStore(pool);
const emailActions = send ? createEmailActions({store,origin:appOrigin,send}) : undefined;
const oauth = useOAuth ? createOAuth({store,providers:oauthProviders,origin:appOrigin}) : undefined;
const server = createApi({ store, engine, gradeTech:configuredGrader(), admin: createAdmin(pool), checkpoints:createCheckpoints(pool),
  experience:createExperience(pool), emailActions, oauth, verificationRequired, appOrigin, secureCookies });
server.listen(port, host, () => console.log(`SkillTools API listening on http://${host}:${port}/api/v1`));
const shutdown = () => {
  server.close(async () => { await emailActions?.idle(); await pool.end(); process.exitCode = 0; });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
