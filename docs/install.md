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

## Render API key permissions

The web app and Workflow share **one Render API key**. Use a dedicated workspace because the key can manage other Workflows and sandboxes in that workspace.

1. Open [Create API key](https://dashboard.render.com/u/settings?add-api-key=) in **Account Settings → API Keys**. Name the key `Render Bots` and select the workspace where you’ll deploy.
2. Click **Clear all** on the new key and select the recommended permissions below. Under **Services**, set **Web and private services, static sites, background workers, and cron jobs** to **Read** for automatic environment detection. Leave **Environment variables and secret files** off.
3. Click **Generate API key** and save it in a password manager. Render shows the full key once.

| Render permission | Access | What it enables |
| --- | --- | --- |
| Services | Read | Read service configuration across the workspace. The Blueprint puts the web app and Workflow in the same environment, so setup can use the web app’s environment to generate the Workflow subject. |
| Workflows | Read & write | Find this installation’s Workflow and release new versions |
| Workflow secrets | Read & write | Verify the linked Workflow and save its settings and provider credentials |
| Run workflow tasks | Run | Start and cancel bot tasks |
| Sandbox lifecycle and snapshots | Read & write | Create, inspect and terminate bot sandboxes and manage groups |
| Sandbox execution and file transfer | Execute | Run commands and move files |
| Manage sandbox credentials | Write | Add, edit and delete bot credentials. You can leave this off if you don’t use that feature. |

**Already have a key for this installation?** Open [API Keys](https://dashboard.render.com/u/settings#api-keys), select the key’s [permissions](https://render.com/docs/api-keys) (for example, **Restricted**) and add **Services → Read**. Leave its other permissions unchanged. Click **Save changes** and reload **Team setup → Model providers**. No redeploy is needed. If you prefer to keep this permission off, paste the environment link during provider setup.

## 1. Deploy a private copy

[Deploy to Render](https://render.com/deploy-template/api/github/start?template_repo=render-bots) starts the GitHub copy flow. Choose a private repository you control. Alternatively, [create a copy on GitHub](https://github.com/render-examples/render-bots/generate), then select **New → Blueprint** in the Render Dashboard and connect your copy's [render.yaml](../render.yaml).

Use a workspace with access to Workflows and Sandboxes and no existing resources named `render-bots`, `render-bots-team`, `render-bots-db`, `render-bots-app` or `render-bots-tasks`. Use a new database. Leave private networking available between the Workflow and Postgres. [Network-isolated environments restrict Workflow connections](https://render.com/docs/workflows#faq).

Before applying, check that the plan **creates** a project, a database, a private service, a Workflow and a web service. Keep the names in the Blueprint. Automatic resource renaming can break the Workflow's database and writer references. Stop if the plan would adopt or modify existing resources.

Enter the [Render key](#render-api-key-permissions) once in **render-bots-tasks → `RENDER_API_KEY`** during Blueprint creation. Keep the key out of Git and chat. You’ll choose a model provider in the app after deployment.

> [!IMPORTANT]
> If a **Sync** page shows no input for the key, pause before applying. A link to a preplanned sync can skip the initial Dashboard form. For a fresh install use **New → Blueprint**, or supply the key when approving the plan through your deployment tool. If the Workflow already exists, [recover the partial install](#recover-a-partial-install).

The web service and Workflow share the key and its permissions. To use separate keys, replace just the web service’s `RENDER_API_KEY` entry in your copy of `render.yaml` with the following block. Render will prompt for the second key on a new install.

```yaml
- key: RENDER_API_KEY
  sync: false
```

The names in this guide are Blueprint defaults. If you rename a resource, update every matching Blueprint reference. The app uses the assigned web URL, private service address and Workflow slug.

Render may add a suffix to the requested Postgres database name. The Blueprint sets `BOTS_DATABASE_NAME` on both the web service and Workflow from the [allocated database name](https://render.com/docs/blueprint-spec). Keep this reference when customizing the Blueprint.

The Blueprint generates separate database credentials. Only the private service receives the database administrator URL. The web service uses the restricted runtime login. The Workflow uses a separate writer login over [Render's private network](https://render.com/docs/private-network). Leave external database access disabled. Keep the private service running for startup checks and invitations.

## 2. Create the owner account

![The owner enters the setup code and names, then chooses a model provider.](media/install.png)

1. Open **render-bots-team → Environment** in the Dashboard. Copy the generated `SETUP_CODE`. Treat it as an administrator credential.
2. Visit the HTTPS URL for **render-bots-app**. Enter the code and your name, then choose the [model provider](#4-connect-your-model-provider) for the installation. The app looks up the workspace using the linked Workflow. If the lookup fails, paste the ID starting with `tea-` from the top of **Workspace Settings** in Render. Enter a team name or choose **Skip team setup** to start on your own.
3. Save your personal sign-in key in a password manager. Select **Create team** or **Create account** to initialize Postgres, install schema 20, create the limited database roles and register your account as the owner.
4. If you skipped team setup, you’ll go straight to your personal Bot Hub. Open **Team setup** from the sidebar whenever you’re ready. Use **Edit team name** to change the default name, **My team**. Otherwise, **Team setup** opens automatically and you can invite people or select **Skip for now**.

Loading the site does not initialize anything. The setup code only works on a fresh installation. If setup is interrupted, try signing in with the saved key. Have an administrator inspect any partially created roles and schema before further action. Never reset an existing database to reopen setup.

The Blueprint checks `/setup-health` during both stages. The response includes `setup: true` while the wizard is available. The runtime reports success at `/healthz` only after it has acquired the coordinator lock, reconciled state and started the frontend.

## 3. Invite teammates

![Team invitations with a labeled pending link and a Revoke button.](media/invite.png)

In **Team setup → Teammates**, give the link a label and select **Create link**. Copy it immediately and send it privately. The label helps you identify a pending link. Anyone who receives it can redeem it once within seven days. The owner can revoke unused links from the same screen.

Each recipient opens their link, enters their name, saves a new personal key and selects **Accept invitation**. Opening a link alone does not consume it. A signed-in recipient can use another browser profile. The database stores digests of keys and pending links. Your teammates don't need Render Dashboard access or your provider credentials.

## 4. Connect your model provider

As the installation owner, select **Set up a model provider** below the chat box while replies are off, or open **Team setup → Model providers** from the sidebar. Once bot tasks are enabled, the sidebar entry becomes **Team settings**. You can also bookmark `/?setup=providers` on your Bot Hub. To change the default on a guided installation, turn off bot tasks, select a provider under **Team default** and confirm your choice. This saves the default in Postgres and keeps personal and per-bot overrides. Releasing the Workflow is a separate step. You can invite teammates while tasks stay off.

If the web service pins `MODEL_PROVIDER` or the installation predates guided setup, manage the default in Render. Update the private team service before the web app when upgrading.

### Workload identity for OpenAI and Anthropic

1. Open **Team setup → Model providers**. You need a Render Pro workspace or higher and access to your provider’s security settings. Copy the **Subject**, **Issuer URL** and **Audience** from the guide. If the app suggests the web service’s environment, check that the Workflow runs there too. To choose the environment yourself, open the linked Workflow in Render. From **Project → Overview**, select the Workflow in the resource list first. Click **← Environment** above the Workflow name in the left sidebar. Copy the full URL from the address bar and paste it into **Environment link**. The app extracts the ID and remembers it in this tab. The **Environment** option under **Manage** opens variables. Choose **Use the default environment** only for a Workflow outside a project. Avoid wildcard access. See [Render’s OIDC guide](https://render.com/docs/oidc).
2. In [OpenAI Security](https://platform.openai.com/settings/organization/security/workload-identity-provider), create a workload identity provider with the issuer and audience. Map your project service account by matching the `sub` claim to the complete **Subject** value. For Anthropic, ask an admin to create a Developer service account, add the issuer and paste **Subject** into the federation rule’s **Subject pattern** field in the [Claude Console](https://platform.claude.com/settings/workload-identity-federation).
3. Select **Continue to provider IDs**. For OpenAI, copy both IDs from [Workload Identity Providers](https://platform.openai.com/settings/organization/security/workload-identity-provider).
   - **Identity provider ID** — Copy **Provider ID** from your provider’s row.
   - **Service account user ID** — Click the provider name, then the mapping name. Click the ⓘ next to **Service account** and copy **User ID**. You can also select the service account in [People](https://platform.openai.com/settings/organization/people/members).
4. Select **Save IDs and release**. Render supplies the rotating token file and releases the linked Workflow at the app’s current revision. The page updates automatically while Render builds the Workflow and registers tasks. If updates pause, select **Check status**. Team tasks stay off.
5. When the Workflow is ready, select **Test connection**. This starts a short Workflow run that can incur compute charges. It checks token exchange without sending a model prompt or allocating a sandbox. If the provider rejects the mapping, compare the reported subject with the exact subject on the provider side. Check model access separately before enabling tasks.

### Using a key in the Render Dashboard

For Anthropic, Gemini or OpenRouter, open **Use an API key in Render**. Follow the link to the linked Workflow’s **Environment** page. Set the variables listed below and save them in Render. Return to the app and select **Release with existing settings**. **Test connection** checks model list access for Anthropic and Gemini or key metadata access for OpenRouter. OpenAI requires workload identity.

Provider API keys belong in Render. The app accepts provider IDs only. The web service still has a Render workspace key with permission to manage Workflow secrets. Restrict its scope and access to your installation.

The guided release sets the Workflow’s `MODEL_PROVIDER` to the saved team default. It sets `RENDER_WORKSPACE_ID` if missing and stops on a workspace mismatch. For a manual release, set those two variables yourself before releasing.

The web service forwards the submitted values to Render over HTTPS. It does not save them to the app database or return stored credentials to the browser. The app updates individual Workflow variables. If a save fails, some values may already have changed. Check **render-bots-tasks → Environment** in the Render Dashboard. If a release is uncertain or the web service restarted, check the Workflow’s release history before requesting another release. Progress tracking lasts for the current web process.

### Connect another provider

You can keep OpenAI as the team default and use Claude for individual bots. Each provider has its own credentials and model list.

1. Open **Team settings → Model providers** and click **Add** next to Anthropic. Leave **Team default** unchanged.
2. If the released Workflow already has Anthropic credentials, skip to the connection test. For a new API key, open the linked Workflow’s **Environment** in Render. Set `ANTHROPIC_AUTH_MODE=api-key` and `ANTHROPIC_API_KEY`. Keep `MODEL_PROVIDER`, the global auth mode and your OpenAI credentials unchanged. Save and release the Workflow in Render. For workload identity, turn off bot tasks before saving IDs and releasing from the app.
3. Return to the app and click **Connect Anthropic**. The app tests the credentials and saves the available models in one step. Expand the model count to see what your bots can choose. If you turned tasks off, re-enable them under **Bot tasks**.
4. Choose **Anthropic** and a Claude model in **Bot settings → AI model** for one bot, or **Settings → AI defaults** for your Hub. Other teammates keep their defaults.

Use **Refresh** beside a connected provider to check for new models. Gemini and OpenRouter still require qualified models in the shared tool catalog.

For manual setup, choose **Prefer the Render Dashboard?** and follow the instructions there. This also works for a Render key without permission to edit Workflow secrets or create versions. The automatic release path requires the standard GitHub Blueprint, the matching repository and build commands, and automatic Workflow deploys turned off. To change credentials later, first turn off tasks, then open **Model providers → Connection settings → Update connection settings** if connected.

The web service signs its HTTPS address for each run. The Workflow verifies that address before sending updates. New Blueprint installations need no `RELAY_URL`. Existing Workflow overrides (`RELAY_URL` or `PUBLIC_URL`) still take precedence. Keep them during upgrades until both services are updated and previous runs have finished. The [manual setup](../MANUAL.md) still requires a callback address.

| `MODEL_PROVIDER` | Workflow credentials | Model override | Requirements |
| --- | --- | --- | --- |
| `openai` | `OPENAI_IDENTITY_PROVIDER_ID`, `OPENAI_SERVICE_ACCOUNT_ID` | `OPENAI_MODEL` | Workload identity only. Set up trust for the Workflow service account. |
| `anthropic` | `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_MODE=api-key`, or workload identity | `ANTHROPIC_MODEL` | For workload identity use the federation settings below. |
| `gemini` | `GEMINI_API_KEY` | `GEMINI_MODEL` | Requires a qualified model in the shared tool catalog. |
| `openrouter` | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` | Requires a qualified model and upstream route. Use an explicit `publisher/model` ID. |

For Anthropic workload identity, use `ANTHROPIC_AUTH_MODE=workload-identity`, `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_SERVICE_ACCOUNT_ID` and `ANTHROPIC_WORKSPACE_ID`. The app sets the auth mode for you. Remove federation settings in the Dashboard before switching to an API key. For multiple providers use provider-specific modes such as `ANTHROPIC_AUTH_MODE` and configure each provider on the Workflow.

**Test connection** asks the Workflow to list models using the connected account. Only model IDs return to the app. A listing does not guarantee billing access or support for every tool. OpenAI and Anthropic show text model candidates. Gemini and OpenRouter also require matching shared tool evidence.

The picker shows up to 12 general-purpose models per provider. It filters known specialist names, groups dated snapshots with their aliases and uses provider creation dates where available. For Gemini, it uses version order as an approximation. A shorter list does not change saved defaults or bot overrides.

If the list is unavailable, enter the model ID from your provider in **Bot tasks**. The app saves the selected ID and available choices when you enable tasks. Members can override the default in **Settings → AI defaults** or on individual bots.

Open **Team settings → Model providers** and click **Refresh** next to the provider. This starts one short Workflow run. Guided installations save the verified list across restarts. Expand the model count to review the same shortlist shown in Bot settings. The team default and running tasks stay unchanged. Older installations need an updated Workflow release for discovery.

### Shared tools for Gemini and OpenRouter

These providers require `MODEL_TOOL_PROFILE=shared-v1` and a current `MODEL_CATALOG_FILE` on the web service. Supply `BRAVE_SEARCH_API_KEY` on the web service for shared search. The catalog applies to all models in shared mode. The repository does not ship live qualification evidence.

Build the catalog with `npm run models:catalog -- manifest.json catalog.json` using [reviewed evidence](../src/providers/qualification.ts) for the exact provider, model, intensity and upstream route. Include live results for model tools, media replay, search, computer and coding, plus integration results for recovery and isolation. Refresh evidence within 30 days. A provider key alone cannot enable an unqualified model.

## 5. Enable tasks

A ready release confirms task registration. Verify your provider and the Workflow’s access to sandbox group credentials separately. For an optional provider check, run `verify-model-tools` with no arguments on `render-bots-tasks` in the Render Dashboard and look for `ok: true`. To check Claude Sonnet 5.5 computer tools even when another provider is the default, pass `["claude-sonnet-5-5"]` as the input to the same task. Either check makes a billable model request.

For a separate Claude Sonnet 5.5 keyboard check, run `diagnose-computer-protocol` with `["desktop-input"]`. This makes one billable model request for a simulated browser address bar. The result reports whether the model requested a URL paste followed by a separate Return keypress. The check starts no sandbox and executes no desktop actions.

After authentication succeeds, select **Continue to bot tasks**. You can also open **Team setup → Bot tasks** directly. Choose your **Team default model**. Confirm that you verified the Workflow and accept usage charges. Select **Enable bot tasks**. This changes access for everyone on the team immediately and saves your choice in Postgres. No Blueprint edit or redeploy is needed. The app checks that the default model is eligible. It does not test provider credentials or start a run.

![The owner checks the usage confirmation and selects Enable bot tasks.](media/enable-tasks.png)

Select **Open Personal** to try a message. For an empty chat, the app prepares a sample message for you to review and send. Use **Invite teammates** to create invitation links when you’re ready.

To turn tasks off, finish or cancel outstanding work and stop active sandboxes. Open **Bot task settings** and select **Turn off bot tasks**. This setting does not stop charges for provisioned services.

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

**Already claimed the installation on an earlier version?** Keep the existing `RENDER_WORKSPACE_ID` and `MODEL_PROVIDER` on both services. The guided wizard records these choices only for new owner accounts. Update the private service before deploying the web service.

**Upgrading from two Render keys?** The new Blueprint takes the web service’s key from the Workflow. Before syncing, either keep your existing web `RENDER_API_KEY` entry to retain separate keys or verify the Workflow key has the permissions [listed above](#render-api-key-permissions). Retire the old web key only after checking that no other service uses it and the new deployment works.

1. Record the current web, team service and Workflow revisions. Review the changes in your own repository, including database migrations, credentials and any changes to the sandbox image contract. Back up Postgres and verify a restore in isolation.
2. Finish or cancel active work, stop bot sandboxes and turn off tasks in **Team setup → Bot tasks**. Check the Dashboard for runs whose status is uncertain. Plan for a brief web interruption and fresh sign-ins.
3. Automatic deploys are off in the supplied Blueprint. Review any Blueprint sync before approving it. Preserve the deployment disk, database, generated credentials and single coordinator. For schema changes, stop the coordinator and follow that release's migration instructions before starting incompatible code.
4. Deploy the private team service and web app from the selected revision. Wait for `/healthz`, sign in and release the matching Workflow from **Team setup**. Verify provider access, enable tasks and run a small test before inviting more people. Check that the sandbox terminates when stopped.
5. If verification fails, pause tasks and inspect the failing service. Restore previous revisions only when compatible with the database and Workflow contracts. Test recovery against an isolated copy before restoring production.

### Recover a partial install

If **Create web service** fails with `environment variable not found` and **render-bots-tasks** already exists, keep the current Blueprint, database and private service.

1. Open **render-bots-tasks → Environment** in the Render Dashboard. Check that `RENDER_API_KEY` is set. Add the [workspace key](#render-api-key-permissions) if missing and save. [Render only prompts for manual inputs when creating a resource](https://render.com/docs/blueprint-spec).
2. Check the revision you’re syncing. The guided Blueprint needs only the key. If you’re staying on an older revision that still references `RENDER_WORKSPACE_ID` and `MODEL_PROVIDER`, set both on the Workflow now. Use the ID from **Workspace Settings** and one of `anthropic`, `openai`, `gemini` or `openrouter`.
3. Review a new sync plan for the **same Blueprint**. Confirm it keeps the existing resources and creates the missing web service. If switching to guided setup, deploy the matching private service revision before claiming the owner account.

### Troubleshooting

| Symptom | First check |
| --- | --- |
| The plan says the Workflow depends on a missing database or private service | Check for automatic suffixes. Plan again with the original names in an empty workspace. Confirm all five actions are creates before applying. |
| Setup loads but `/healthz` fails | Before the owner claims the installation, check `/setup-health`. After the claim, inspect the private service and web logs for database role, migration or ownership errors. |
| Workspace detection or Workflow release fails | Check the [key permissions](#render-api-key-permissions), especially Workflows and Workflow secrets. Confirm the Workflow slug, repository, build commands and shared bridge secret match the Blueprint. Keep automatic Workflow deploys off. |
| A run cannot persist results | Check same-region private networking, `RESULT_PRIVATE_HOST` and writer provisioning. Keep the database closed to public traffic. |
| Desktop startup fails after upgrading a custom image | Rebuild the image with the new runtime and CLI pins. Replace any snapshot based on the old image before running more tasks. |

### Remove a test installation

Stop active work and check sandbox termination in Render. Export data you need to keep. In the Dashboard, identify resources by their project and IDs, then remove only the test installation's Workflow, web service and disk, private service and database. Check for remaining billable resources and revoke dedicated test credentials. Removing the GitHub repository alone leaves infrastructure running.

## Development and release

Run `npm run check` with Node 24 and PostgreSQL 15+ tools available. By default the tests use an isolated loopback database under `.data` on port 55439. Stop it with `npm run db:stop`. Validate the infrastructure with `render blueprints validate render.yaml`.

To measure idle database work, point `TEST_DATABASE_URL` at a disposable loopback Postgres database and run `node scripts/benchmark-idle.ts 24 96`. The benchmark creates synthetic workspaces and counts coordinator commits for 30 seconds after warmup at each size.

Local tests do not establish hosted readiness, real identity provider compatibility or billable sandbox cleanup. Verify these in a separate workspace before rolling out an upgrade to your team.
