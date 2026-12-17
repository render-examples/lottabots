# Install Render Bots on Render

[← Back to Render Bots](../README.md)

For a new installation, use the Render Dashboard and the browser wizard. No terminal, shared login server or Google OAuth app is required. Each team runs its own services. Tasks stay disabled until you configure the Workflow and enable execution.

## What runs in your account

The default Blueprint costs about **$55.75 per month** in fixed resources if left running for a full month. The estimate uses [Render list prices](https://render.com/pricing) checked on December 17, 2026. Confirm your workspace's current prices before applying the plan.

| Resource in Oregon | Monthly estimate |
| --- | ---: |
| Web app, 1 CPU and 2 GB RAM | $25.00 |
| Private team service, Starter | $7.00 |
| Deployment disk, 1 GB × $0.25 | $0.25 |
| Postgres 18, 0.5 CPU and 1 GB RAM | $19.00 |
| Postgres storage, 15 GB × $0.30 | $4.50 |
| **Fixed resources** | **$55.75** |

Add your workspace plan, applicable bandwidth, build and storage usage, Workflow runs, sandboxes and model calls. The app has no team-wide spending cap. Disabling execution stops new tasks while fixed resources continue to incur charges.

## 1. Deploy a private copy

[Deploy to Render](https://render.com/deploy-template/api/github/start?template_repo=render-bots) starts the GitHub copy flow. Choose a private repository you control. Alternatively, [create a copy on GitHub](https://github.com/render-examples/render-bots/generate), then select **New → Blueprint** in the Render Dashboard and connect your copy's [render.yaml](../render.yaml).

Use a workspace with access to Workflows and Sandboxes and no existing resources named `render-bots`, `render-bots-team`, `render-bots-db`, `render-bots-app` or `render-bots-tasks`. Use a new database. Leave private networking available between the Workflow and Postgres. [Network-isolated environments restrict Workflow connections](https://render.com/docs/workflows#faq).

Before applying, check that the plan **creates** a project, a database, a private service, a Workflow and a web service. Keep the names in the Blueprint. Automatic resource renaming can break the Workflow's database and writer references. Stop if the plan would adopt or modify existing resources. Enter these three values on **render-bots-tasks**. The web service reads them from the Workflow.

| Input | What to enter |
| --- | --- |
| `RENDER_WORKSPACE_ID` | ID of the Render workspace where you’re deploying |
| `RENDER_API_KEY` | One [Render API key](https://render.com/docs/api-keys) scoped to that workspace |
| `MODEL_PROVIDER` | `openai`, `anthropic`, `gemini` or `openrouter`. Check the requirements below before choosing. |

For in-app setup and bot tasks, grant **Read & write** for Workflows, Workflow secrets and Sandbox lifecycle and snapshots, **Run** for Workflow tasks, and **Execute** for sandbox execution and file transfer. Add **Manage sandbox credentials** only if you use that feature. Enter your model provider credentials later in **Team setup → Bot tasks**.

The web service and Workflow share the key and its permissions. To use separate keys, replace just the web service’s `RENDER_API_KEY` entry in your copy of `render.yaml` with the following block. Render will prompt for the second key on a new install.

```yaml
- key: RENDER_API_KEY
  sync: false
```

The Blueprint generates separate database credentials. Only the private service receives the database administrator URL. The web service uses the restricted runtime login. The Workflow uses a separate writer login over [Render's private network](https://render.com/docs/private-network). Leave external database access disabled. Keep the private service running for startup checks and invitations.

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

For manual setup, choose **Prefer the Render Dashboard?** and follow the instructions there. This also works for a Render key without permission to edit Workflow secrets or create versions. The automatic release path requires the standard GitHub Blueprint, the matching repository and build commands, and automatic Workflow deploys turned off. To change credentials later, first turn off tasks, then select **Update credentials or release again** if shown.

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

Check active work and reconcile any remaining sandbox IDs. Sessions are held in memory and disappear on restart.

### Lost or exposed sign-in keys

There is no self-service key reset. The database stores a digest, so an operator cannot retrieve the original key.

- **Member** — Check your password manager first. If the key is lost or exposed, have the operator revoke access using the steps above. The owner can invite you again. The new key opens a separate workspace. Preserve the old data if you need to recover it.
- **Owner** — Preserve any trusted signed-in session and contact the deployment operator. Back up the database before maintenance. A teammate invitation cannot transfer ownership. The setup code cannot reclaim an existing installation. Avoid resetting the database or deleting the sole owner to regain access.

### Upgrade an installation

**Upgrading from two Render keys?** The new Blueprint takes the web service’s key from the Workflow. Before syncing, either keep your existing web `RENDER_API_KEY` entry to retain separate keys or verify the Workflow key has the permissions [listed above](#1-deploy-a-private-copy). Retire the old web key only after checking that no other service uses it and the new deployment works.

1. Record the current web, team service and Workflow revisions. Review the changes in your own repository, including database migrations, credentials and any changes to the sandbox image contract. Back up Postgres and verify a restore in isolation.
2. Finish or cancel active work, stop bot sandboxes and turn off tasks in **Team setup → Bot tasks**. Check the Dashboard for runs whose status is uncertain. Plan for a brief web interruption and fresh sign-ins.
3. Automatic deploys are off in the supplied Blueprint. Review any Blueprint sync before approving it. Preserve the deployment disk, database, generated credentials and single coordinator. For schema changes, stop the coordinator and follow that release's migration instructions before starting incompatible code.
4. Deploy the private team service and web app from the selected revision. Wait for `/healthz`, sign in and release the matching Workflow from **Team setup**. Verify provider access, enable tasks and run a small test before inviting more people. Check that the sandbox terminates when stopped.
5. If verification fails, pause tasks and inspect the failing service. Restore previous revisions only when compatible with the database and Workflow contracts. Test recovery against an isolated copy before restoring production.

### Troubleshooting

| Symptom | First check |
| --- | --- |
| The plan says the Workflow depends on a missing database or private service | Check for automatic suffixes. Plan again with the original names in an empty workspace. Confirm all five actions are creates before applying. |
| Setup loads but `/healthz` fails | Before the owner claims the installation, check `/setup-health`. After the claim, inspect the private service and web logs for database role, migration or ownership errors. |
| Workflow release is unavailable | Check that the repository, Workflow name and build commands match the Blueprint, automatic deploys are off and the web key has permission to manage this Workflow. Use the Dashboard fallback if needed. |
| A run cannot persist results | Check same-region private networking, `RESULT_PRIVATE_HOST` and writer provisioning. Keep the database closed to public traffic. |
| Desktop startup fails after upgrading a custom image | Rebuild the image with the new runtime and CLI pins. Replace any snapshot based on the old image before running more tasks. |

### Remove a test installation

Stop active work and check sandbox termination in Render. Export data you need to keep. In the Dashboard, identify resources by their project and IDs, then remove only the test installation's Workflow, web service and disk, private service and database. Check for remaining billable resources and revoke dedicated test credentials. Removing the GitHub repository alone leaves infrastructure running.

## Development and release

Run `npm run check` with Node 24 and PostgreSQL 15+ tools available. By default the tests use an isolated loopback database under `.data` on port 55439. Stop it with `npm run db:stop`. Validate the infrastructure with `render blueprints validate render.yaml`.

To measure idle database work, point `TEST_DATABASE_URL` at a disposable loopback Postgres database and run `node scripts/benchmark-idle.ts 24 96`. The benchmark creates synthetic workspaces and counts coordinator commits for 30 seconds after warmup at each size.

Local tests do not establish hosted readiness, real identity provider compatibility or billable sandbox cleanup. Verify these in a separate workspace before rolling out an upgrade to your team.
