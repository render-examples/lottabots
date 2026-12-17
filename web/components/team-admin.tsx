import { ProviderRow, useProviderSync } from './refresh-models';
import { SelectField } from './select-field';
import { useModelCatalog } from './model-settings';
import { modelShortlist } from '../../shared/contracts/model-shortlist';
import { publicModelId } from '../../shared/contracts/model-directory';
import { PERSONAL_FIRST_PROMPT } from '../features/onboarding/actions';
import type { TeamSetupTab } from '../lib/team-setup';
import { WorkflowSetup, useWorkflowStatus, workflowPending } from './workflow-setup';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePrivateApi } from './private-session';
import { CircleCheck, ArrowRight, Users, RefreshCw, Settings2, Bot } from 'lucide-react';
import { MODEL_PROVIDERS, type ModelProvider } from '../../shared/contracts/model-settings';
import { Avatar, Logo } from './ui';
import { ProviderLogo, PROVIDER_LABELS } from './provider-logo';
import { TeamName, TeamInvitations, type TeamInfo, type useInvitations } from './team-invitations';
import './team-admin.css';

const credentials: Record<ModelProvider, string> = {
  openai:
    'Use workload identity. Set OPENAI_IDENTITY_PROVIDER_ID and OPENAI_SERVICE_ACCOUNT_ID. Render supplies the token file.',
  anthropic:
    'Set ANTHROPIC_AUTH_MODE to api-key and add ANTHROPIC_API_KEY, or configure workload identity.',
  gemini: 'Add GEMINI_API_KEY and configure a qualified model in the shared tool catalog.',
  openrouter:
    'Add OPENROUTER_API_KEY and configure a qualified publisher/model and upstream route in the shared tool catalog.',
};
type Owner = Extract<TeamInfo, { owner: true }>;

function KeyPermissions() {
  return (
    <details className="render-key-help">
      <summary>Render API key permissions</summary>
      <p>
        The web app and Workflow share one workspace key by default. In{' '}
        <a
          href="https://dashboard.render.com/u/settings#api-keys"
          target="_blank"
          rel="noopener noreferrer"
        >
          Account Settings → API Keys
        </a>
        , use the gear next to your installation key to edit permissions. Save changes on the same
        key.
      </p>
      <dl>
        <dt>Services</dt>
        <dd>Read (recommended for automatic environment detection)</dd>
        <dt>Workflows</dt>
        <dd>Read &amp; write</dd>
        <dt>Workflow secrets</dt>
        <dd>Read &amp; write</dd>
        <dt>Run workflow tasks</dt>
        <dd>Run</dd>
        <dt>Sandbox lifecycle and snapshots</dt>
        <dd>Read &amp; write</dd>
        <dt>Sandbox execution and file transfer</dt>
        <dd>Execute</dd>
        <dt>Manage sandbox credentials</dt>
        <dd>Write</dd>
      </dl>
      <p>
        Only grant the last permission if you want to manage bot credentials. Keep your Render key
        in the Dashboard.
      </p>
    </details>
  );
}

function ProviderSetup({ info, openTasks }: { info: Owner; openTasks: () => void }) {
  const [extra, setExtra] = useState<ModelProvider>();
  const sync = useProviderSync();
  const managed = !!info.provider && info.canManageTasks && !info.local;
  const workflow = useWorkflowStatus(managed);
  const catalog = useModelCatalog(managed);
  const defaultId = info.provider;
  const state = workflow.data;
  const disabled = sync.isPending || workflowPending(state);
  const connect = (provider: ModelProvider) => {
    if (!state || disabled) return;
    sync.mutate(
      { provider, state, adding: provider !== defaultId && !catalog.data?.directories?.[provider] },
      { onSuccess: () => setExtra(undefined) },
    );
  };
  if (managed && defaultId && extra && extra !== defaultId && workflow.data?.canSwitch) {
    return (
      <section className="owner-card">
        <button
          className="underline"
          disabled={disabled}
          type="button"
          onClick={() => setExtra(undefined)}
        >
          Back to providers
        </button>
        <p>
          {PROVIDER_LABELS[defaultId]} stays the team default. Each bot can choose its own provider.
        </p>
        <WorkflowSetup
          key={extra}
          manual={null}
          fallbackProvider={defaultId}
          additional={{
            provider: extra,
            locked: info.enabled,
            saved: !!catalog.data?.directories?.[extra],
            pending: sync.isPending,
            error: sync.error?.message,
            connect: () => connect(extra),
          }}
        >
          {null}
        </WorkflowSetup>
        {info.enabled && (
          <button type="button" className="button provider-link" onClick={openTasks}>
            Manage bot tasks <ArrowRight size={16} />
          </button>
        )}
      </section>
    );
  }
  const manual = (
    <ol className="owner-steps">
      <li>
        <h3>Connect {info.provider ? PROVIDER_LABELS[info.provider] : 'your model provider'}</h3>
        <p>
          In the{' '}
          <a href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">
            Render Dashboard
          </a>
          , open your Workflow’s <strong>Environment</strong> page and add your provider
          credentials. The app supplies its address automatically.{' '}
          {info.provider && credentials[info.provider]}
        </p>
        {info.provider && (
          <p>
            For a manual release, also check that <code>MODEL_PROVIDER</code> is{' '}
            <code>{info.provider}</code> and <code>RENDER_WORKSPACE_ID</code> matches the ID at the
            top of Workspace Settings in Render.
          </p>
        )}
        <details>
          <summary>Other supported providers</summary>
          {MODEL_PROVIDERS.filter((id) => id !== info.provider).map((id) => (
            <p key={id}>
              <strong>{PROVIDER_LABELS[id]}</strong> · {credentials[id]}
            </p>
          ))}
        </details>
      </li>
      <li>
        <h3>Release and check the Workflow</h3>
        <p>
          Save your changes and release the Workflow. Verify your provider before enabling tasks.
          The optional <code>verify-model-tools</code> check makes a billable model request.
        </p>
      </li>
    </ol>
  );
  return (
    <section className="owner-card">
      <h2>Model providers</h2>
      {info.enabled ? (
        <>
          <p>
            {managed
              ? 'Choose a model for each bot in Bot settings → AI model. Bots without an override use your Hub or team default.'
              : 'Your provider is managed in Render.'}
          </p>
        </>
      ) : info.local ? (
        <p>Open Model providers on your deployed site to connect a Workflow.</p>
      ) : info.canManageTasks && info.provider ? (
        <WorkflowSetup manual={manual} fallbackProvider={info.provider}>
          <button type="button" className="button primary provider-next" onClick={openTasks}>
            Continue to bot tasks <ArrowRight size={16} />
          </button>
        </WorkflowSetup>
      ) : (
        manual
      )}
      {managed &&
        defaultId &&
        (catalog.isError || workflow.isError ? (
          <p role="alert">
            Couldn’t load your providers.{' '}
            <button
              className="underline"
              onClick={() => {
                void catalog.refetch();
                void workflow.refetch();
              }}
            >
              Try again
            </button>
          </p>
        ) : !catalog.data || workflow.isPending ? (
          <p role="status">Loading providers…</p>
        ) : state ? (
          <div className="provider-list">
            {!info.enabled && state.canSwitch && <h3>Additional providers</h3>}
            {sync.isSuccess && sync.data && (
              <p className="provider-notice" role="status">
                <CircleCheck size={16} />
                {PROVIDER_LABELS[sync.data]}{' '}
                {sync.variables.adding
                  ? 'connected. Models saved for your team.'
                  : 'models refreshed.'}{' '}
                {new Date(sync.submittedAt).toLocaleTimeString()}
              </p>
            )}
            <ul>
              {[defaultId, ...MODEL_PROVIDERS.filter((id) => id !== defaultId)].map((id) => {
                const primary = id === defaultId;
                if (primary ? !info.enabled : !state.canSwitch) return null;
                return (
                  <ProviderRow
                    key={id}
                    provider={id}
                    primary={primary}
                    connected={primary || !!catalog.data?.directories?.[id]}
                    catalog={catalog.data}
                    disabled={disabled}
                    sync={sync}
                    refresh={() => connect(id)}
                    onSetup={
                      primary
                        ? undefined
                        : () => {
                            sync.reset();
                            setExtra(id);
                          }
                    }
                  />
                );
              })}
            </ul>
          </div>
        ) : (
          <p>Check the Workflow configuration in Render to manage providers.</p>
        ))}
      {info.canManageTasks && <KeyPermissions />}
    </section>
  );
}

type Starter = { name: string; prepare: boolean; open: () => void };

function TaskSetup({
  info,
  openProviders,
  invite,
  onClose,
  starter,
}: {
  info: Owner;
  openProviders: () => void;
  invite: () => void;
  onClose: () => void;
  starter?: Starter;
}) {
  const workflow = useWorkflowStatus(
    !info.enabled && !info.local && info.canManageTasks && !!info.provider,
  );
  const verified =
    workflow.isSuccess &&
    (workflow.data?.target ?? workflow.data?.provider) === info.provider &&
    workflow.data?.connection === 'verified';
  const request = usePrivateApi(),
    client = useQueryClient();
  const state = workflow.data;
  const choose = !!state?.canSwitch && !info.enabled;
  const catalog = useModelCatalog(choose);
  const [choice, setChoice] = useState({ revision: '', id: '' });
  const model = choice.revision === state?.revision ? choice.id : '';
  const qualified =
    catalog.data?.mode === 'legacy' &&
    (info.provider === 'gemini' || info.provider === 'openrouter')
      ? []
      : catalog.data?.mode === 'shared-v1'
        ? catalog.data.models
            .filter((m) => m.provider === info.provider && !m.intensity)
            .map((m) => m.model)
        : undefined;
  const directory = info.provider
    ? state?.directory?.provider === info.provider
      ? state.directory
      : catalog.data?.directories?.[info.provider]
    : undefined;
  const eligible = directory?.ids.filter((id) => !qualified || qualified.includes(id)) ?? qualified;
  const ids = eligible && modelShortlist(eligible);
  const needsModel =
    choose &&
    (!model ||
      !info.provider ||
      !publicModelId(info.provider, model) ||
      !!(ids && !ids.includes(model)) ||
      !catalog.data);
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function change(enabled: boolean) {
    if (busy || (enabled && (!confirmed || needsModel))) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/team/tasks', {
        enabled,
        confirmed,
        ...(enabled && choose ? { model, revision: state?.revision } : {}),
      });
      setConfirmed(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not confirm the change. Refresh Team setup.',
      );
    } finally {
      await Promise.all(
        ['team-invitations', 'workspace', 'model-settings', 'model-catalog'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setBusy(false);
    }
  }
  if (info.enabled)
    return (
      <section className="owner-card task-complete">
        <h2 aria-live="polite">
          <CircleCheck size={22} aria-hidden="true" /> Bot tasks are enabled
        </h2>
        <p>
          Everyone on your team can now run bots. Runs can incur model, Workflow and sandbox
          charges.
        </p>
        <div className="task-start">
          <h3>{starter ? 'Try a message in ' + starter.name : 'Try a bot in Bot Hub'}</h3>
          {starter?.prepare ? (
            <p>
              We’ll put “{PERSONAL_FIRST_PROMPT}” in the message box. Review it and press{' '}
              <strong>Send</strong> when you’re ready.
            </p>
          ) : (
            <p>
              {starter ? 'Send a message' : 'Choose or create a bot and send a message'} to check
              that your provider can reply.
            </p>
          )}
          <div className="workflow-buttons">
            <button type="button" className="button primary" onClick={starter?.open ?? onClose}>
              {starter ? 'Open ' + starter.name : 'Open Bot Hub'} <ArrowRight size={16} />
            </button>
            <button type="button" className="button" onClick={invite}>
              <Users size={16} /> Invite teammates
            </button>
          </div>
        </div>
        {info.canManageTasks && (
          <details className="task-settings">
            <summary>Bot task settings</summary>
            <p>
              To change the provider or release again, finish outstanding tasks, stop active
              sandboxes and turn tasks off.
            </p>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void change(false)}
            >
              {busy ? 'Turning off…' : 'Turn off bot tasks'}
            </button>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <KeyPermissions />
          </details>
        )}
      </section>
    );
  if (info.local)
    return (
      <section className="owner-card">
        <h2>Bot tasks are off in this local preview</h2>
        <p>
          You can test invitations, create bots and manage files here. A hosted Workflow can’t reach
          this computer’s local address.
        </p>
        <p>
          To run tasks, deploy the template on Render and open{' '}
          <strong>Team setup → Bot tasks</strong> in the deployed app.
        </p>
      </section>
    );
  const activation = info.canManageTasks ? (
    <div className="owner-action">
      <label className="team-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I’ve verified the Workflow and provider. I understand that anyone on this team can incur
          model, Workflow and sandbox charges.
        </span>
      </label>
      <button
        type="button"
        className="button primary"
        disabled={!confirmed || busy || needsModel || workflow.isLoading}
        onClick={() => void change(true)}
      >
        {busy ? 'Enabling…' : 'Enable bot tasks'}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  ) : (
    <p>This deployment manages task access through its environment settings.</p>
  );
  return (
    <section className="owner-card">
      <h2 aria-live="polite">Enable bot tasks</h2>
      {verified && info.provider ? (
        <p role="status" className="task-verified">
          <CircleCheck size={17} aria-hidden="true" />
          {PROVIDER_LABELS[info.provider]} connection verified
        </p>
      ) : (
        <p>
          Before enabling tasks, check your team’s{' '}
          {info.provider ? PROVIDER_LABELS[info.provider] : 'model'} connection in{' '}
          <button type="button" className="underline" onClick={openProviders}>
            Model providers
          </button>
          .
        </p>
      )}
      {choose && state && (
        <div className="owner-action">
          {catalog.isLoading ? (
            <p role="status">Loading models…</p>
          ) : ids?.length ? (
            <>
              <SelectField
                label="Team default model"
                disabled={busy}
                value={model}
                options={[
                  { value: '', label: 'Choose a model', disabled: true },
                  ...ids.map((id) => ({ value: id, label: id })),
                ]}
                onChange={(id) => {
                  setConfirmed(false);
                  setChoice({ revision: state.revision, id });
                }}
              />
              <p>
                Bots use this model unless someone chooses another in Settings. Model access and
                pricing depend on your provider.
              </p>
            </>
          ) : eligible?.length ? (
            <p role="alert">
              No general-purpose models are available. Check access with your provider, then test
              the connection again.
            </p>
          ) : qualified ? (
            <p role="alert">
              This provider needs a model that passed the shared tool checks. Set MODEL_TOOL_PROFILE
              to shared-v1 and configure MODEL_CATALOG_FILE on the web service in Render.
            </p>
          ) : (
            <>
              <label>
                Team default model ID
                <input
                  className="input"
                  type="text"
                  disabled={busy}
                  maxLength={120}
                  value={model}
                  autoComplete="off"
                  onChange={(e) => {
                    setConfirmed(false);
                    setChoice({ revision: state.revision, id: e.target.value.trim() });
                  }}
                />
              </label>
              <p>
                {verified
                  ? 'The Workflow returned no model list. Check model listing permissions or enter the model ID from your provider.'
                  : 'Test the connection to load models, or enter a model ID from your provider.'}{' '}
                Never enter an API key.
              </p>
              {model && needsModel && <p role="alert">Enter a valid model ID for this provider.</p>}
            </>
          )}
          {catalog.isError && (
            <p role="alert">
              Couldn’t load the model catalog.{' '}
              <button type="button" className="underline" onClick={() => void catalog.refetch()}>
                Try again
              </button>
            </p>
          )}
        </div>
      )}
      {activation}
    </section>
  );
}

export function TeamSetupButton({
  enabled,
  compact,
  onClick,
}: {
  enabled: boolean;
  compact: boolean;
  onClick: () => void;
}) {
  const title = enabled ? 'Team settings' : 'Team setup';
  return (
    <button
      type="button"
      className="owner-entry"
      aria-label={title}
      title={title}
      onClick={onClick}
    >
      <Users size={17} aria-hidden="true" />
      {!compact && title}
    </button>
  );
}

export function TeamAdmin({
  team,
  starter,
  tab,
  setTab,
  onClose,
}: {
  team: ReturnType<typeof useInvitations>;
  starter?: Starter;
  tab: TeamSetupTab;
  setTab: (tab: TeamSetupTab) => void;
  onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const info = team.data;
  const adminLabel = info?.owner && info.enabled ? 'Team settings' : 'Team setup';
  return (
    <div className="owner-screen">
      <header>
        <Logo />
        <button className="button" onClick={onClose}>
          Open Bot Hub <ArrowRight size={16} />
        </button>
      </header>
      <main>
        <div className="owner-heading">
          <div>
            <p className="label">{adminLabel}</p>
            <h1 ref={title} tabIndex={-1}>
              {info?.owner ? info.team : 'Team setup'}
            </h1>
            {info?.owner && <TeamName team={info.team} />}
          </div>
          <div className="login-companions" aria-hidden="true">
            <Avatar name="Pip" botId="welcome-pip" />
            <Avatar name="Miso" botId="welcome-miso" />
            <Avatar name="Nova" botId="welcome-nova" />
          </div>
        </div>
        {team.isPending ? (
          <p role="status">Opening team setup…</p>
        ) : team.isError && !info ? (
          <p role="alert">
            Couldn’t load your team.{' '}
            <button className="button" onClick={() => void team.refetch()}>
              Try again
            </button>
          </p>
        ) : !info?.owner ? (
          <p>This page is only available to the team owner.</p>
        ) : (
          <>
            <nav aria-label={adminLabel}>
              <button aria-pressed={tab === 'team'} onClick={() => setTab('team')}>
                <Users size={16} /> Teammates
              </button>
              <button aria-pressed={tab === 'providers'} onClick={() => setTab('providers')}>
                <Bot size={16} /> Model providers
              </button>
              <button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>
                <Settings2 size={16} /> Bot tasks <span>{info.enabled ? 'On' : 'Off'}</span>
              </button>
            </nav>
            <div hidden={tab !== 'team'}>
              <section className="owner-card">
                <h2>Invite teammates</h2>
                <TeamInvitations />
              </section>
              <section className="owner-card">
                <div className="owner-count">
                  <h2>Members ({info.members.length})</h2>
                  <button
                    className="icon-button"
                    disabled={team.isFetching}
                    aria-label="Refresh team"
                    title="Refresh team"
                    onClick={() => void team.refetch()}
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
                <ul>
                  {info.members.map((person, index) => (
                    <li className="owner-member" key={index}>
                      <span>{person.name}</span>
                      <small>{person.owner ? 'Owner · You' : 'Member'}</small>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            {tab === 'providers' && <ProviderSetup info={info} openTasks={() => setTab('tasks')} />}
            {tab === 'tasks' && (
              <TaskSetup
                key={String(info.enabled) + ':' + info.provider}
                starter={starter}
                invite={() => setTab('team')}
                onClose={onClose}
                info={info}
                openProviders={() => setTab('providers')}
              />
            )}
            {!info.enabled && (
              <p className="owner-later">
                You can return to Team setup from the Bot Hub sidebar.{' '}
                <button className="underline" onClick={onClose}>
                  Skip for now
                </button>
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
