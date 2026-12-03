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
password revokes existing sessions. Authenticated email change also requires
the current password and a 30-minute link sent only to the proposed mailbox.
Confirm it while signed in to the original account. It revokes all sessions
and invalidates challenges for the old address, without reassigning linked
provider identities. Never publish SMTP credentials or enable verbose SMTP logs.

Mail dispatch is a short, bounded in-process queue; it is not a durable delivery
service or proof of delivery. Use a real SMTP service and verify its sender
configuration separately before requiring verification. Requesting email
always returns a generic acknowledgement; clients should not claim a message
was delivered. Tests use an injected stub sender and only a local test DB.

## Optional Google and GitHub sign-in

Leave the variables unset to disable provider sign-in. Configure each provider
separately with both of its variables and the same exact `APP_ORIGIN` used by
the frontend. Register the exact callback with the provider:

| Provider | API settings | Callback (append to APP_ORIGIN) |
| --- | --- | --- |
| [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | `/api/v1/auth/oauth/google/callback` |
| [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) | `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | `/api/v1/auth/oauth/github/callback` |

A verified email may start a new account. It cannot add provider sign-in to an
existing account by address alone; use the original sign-in method in that case.
OAuth-only users do not have a known password. Configured email recovery can
set one. Provider access tokens are used only for the identity request and are
not persisted. Do not log request lines or query strings for provider callback
routes at any edge or reverse proxy. Tests use local mocked OAuth providers and
do not authorize real accounts.

## Private support and in-app notifications

Player support is under `/api/v1/support/cases`; the staff inbox is
`/api/v1/support/inbox` and is limited to the Support and Administrator roles.
Replies and status changes are stored in the account's private conversation,
not sent over email or any external service. Subjects are limited to 120
characters and messages to 2,000. Treat them as plain text in any client. Staff
receive only the case content and account IDs needed for the inbox, never
separate account email, password or session fields.

`/api/v1/notifications` and its preferences and read routes are account scoped.
A case's latest unread update replaces its previous notification. Players may
disable future support notifications without closing any of their cases.
Their case history and preferences are part of the account export. Deletion
removes their cases, messages and notifications with foreign-key cascades.

## Café demo and moderation

A signed-in player can explicitly send `demoChoice: "nearby"` or `"wide"` with
their first café world in `POST /api/v1/worlds`. The API simulates the preset
itself and commits the turn, checkpoint and transfer receipt together. It never
overwrites an existing café. The same choice replays the live world without
granting progress again.

An administrator can temporarily pause ordinary players' gameplay mutations
from an actual support case. Durations are 1, 24, 72 or 168 hours; every apply or
revoke operation has an audit reason. Revoke checks the specific reviewed
restriction ID. A restricted player can still read their world and account,
contact support, change settings, export data and delete their account.
`GET /api/v1/me/game-restriction` reveals only an active expiration time to the
affected account, not the administrative notes.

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
