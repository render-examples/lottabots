# Install Render Bots on Render

[← Back to Render Bots](../README.md)

For a new installation, use the Render Dashboard and the browser wizard. No terminal, shared login server or Google OAuth app is required. Each team runs its own services. Tasks stay disabled until you configure the Workflow and enable execution.

## What runs in your account

| Component | Purpose | When it costs money |
| --- | --- | --- |
| Node 24 web service, 1 CPU and 2 GB RAM | Serves the UI, checks membership and coordinates tasks | While provisioned |
| Starter private service | Verifies the setup code, provisions the database and manages invitations | While provisioned |
| 1 GB deployment disk | Keeps web deployments sequential | While allocated |
| Postgres 18, 0.5 CPU, 1 GB RAM and 15 GB storage | Stores accounts, files, chat and durable task results | While provisioned |
| Render Workflow | Runs the agent and communicates with the model | During runs |
| Render Sandboxes | Give each bot an isolated computer | According to sandbox usage |
| OpenAI, Anthropic, Gemini or OpenRouter | Your chosen models | According to your provider usage |

Review [Render pricing](https://render.com/pricing) and your model account limits before deployment. Disabling execution does not stop charges for provisioned resources. There is no organization-wide spending cap in this build. The template targets one workspace in Oregon.

## 1. Deploy a private copy

Create a private copy of this repository. In the Render Dashboard, create a Blueprint from your copy's [render.yaml](../render.yaml). Use a new database for each installation. Keep credentials out of Git.

| Service | Input at creation | Purpose |
| --- | --- | --- |
| Web | `RENDER_API_KEY` | Read and start Workflow runs, inspect sandboxes and perform cleanup. In-app setup also needs permission to list Workflows, read and edit Workflow environment variables, and create and read Workflow versions. |
| Workflow | `RENDER_WORKSPACE_ID` | Workspace that owns the installation and its sandboxes |
| Workflow | `RENDER_API_KEY` | Separate workspace-scoped key for sandbox lifecycle, group and credential inspection, file transfers and execution |
| Workflow | `MODEL_PROVIDER` | Enter `openai`, `anthropic`, `gemini` or `openrouter`. Check the requirements below before choosing. |

The Blueprint generates separate service credentials. Only the private service receives the database administrator URL. The web service uses the restricted runtime login. The Workflow uses a separate writer login over [Render's private network](https://render.com/docs/private-network). Leave external database access disabled. Keep the private service running for startup checks and invitations.

## 2. Create the owner account

![Setup asks for a one-time code, a team name and an owner name.](media/install.png)

1. Open **render-bots-team → Environment** in the Dashboard. Copy the generated `SETUP_CODE`. Treat it as an administrator credential.
2. Visit the HTTPS URL for **render-bots-app**. Enter the code and your name. Enter a team name or choose **Skip team setup** to start on your own.
3. Save your personal sign-in key in a password manager. Select **Create team** or **Create account** to initialize Postgres, install schema 20, create the limited database roles and register your account as the owner.
4. If you skipped team setup, you’ll go straight to your personal Bot Hub. Open **Team setup** from the sidebar whenever you’re ready. Use **Edit team name** to change the default name, **My team**. Otherwise, **Team setup** opens automatically and you can invite people or select **Skip for now**.

Loading the site does not initialize anything. The setup code only works on a fresh installation. If setup is interrupted, try signing in with the saved key. Have an administrator inspect any partially created roles and schema before further action. Never reset an existing database to reopen setup.

The Blueprint checks `/setup-health` during both stages. The response includes `setup: true` while the wizard is available. The runtime reports success at `/healthz` only after it has acquired the coordinator lock, reconciled state and started the frontend.

## 3. Invite teammates

![Team invitations with a labeled pending link and a Revoke button.](media/invite.png)

In **Team setup → Teammates**, give the link a label and select **Create link**. Copy it immediately and send it privately. The label helps you identify a pending link. Anyone who receives it can redeem it once within seven days. The owner can revoke unused links from the same screen.

Each recipient opens their link, enters their name, saves a new personal key and selects **Accept invitation**. Opening a link alone does not consume it. A signed-in recipient can use another browser profile. The database stores digests of keys and pending links. Your teammates don't need Render Dashboard access or your provider credentials.

## 4. Connect your model provider

As the installation owner, open **Team setup → Bot tasks** in your deployed app. You can skip this step and invite teammates while tasks are off.

1. Choose how to authenticate with the provider selected in the Blueprint. For workload identity, [configure trust with the provider](https://render.com/docs/oidc) first. Render supplies the identity token file automatically.
2. Enter the requested IDs or API key. Select **Save and release Workflow**. To keep the current settings instead, choose **Use existing Workflow credentials** and select **Release Workflow**.
3. Wait for **Workflow ready**. The app releases `render-bots-tasks` at the commit running on the web service. You can close the page and return to it while Render builds and registers tasks. This does not start a bot or turn on team access.

![The owner sets up OpenAI workload identity and releases the Workflow.](media/release-workflow.png)

The web service forwards the submitted values to Render over HTTPS. It does not save them to the app database or return stored credentials to the browser. The app updates individual Workflow variables. If a save fails, some values may already have changed. Check **render-bots-tasks → Environment** in the Render Dashboard. If a release is uncertain or the web service restarted, check the Workflow’s release history before requesting another release. Progress tracking lasts for the current web process.

For manual setup, choose **Prefer the Render Dashboard?** and follow the instructions there. This also works for a restricted web API key. The automatic release path requires the standard GitHub Blueprint, the matching repository and build commands, and automatic Workflow deploys turned off. To change credentials later, first turn off tasks, then select **Update credentials or release again** if shown.

The web service signs its HTTPS address for each run. The Workflow verifies that address before sending updates. New Blueprint installations need no `RELAY_URL`. Existing Workflow overrides (`RELAY_URL` or `PUBLIC_URL`) still take precedence. Keep them during upgrades until both services are updated and previous runs have finished. The [manual setup](../MANUAL.md) still requires a callback address.

| `MODEL_PROVIDER` | Workflow credentials | Model override | Requirements |
| --- | --- | --- | --- |
| `openai` | `OPENAI_IDENTITY_PROVIDER_ID`, `OPENAI_SERVICE_ACCOUNT_ID` | `OPENAI_MODEL` | Workload identity only. Set up trust for the Workflow service account. |
| `anthropic` | `ANTHROPIC_API_KEY` and `MODEL_AUTH_MODE=api-key`, or workload identity | `ANTHROPIC_MODEL` | For workload identity use the federation settings below. |
| `gemini` | `GEMINI_API_KEY` | `GEMINI_MODEL` | Requires a qualified model in the shared tool catalog. |
| `openrouter` | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` | Requires a qualified model and upstream route. Use an explicit `publisher/model` ID. |

For Anthropic workload identity, use `MODEL_AUTH_MODE=workload-identity`, `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_SERVICE_ACCOUNT_ID` and `ANTHROPIC_WORKSPACE_ID`. The app sets the auth mode for you. Remove federation settings in the Dashboard before switching to an API key. For multiple providers use provider-specific modes such as `ANTHROPIC_AUTH_MODE` and configure each provider on the Workflow.

The web service inherits the default provider from the Workflow. If overriding a [default model ID](../shared/contracts/model-settings.ts), set the same model ID on both services. Check availability with your provider. Members can choose from eligible models in **Settings → AI defaults**.

### Shared tools for Gemini and OpenRouter

These providers require `MODEL_TOOL_PROFILE=shared-v1` and a current `MODEL_CATALOG_FILE` on the web service. Supply `BRAVE_SEARCH_API_KEY` on the web service for shared search. The catalog applies to all models in shared mode. The repository does not ship live qualification evidence.

Build the catalog with `npm run models:catalog -- manifest.json catalog.json` using [reviewed evidence](../src/providers/qualification.ts) for the exact provider, model, intensity and upstream route. Include live results for model tools, media replay, search, computer and coding, plus integration results for recovery and isolation. Refresh evidence within 30 days. A provider key alone cannot enable an unqualified model.

## 5. Enable tasks

A ready release confirms task registration. Verify your provider and the Workflow’s access to sandbox group credentials separately. For an optional provider check, run `verify-model-tools` with no arguments on `render-bots-tasks` in the Render Dashboard and look for `ok: true`. To check Claude Sonnet 5.5 computer tools even when another provider is the default, pass `["claude-sonnet-5-5"]` as the input to the same task. Either check makes a billable model request.

For a separate Claude Sonnet 5.5 keyboard check, run `diagnose-computer-protocol` with `["desktop-input"]`. This makes one billable model request for a simulated browser address bar. The result reports whether the model requested a URL paste followed by a separate Return keypress. The check starts no sandbox and executes no desktop actions.

In **Team setup → Bot tasks**, confirm that you verified the Workflow and accept usage charges. Select **Enable bot tasks**. This changes access for everyone on the team immediately and saves your choice in Postgres. No Blueprint edit or redeploy is needed. The app checks that the default model is eligible. It does not test provider credentials or start a run.

![The owner checks the usage confirmation and selects Enable bot tasks.](media/enable-tasks.png)

To turn tasks off, finish or cancel outstanding work and stop active sandboxes. Select **Turn off bot tasks** on the same page. This setting does not stop charges for provisioned services.

The supplied Blueprint uses `EXECUTION_ENABLED=owner` on the web service. New installations start with tasks off. Older copies with fixed environment settings need the updated private service and web app, plus a one-time sync of the new Blueprint to use owner controls. Keep one coordinator, the deployment disk and the separate bridge secret. Prewarming and routines start disabled. Start with one small task. Check the reply and persisted command output, record the sandbox ID, stop the sandbox and verify termination in Render. Reconcile ambiguous creates, dispatches and commands before another attempt.

The default uses Postgres file storage. Encrypted bot secrets, persistent OAuth credentials, project drives and optional connectors require additional configuration or provider access. The Blueprint does not provision OpenBao. Never supply model credentials or Render administration keys to a bot.

## Optional OIDC or manual installation

The browser wizard and invitation links use personal keys. OIDC is a separate, administrator-provisioned mode. For OIDC or an existing manually provisioned team, use the [manual installation guide](../MANUAL.md) before deploying. Changing sign-in modes does not link existing accounts.

## Operations

The coordinator wakes on committed changes and scheduled deadlines. It also checks one idle workspace every five seconds in rotation to catch missed signals. Postgres membership notifications trigger fresh access checks. No separate message broker is required.

If you put a proxy in front of the app, allow unbuffered server-sent events on `/api/bots/<id>/progress`. Open tabs use this stream to refresh conversations, team access and task settings. They reconcile with the server on reconnect.

To offboard a member, revoke collaboration first and then access to their personal workspace. Use a trusted maintenance shell with `TENANCY_ADMIN_DATABASE_URL` set. Use the member’s `user.id` and `workspaceId` from their signed-in `/api/auth/session` response or the corresponding rows in `tenant_users` and `tenant_workspaces`. For external maintenance, restrict the database allowlist to the operator IP, use `sslmode=verify-full` and remove access when finished.

```sh
node scripts/tenancy.ts revoke-company --schema bots_private --user-id "$USER_ID" --workspace-id "$WORKSPACE_ID"
node scripts/tenancy.ts revoke --schema bots_private --user-id "$USER_ID" --workspace-id "$WORKSPACE_ID"
```

Check active work and reconcile any remaining sandbox IDs. Sessions are held in memory and disappear on restart. A lost key requires operator intervention. Creating another account does not restore the old workspace.

Back up Postgres before upgrades. Drain active work, stop the coordinator before explicit tenant migrations and release compatible web and Workflow revisions separately. Preserve deployment ordering, the coordinator lock and the bridge secret. Restore into an isolated environment with execution disabled. Do not start a previous binary against an incompatible schema.

## Development and release

Run `npm run check` with Node 24 and PostgreSQL 15+ tools available. By default the tests use an isolated loopback database under `.data` on port 55439. Stop it with `npm run db:stop`. Validate the infrastructure with `render blueprints validate render.yaml`.

To measure idle database work, point `TEST_DATABASE_URL` at a disposable loopback Postgres database and run `node scripts/benchmark-idle.ts 24 96`. The benchmark creates synthetic workspaces and counts coordinator commits for 30 seconds after warmup at each size.

Local tests do not establish hosted readiness, real identity provider compatibility or billable sandbox cleanup. Verify those in a separate workspace before public release. Keep this repository private pending release, brand and license review. Third-party notices remain alongside the corresponding assets.
