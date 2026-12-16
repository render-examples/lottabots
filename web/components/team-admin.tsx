import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Users, RefreshCw, Check, Settings2 } from 'lucide-react';
import { MODEL_PROVIDERS, type ModelProvider } from '../../shared/contracts/model-settings';
import { Avatar, Logo } from './ui';
import { PROVIDER_LABELS } from './provider-logo';
import { TeamInvitations, type TeamInfo, type useInvitations } from './team-invitations';
import { CopyValue } from './team-setup';
import './team-admin.css';

const credentials: Record<ModelProvider, string> = {
  openai:
    'Use workload identity. Set OPENAI_IDENTITY_PROVIDER_ID, OPENAI_SERVICE_ACCOUNT_ID and OPENAI_IDENTITY_TOKEN_FILE to match your service account and managed token file.',
  anthropic:
    'Set MODEL_AUTH_MODE to api-key and add ANTHROPIC_API_KEY, or configure workload identity.',
  gemini: 'Add GEMINI_API_KEY and configure a qualified model in the shared tool catalog.',
  openrouter:
    'Add OPENROUTER_API_KEY and configure a qualified publisher/model and upstream route in the shared tool catalog.',
};
type Owner = Extract<TeamInfo, { owner: true }>;

function TaskSetup({ info }: { info: Owner }) {
  if (!info.relayUrl && info.enabled)
    return (
      <section className="owner-card">
        <h2>Bot tasks are enabled</h2>
        <p>Use the deployed app to check your Render Workflow settings.</p>
      </section>
    );
  if (!info.relayUrl)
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
  return (
    <section className="owner-card">
      <h2>{info.enabled ? 'Bot tasks are enabled' : 'Enable bot tasks on Render'}</h2>
      <p>
        {info.enabled
          ? 'The web service allows tasks. Check your Workflow in Render to verify that it can reach the model.'
          : 'You can skip this until your team wants to run bots. Invitations already work.'}
      </p>
      <ol className="owner-steps">
        <li>
          <h3>Tell the Workflow where to send updates</h3>
          <p>
            Open the{' '}
            <a href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">
              Render Dashboard
            </a>{' '}
            and select <strong>render-bots-tasks → Environment</strong>. Add a variable named{' '}
            <code>RELAY_URL</code>. Paste the web app address below as its value.
          </p>
          <CopyValue label="RELAY_URL value" value={info.relayUrl} />
        </li>
        <li>
          <h3>Connect {info.provider ? PROVIDER_LABELS[info.provider] : 'your model provider'}</h3>
          <p>
            In the same Workflow environment, add your provider credentials.{' '}
            {info.provider && credentials[info.provider]}
          </p>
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
        <li>
          <h3>Allow the web app to start tasks</h3>
          <p>
            In your copy of <code>render.yaml</code>, set <code>AGENT_CONFIGURED</code> and{' '}
            <code>EXECUTION_ENABLED</code> to <code>'true'</code> on the web service. Sync the
            Blueprint and deploy. Tasks can incur model and sandbox charges.
          </p>
        </li>
      </ol>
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
            {info?.owner && (
              <p>
                <Check size={16} aria-hidden="true" /> You’re the team owner. You can return here
                from the Bot Hub sidebar.
              </p>
            )}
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
            {tasks && <TaskSetup info={info} />}
          </>
        )}
      </main>
    </div>
  );
}
