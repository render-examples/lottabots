<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/lottabots.png">
    <img src="docs/media/lottabots.svg" alt="LottaBots" width="100%">
  </picture>
</h1>

<p align="center">
  <a href="https://render.com/deploy-template/api/github/start?template_repo=lottabots"><img src="https://render.com/images/deploy-to-render-button.svg" alt="Deploy to Render" align="middle"></a>
  &nbsp; &nbsp;
  <a href="#ai-setup-prompt">AI setup prompt</a>
</p>

**Self-host an AI workspace for your team on Render.**

Everyone on your team gets a private Bot Hub. Create bots with their own instructions, choose which tools they can use and share individual bots with teammates. Each bot has [its own computer](https://render.com/docs/sandboxes) where it can browse the web, run code and work with files.

Bring your own models from OpenAI, Anthropic, Gemini and OpenRouter. Set a team default or choose a different model for each bot.

[Setup steps](#deploy-on-render) · [Take a tour](#take-a-tour) · [Model providers](#choose-a-model-provider) · [Installation guide](docs/install.md)

![A conversation in Personal, with Team settings in the sidebar and the bot’s model and activity on the right.](docs/media/workspace.png)

## Deploy on Render

You’ll need a GitHub account, a Render workspace with Workflows and Sandboxes, and access to a model provider.

In Oregon, the default Blueprint costs about [**$63 per month**](docs/install.md#what-runs-in-your-account) for fixed resources. That estimate excludes usage charges, model calls and any workspace subscription.

1. **[Create a Render API key](docs/install.md#render-api-key-permissions)** for your workspace. Include **Services → Read** so LottaBots can find your Render environment.
2. **[Deploy the GitHub template](https://render.com/deploy-template/api/github/start?template_repo=lottabots).** Enter the key once as `RENDER_API_KEY` on `lottabots-tasks`. If the field is missing, [start from New → Blueprint](docs/install.md#1-deploy-the-github-template) before syncing.
3. **[Create your owner account](docs/install.md#2-create-the-owner-account).** In Render, copy `SETUP_CODE` from **lottabots-team → Environment**. Open **lottabots-app** and enter the code and your name. If you’re starting solo, choose **Skip team setup**. Save your personal sign-in key in a password manager.
4. **[Connect a model provider](#choose-a-model-provider).** Provider setup opens when you create a team. If you skipped that step, open **Team settings → Model providers** in the Bot Hub sidebar.
5. **Choose the team’s default model.** Review the costs. Selecting **Finish setup** lets anyone on the team run bots and incur charges.

Open your starter bot, review the draft message and send it to check that the bot replies.

<details>
<summary>Preview the setup screens</summary>

Choose your first provider. You can add others later.

![Team settings shows four provider choices and Skip for now.](docs/media/install.png)

For an Anthropic API key, choose **Anthropic → Use an API key in Render**. Save `ANTHROPIC_API_KEY` under **lottabots-tasks → Environment** in Render. Back in LottaBots, select **Release and check connection**. LottaBots sets the authentication mode, releases the Workflow and checks access.

![Connect Anthropic with a link to the Workflow environment and a Release and check connection button.](docs/media/anthropic-api-key.png)

Select the model your bots will use by default.

![Team default selection with Finish setup and Do this later.](docs/media/enable-tasks.png)

</details>

[Full installation guide](docs/install.md) · [Use your own identity provider for sign-in](MANUAL.md) · [Stop charges](docs/install.md#remove-a-test-installation)

### AI setup prompt

Paste this into Codex, Claude Code or Cursor to walk through setup on Render.

```text
Deploy LottaBots to my Render workspace using this GitHub template
https://github.com/render-examples/lottabots

Read docs/install.md and render.yaml first. Validate the Blueprint
and explain the estimated monthly cost and usage charges. Ask me
before provisioning resources.

Guide me through entering secrets directly in Render and LottaBots.
Never ask me to paste keys or setup codes into chat.

Help me create my owner account, connect my preferred model provider,
choose the team default, and verify that my first bot replies.
```

## Choose a model provider

| Provider | How to connect |
| --- | --- |
| OpenAI | [Link a project service account](docs/install.md#workload-identity-for-openai-and-anthropic) with workload identity. |
| Anthropic | Use [workload identity](docs/install.md#workload-identity-for-openai-and-anthropic) or [set an API key in Render](docs/install.md#using-a-key-in-the-render-dashboard). |
| Gemini | [Save a team key](docs/install.md#shared-tools-for-gemini-and-openrouter) and test a model. |
| OpenRouter | [Save a team key](docs/install.md#shared-tools-for-gemini-and-openrouter) and test a model. Bots use the provider route that passed. |

For Gemini and OpenRouter, your browser encrypts the team key before sending it to LottaBots. The app decrypts it in memory and saves it in a [private vault](docs/install.md#private-vault). Teammates can use the provider without seeing the key.

Under **Team settings → Model providers**, use **Add provider** to connect a new provider or **View models** to see what’s available. **Refresh** updates the list without changing the team default.

![Gemini is the team default. OpenRouter is also connected and its model list is expanded.](docs/media/providers.png)

For Gemini and OpenRouter, **Test and connect** can send up to three billable requests. If a model shows **Verified**, select **Connect** to [reuse the recent test](docs/install.md#reuse-a-model-test) without sending another prompt. You can choose any **Connected** model in Bot settings.

## Take a tour

The [interactive tour](docs/tour.html#setup) walks you through setup and sharing your first bot. To try it offline, open `docs/tour.html` in your browser from a local copy of the repo.

Once you’ve [enabled replies](docs/install.md#5-enable-tasks), ask **Personal** to draft a release note from your engineering notes. If you do this every week, save the instructions in a bot your teammates can use.

<details>
<summary>1. Build a release editor</summary>

Choose **New bot → Public Comms**, name your bot **Release editor** and try these instructions.

> Turn engineering notes into a short update for customers. Lead with the change they’ll notice first. Keep exact product names and flag any claim that needs confirmation.
>
> Always show me a draft before publishing.

![The new bot form with the Release editor name and instructions filled in.](docs/media/build.png)

</details>

<details>
<summary>2. Choose a model for the editor</summary>

Open **Configure model and tools → AI model**. Leave **Use hub default** selected or pick a provider and model just for Release editor.

![The AI model tab for a new bot shows separate provider and model choices.](docs/media/models.png)

</details>

<details>
<summary>3. Set tools and permissions</summary>

If the editor needs to read a changelog, enable **Work with files** under **Tools &amp; access**. Leave browser access and shell commands off unless the task needs them. In **Permissions**, choose which actions require your approval. Select **Create bot**.

![File access is enabled. Document tools, browsing, computer use and commands are unchecked.](docs/media/tools.png)

</details>

<details>
<summary>4. Invite a teammate and share the bot</summary>

Open **Team settings → Teammates** and select **Invite teammate**. Label the link and choose **Create link**. Copy it right away and send it privately. Anyone with the link can join. It expires after one use or seven days.

![Team invitations showing a pending invitation and the option to revoke it.](docs/media/invite.png)

Your teammate chooses a display name, saves a personal sign-in key and gets a private Bot Hub. To share Release editor with them, open **Bot settings → Access &amp; collaboration**. As the bot owner, you can see shared conversations with that bot. Personal chats stay private.

</details>

<details>
<summary>5. Continue the conversation on your phone</summary>

<p align="center"><img src="docs/media/phone.png" width="310" alt="The same release-note conversation on a phone, with the shorter draft and a follow-up message field."></p>

</details>

The screenshots use fictional accounts, a sample conversation and simulated provider responses. Available models vary by account.

## How it runs

| Component | What it does |
| --- | --- |
| Web app | Serves the Bot Hub, checks team membership and coordinates tasks. |
| Private team service | Sets up the database and manages invitations. Only this service gets the database administrator URL. |
| Private OpenBao service | Encrypts bot secrets and stores team provider keys on its own persistent disk. |
| Postgres | Stores accounts, conversations, files and task results. |
| Workflow | Calls the model and coordinates the bot’s work in its sandbox. |
| Sandbox | Gives each bot an isolated computer where it can work with files, run commands and use desktop apps. |

By default, teammates sign in with personal keys. They don’t need Render accounts, and you don’t need to set up a Google OAuth app. To use your organization’s identity provider, follow the [OIDC setup guide](MANUAL.md) before deploying.

[Recover access](docs/install.md#lost-or-exposed-sign-in-keys) · [Upgrades](docs/install.md#upgrade-an-installation) · [Troubleshooting](docs/install.md#troubleshooting) · [Operations and backups](docs/install.md#operations) · [Development and testing](docs/install.md#development-and-release)
