# Render Bots

Run a private web workspace for your team on Render. Each member gets their own bots, files, conversations and sandbox access. Members can share bots with coworkers without giving them access to personal chat history or the owner's sandbox.

**Private pilot.** Installation requires a terminal and a Render administrator. The template starts with a read-only setup page. Nobody can claim the installation from the browser. Member accounts live in your database and work without a hosted authentication service.

## What runs in your account

| Component | Purpose | When it costs money |
| --- | --- | --- |
| Node 24 web service, 1 CPU and 2 GB RAM | Serves the UI, checks membership and coordinates tasks | While provisioned |
| 1 GB deployment disk | Keeps web deployments sequential | While allocated |
| Postgres 18, 0.5 CPU, 1 GB RAM and 15 GB storage | Stores accounts, files, chat and durable task results | While provisioned |
| Render Workflow | Runs the agent and communicates with the model | During runs |
| Render Sandboxes | Give each bot an isolated computer | According to sandbox usage |
| Anthropic | Default model provider for this pilot | According to your provider usage |

Review [Render pricing](https://render.com/pricing) and your model account limits before deployment. Disabling execution does not stop charges for provisioned resources. There is no organization-wide spending cap in this build. The template targets one workspace in Oregon.

## 1. Create a private installation

Use a private copy of this repository that you can edit. Keep your deployment settings in your copy. Review the [Blueprint](render.yaml) and create a Blueprint in the Render Dashboard from that copy.

At creation, supply the following values in the Dashboard. Keep credentials out of Git.

| Service | Input | Purpose |
| --- | --- | --- |
| Web | `RENDER_API_KEY` | Read and start Workflow runs, inspect sandboxes and perform cleanup |
| Workflow | `RENDER_WORKSPACE_ID` | Workspace that owns the installation and its sandboxes |
| Workflow | `RENDER_API_KEY` | Separate workspace-scoped key for sandbox lifecycle, group and credential inspection, file transfers and execution |
| Workflow | `ANTHROPIC_API_KEY` | Model access on the trusted worker |

The Blueprint generates the bridge secret and passes it to the web service with the Workflow slug and workspace ID. Neither service auto-deploys new commits. Keep one coordinator and the deployment disk.

Once the setup page appears, save the assigned web origin, including `https://`. The setup listener answers `/setup-health` and returns 503 at `/healthz`. It accepts no credentials. Runtime checks and team access start in step 3.

## 2. Initialize the database

Use a fresh database and a clean local checkout with Node 24. The database starts with external connections denied. Temporarily allow your administrator IP using the narrowest applicable CIDR. Keep the final allowlist in your installation's Blueprint to avoid overwriting it on sync.

Supply `TENANCY_ADMIN_DATABASE_URL` to your maintenance shell through a secret manager. Use the external Postgres URL with `?sslmode=verify-full` and no other query parameters. Never set this variable on the web service or Workflow.

```sh
npm ci --include=dev
node scripts/team.ts init
```

This explicit operation creates restricted roles, installs tenant schema 20 with forced row security and provisions the result and journal functions. It writes two new role URLs to the local, Git-ignored file `.data/team.env` with owner-only permissions. Never upload that file. Existing roles, schema or credentials stop initialization.

For the default local accounts, run once per member, including yourself. Choose the company name before you add the first person.

```sh
export TEAM_NAME="Example Company"
node scripts/team.ts add "Alex"
node scripts/team.ts add "Sam"
unset TENANCY_ADMIN_DATABASE_URL
```

Save the printed user and workspace IDs for account administration. Each run creates a new account even if the display name already exists. The command prints the path of a local file containing the member's random sign-in key. Deliver only that key to the intended person through a password manager. It is a reusable credential. Keep the plaintext files protected and remove them after secure handoff. The database stores a digest. There is no shared admin password, email service, or web signup.

If initialization or account creation fails, inspect the database and local files before taking further action. A command may have completed some steps. Do not retry an uncertain account creation or regenerate passwords for existing roles.

## 3. Connect the services

Set each service's additional environment variables in the Dashboard. Do not share the database owner URL between services.

| Service | Variable | Value |
| --- | --- | --- |
| Web | `DATABASE_URL` | Use the `bots_runtime` login from the generated file with the database's internal hostname and port. Use the internal connection settings provided by Render for that endpoint. |
| Workflow | `RESULT_DATABASE_URL` | The generated `bots_writer` external URL with `sslmode=verify-full` |
| Workflow | `RELAY_URL` | The actual HTTPS web origin, without a path or trailing slash |

Allow only the verified outbound IP ranges for the Workflow and any temporary administrator access on the database's external endpoint. Remove the administrator IP when finished. Do not open access to the internet. Release the Workflow explicitly and verify that its tasks register.

In the web service section of your copy's `render.yaml`, set `BOTS_SETUP` to `'false'` and change `healthCheckPath` to `/healthz` in the same revision. Keep execution disabled. Sync your Blueprint and deploy the web service. Confirm the new release responds successfully at `/healthz`.

Open the URL in two separate browser profiles, sign in with different keys and confirm the private workspaces are distinct. Share a test bot with the company. Confirm the second member sees the shared bot and cannot access the owner's private files or chats.

## 4. Enable tasks deliberately

Confirm the Workflow's model is available to your account, the worker can inspect credentials on the sandbox group, and the callback origin matches the web deployment. Run the Workflow's `verify-model-tools` diagnostic if you accept the cost of a model request. Inspect its result before enabling work.

Set `AGENT_CONFIGURED` and `EXECUTION_ENABLED` to `'true'` in the web service section, sync and deploy. Keep prewarming and routines off until you want that background activity. Start with one small task. Check the reply and persisted command output, record the sandbox ID, stop the sandbox and verify termination in Render. An ambiguous create, dispatch or command must be reconciled before another attempt.

The default uses Postgres file storage. Encrypted bot secrets, persistent OAuth credentials, project drives and optional connectors require additional configuration or provider access. The Blueprint does not provision OpenBao. Never supply model credentials or Render administration keys to a bot.

## Optional OIDC sign-in

Choose this mode **before provisioning members** if you already use an identity provider. Set `TEAM_KEYS` to `'false'` and set `OIDC_ISSUER` and `OIDC_CLIENT_ID` on the web service. Register the exact callback `https://<your-host>/api/auth/callback`. For confidential clients set `OIDC_CLIENT_SECRET` on the web service. The provider must advertise authorization code flow, S256 PKCE, RS256 and either `none` for a public client or `client_secret_basic` for a confidential client.

Use the maintenance shell with the administrator credential to enroll each verified issuer and subject. Use the IDs returned by the first command in the second.

```sh
node scripts/tenancy.ts provision --schema bots_private --issuer "$OIDC_ISSUER" --subject "$VERIFIED_SUBJECT" --name "Alex"
node scripts/tenancy.ts assign-company --schema bots_private --user-id "$USER_ID" --workspace-id "$WORKSPACE_ID" --company-id team --company-name "$TEAM_NAME"
```

Membership is explicit. Matching email domains do not create accounts. Changing the sign-in mode does not link existing accounts. Provider-specific onboarding, including Google Workspace automatic enrollment, is outside this pilot.

## Operations

To offboard a member, revoke collaboration first and then access to their personal workspace. Supply the administrator credential only in your maintenance shell.

```sh
node scripts/tenancy.ts revoke-company --schema bots_private --user-id "$USER_ID" --workspace-id "$WORKSPACE_ID"
node scripts/tenancy.ts revoke --schema bots_private --user-id "$USER_ID" --workspace-id "$WORKSPACE_ID"
```

Check active work and reconcile any remaining sandbox IDs. Sessions are held in memory and disappear on restart. A lost key requires operator intervention. Creating another account does not restore the old workspace.

Back up Postgres before upgrades. Drain active work, stop the coordinator before explicit tenant migrations and release compatible web and Workflow revisions separately. Preserve deployment ordering, the coordinator lock and the bridge secret. Restore into an isolated environment with execution disabled. Do not start a previous binary against an incompatible schema.

## Development and release

Run `npm run check` with Node 24 and PostgreSQL 15+ tools available. By default the tests use an isolated loopback database under `.data` on port 55439. Stop it with `npm run db:stop`. Validate the infrastructure with `render blueprints validate render.yaml`.

Local tests do not establish hosted readiness, real identity provider compatibility or billable sandbox cleanup. Verify those in a separate workspace before public release. Keep this repository private pending release, brand and license review. Third-party notices remain alongside the corresponding assets.
