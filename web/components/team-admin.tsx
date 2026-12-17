import { WorkflowSetup } from './workflow-setup';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePrivateApi } from './private-session';
import { ArrowRight, Users, RefreshCw, Settings2 } from 'lucide-react';
import { MODEL_PROVIDERS, type ModelProvider } from '../../shared/contracts/model-settings';
import { Avatar, Logo } from './ui';
import { PROVIDER_LABELS } from './provider-logo';
import { TeamName, TeamInvitations, type TeamInfo, type useInvitations } from './team-invitations';
import './team-admin.css';

const credentials: Record<ModelProvider, string> = {
  openai:
    'Use workload identity. Set OPENAI_IDENTITY_PROVIDER_ID and OPENAI_SERVICE_ACCOUNT_ID. Render supplies the token file.',
  anthropic:
    'Set MODEL_AUTH_MODE to api-key and add ANTHROPIC_API_KEY, or configure workload identity.',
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
        out of model provider fields.
      </p>
    </details>
  );
}

function TaskSetup({ info }: { info: Owner }) {
  const request = usePrivateApi(),
    client = useQueryClient();
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function change(enabled: boolean) {
    if (busy || (enabled && !confirmed)) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/team/tasks', { enabled, confirmed });
      setConfirmed(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not confirm the change. Refresh Team setup.',
      );
    } finally {
      await Promise.all(
        ['team-invitations', 'workspace'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setBusy(false);
    }
  }
  if (info.enabled)
    return (
      <section className="owner-card">
        <h2 aria-live="polite">Bot tasks are enabled</h2>
        <p>
          Everyone on your team can run bots. Runs can incur model, Workflow and sandbox charges.
        </p>
        {info.canManageTasks && <KeyPermissions />}
        {info.canManageTasks && (
          <div className="owner-action">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void change(false)}
            >
              {busy ? 'Turning off…' : 'Turn off bot tasks'}
            </button>
            <p>
              To update credentials or release again, finish outstanding tasks, stop active
              sandboxes and turn tasks off.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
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
        disabled={!confirmed || busy}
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
      <h2 aria-live="polite">Bot tasks are off</h2>
      <p>
        The Workflow runs your bots on Render. After you release it, you decide when your team can
        start running tasks.
      </p>
      {info.canManageTasks && <KeyPermissions />}
      {info.canManageTasks && info.provider ? (
        <WorkflowSetup
          provider={info.provider}
          manual={manual}
          onRelease={() => {
            setConfirmed(false);
            setError('');
          }}
        >
          {activation}
        </WorkflowSetup>
      ) : (
        <>
          {manual}
          {activation}
        </>
      )}
    </section>
  );
}

export function TeamSetupButton({ compact, onClick }: { compact: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="owner-entry"
      aria-label="Team setup"
      title="Team setup"
      onClick={onClick}
    >
      <Users size={17} aria-hidden="true" />
      {!compact && 'Team setup'}
    </button>
  );
}

export function TeamAdmin({
  team,
  onClose,
}: {
  team: ReturnType<typeof useInvitations>;
  onClose: () => void;
}) {
  const [tasks, setTasks] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const info = team.data;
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
            <p className="label">Team setup</p>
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
            <nav aria-label="Team setup">
              <button aria-pressed={!tasks} onClick={() => setTasks(false)}>
                <Users size={16} /> Teammates
              </button>
              <button aria-pressed={tasks} onClick={() => setTasks(true)}>
                <Settings2 size={16} /> Bot tasks <span>{info.enabled ? 'On' : 'Off'}</span>
              </button>
            </nav>
            <div hidden={tasks}>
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
            {tasks && <TaskSetup key={String(info.enabled)} info={info} />}
            <p className="owner-later">
              You can return to Team setup from the Bot Hub sidebar.{' '}
              <button className="underline" onClick={onClose}>
                Skip for now
              </button>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
