# SkillTools API

Node.js 24 and PostgreSQL. From the repository root, install with `npm ci`, run
`npm run migrate -w apps/api` with `DATABASE_URL`, then `npm run start -w apps/api`.
The default bind is `127.0.0.1:3000`. Use the same public origin for the frontend
and API; all non-GET requests check the browser's Origin.

## Optional account emails

Without mail settings, game registration is available and no mail is sent.
To turn on verification and password recovery, configure all three together:

| Variable | Meaning |
| --- | --- |
| `APP_ORIGIN` | Exact public origin, no path or trailing slash, e.g. `https://game.example.org`. HTTPS is required in production. |
| `MAIL_FROM` | Sender mailbox accepted by your SMTP service. Use a single bare email address. |
| `SMTP_URL` | Secret SMTP URL. Use `smtps://` (TLS on connect), or `smtp://` (mandatory STARTTLS). URL-encode credentials. |
| `REQUIRE_VERIFIED_EMAIL` | Optional `1` to require verification before playing, including existing unverified accounts. |

The server does not infer a mail link's host from requests. Verification links
expire after 24 hours; password recovery after 30 minutes. Links use a frontend
fragment so the token is not transmitted with ordinary page loads. Resetting a
password revokes existing sessions. Never publish SMTP credentials or enable
verbose SMTP protocol logs.

Mail dispatch is a short, bounded in-process queue; it is not a durable delivery
service or proof of delivery. Use a real SMTP service and verify its sender
configuration separately before requiring verification. Requesting email
always returns a generic acknowledgement; clients should not claim a message
was delivered. Tests use an injected stub sender and only a local test DB.

## Grading

A deployed instance can set `GRADER_URL` to the internal hostname of the separate
runner; do not expose that runner publicly. Without it, the API uses the local
bounded evaluator for development. The game state and session database stay in
the API, not the runner.

## Tests

`TEST_DATABASE_URL=... npm test -w apps/api` covers real PostgreSQL transactions,
independent campaigns, recovery, account safety, checkpoint forks and editorial
roles. Use an isolated test database. Without that URL, the database-dependent
tests are skipped.
