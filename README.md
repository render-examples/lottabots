<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/render-bots.png">
    <img src="docs/media/render-bots.svg" alt="Render Bots. A private AI workspace for your team" width="100%">
  </picture>
</h1>

<p align="center">
  Before deploying, <a href="docs/install.md#render-api-key-permissions"><strong>set up one Render API key</strong></a> for your workspace.
</p>

<p align="center">
  <a href="https://render.com/deploy-template/api/github/start?template_repo=render-bots"><img src="https://render.com/images/deploy-to-render-button.svg" alt="Deploy to Render"></a>
</p>

<p align="center">
  <strong><a href="docs/install.md">Installation guide</a></strong> &nbsp; · &nbsp;
  <a href="#take-a-tour">Take a tour</a> &nbsp; · &nbsp;
  <a href="#choose-a-model-provider">Model providers</a> &nbsp; · &nbsp;
  <a href="MANUAL.md">OIDC setup</a>
</p>

Give each teammate a private space to build and run AI agents. Each bot has its own instructions, files and [Render Sandbox](https://render.com/docs/sandboxes). Share a bot with coworkers while keeping your personal conversations private.

**Budget about $55.75/month** for the default infrastructure in Oregon, plus usage and any workspace subscription. [Check the breakdown](docs/install.md#what-runs-in-your-account) before creating services.

![A teammate asks Personal to draft release notes, then asks for a shorter version that leads with the bug fix.](docs/media/workspace.png)

## Take a tour

Say you write the release notes every Friday. Start with **Personal** to find the right wording. Once you know what works, turn those instructions into a bot that the rest of the team can use.

<details>
<summary><strong>1. Build a release editor</strong> · Start with a template and give it a brief</summary>

Choose **New bot → Public Comms**, name your bot **Release editor** and try these instructions.

> Turn engineering notes into a short update for customers. Lead with the change they’ll notice first. Keep exact product names and flag any claim that needs confirmation.
>
> Always show me a draft before publishing.

![The new bot form with the Release editor name and instructions filled in.](docs/media/build.png)

</details>

<details>
<summary><strong>2. Choose its tools</strong> · Give it access to files</summary>

Open **Configure model and tools → Tools &amp; access**. If the editor needs to read a changelog, enable **Work with files**. Leave browser access and shell commands off unless the task needs them. Use **Permissions** to control which actions need approval.

![File access is enabled. Document tools, browsing, computer use and commands are unchecked.](docs/media/tools.png)

</details>

<details>
<summary><strong>3. Bring in a teammate</strong> · Invite a coworker and share the bot</summary>

The owner can create an invitation link in **Team setup** as soon as the team is ready, or reopen **Team setup** from the Hub sidebar. Send the link privately. Anyone with the link can use it once within seven days. The recipient chooses a display name and saves their own sign-in key.

![Team invitations showing a pending invitation and the option to revoke it.](docs/media/invite.png)

Inviting someone gives them a separate Hub. To share the editor, open **Bot settings → Access &amp; collaboration**. The bot owner can see shared conversations with that bot. Personal chats stay private.

</details>

<details>
<summary><strong>4. Pick up the conversation on your phone</strong> · Use the same Hub in a mobile browser</summary>

<p align="center"><img src="docs/media/phone.png" width="310" alt="The same release-note conversation on a phone, with the shorter draft and a follow-up message field."></p>

</details>

The screenshots use fictional accounts and a sample conversation. For a full-screen walkthrough, open [docs/tour.html](docs/tour.html) in a browser from your local copy. It works offline.

## Deploy on Render

1. **[Create a Render API key](docs/install.md#render-api-key-permissions)** in the workspace that will run your bots. Include **Services → Read** so setup can detect the environment automatically. The web app and Workflow share this key.
2. **[Deploy to Render](https://render.com/deploy-template/api/github/start?template_repo=render-bots)** or [make a private copy](https://github.com/render-examples/render-bots/generate) and connect its [Blueprint](render.yaml). Enter the key once as `RENDER_API_KEY` for `render-bots-tasks`. [Review the plan](docs/install.md#1-deploy-a-private-copy) before applying.
3. **Claim the installation.** Copy `SETUP_CODE` from the private service’s environment, open the web app and choose a model provider. The wizard detects your Render workspace. Save your personal sign-in key in a password manager. Choose **Skip team setup** to start on your own.
4. **Connect your provider.** In **Team setup → Model providers**, follow the workload identity guide for OpenAI or Anthropic. Select **Save IDs and release**, then **Test connection**. If you use an API key for Anthropic, Gemini or OpenRouter, add it directly to the Workflow in Render. [Verify access](docs/install.md#4-connect-your-model-provider) before enabling tasks.
5. **Choose a model.** Select **Continue to bot tasks**, choose your team default and confirm usage charges. Select **Enable bot tasks**, then **Open Personal** to review and send a first message.

**[Follow the installation guide →](docs/install.md)**

> [!IMPORTANT]
> Tasks start disabled. Enabling them lets every member incur Workflow, sandbox and model charges. Turning tasks off leaves fixed infrastructure running. See [how to stop charges](docs/install.md#remove-a-test-installation).

## Choose a model provider

Choose an initial provider when you create the owner account. In **Team setup → Model providers**, you can change the team default, connect the provider and test authentication while bot tasks are off. The Workflow holds model credentials.

**Want OpenAI and Claude on the same team?** Keep OpenAI as your team default. In **Team setup → Model providers → Additional providers**, choose **Add** next to Anthropic. [Connect and verify Anthropic](docs/install.md#connect-another-provider), then choose Claude in **Bot settings → AI model** for just one bot. Use **Settings → AI defaults** to change your own Hub default.

| Provider | Workflow value | What you need |
| --- | --- | --- |
| OpenAI | `openai` | Workload identity |
| Anthropic | `anthropic` | API key or workload identity |
| Gemini | `gemini` | API key and a qualified model |
| OpenRouter | `openrouter` | API key, a qualified model and an explicit upstream route |

Gemini and OpenRouter require a [shared tool catalog with current test evidence](docs/install.md#shared-tools-for-gemini-and-openrouter). See [provider configuration](docs/install.md#4-connect-your-model-provider) for the exact variables.

## How it runs

| Component | Responsibility |
| --- | --- |
| Web app | Serves the Hub, checks membership and coordinates tasks. |
| Private team service | Initializes a fresh database and manages invitations. Only this service gets the database administrator URL. |
| Postgres | Stores accounts, conversations, files and task results. |
| Workflow | Calls the model and coordinates the agent’s work in its sandbox. |
| Sandbox | Gives each bot an isolated computer for tasks, commands and desktop tools. |

The default setup uses personal keys. Teammates need neither a Render account nor a Google OAuth app. If your organization already uses an identity provider, choose [administrator-provisioned OIDC](MANUAL.md) before creating accounts.

[Recover access](docs/install.md#lost-or-exposed-sign-in-keys) · [Upgrades](docs/install.md#upgrade-an-installation) · [Troubleshooting](docs/install.md#troubleshooting) · [Operations and backups](docs/install.md#operations) · [Development and testing](docs/install.md#development-and-release)
