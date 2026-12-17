import { CircleCheck } from 'lucide-react';
import { LoadingLabel } from './loading';
import { ApiError } from '../lib/api';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePrivateApi } from './private-session';
import { ProviderLogo, PROVIDER_LABELS } from './provider-logo';
import { ProviderTrust } from './provider-trust';
import { SelectField } from './select-field';
import {
  MODEL_PROVIDERS,
  isModelProvider,
  type ModelProvider,
} from '../../shared/contracts/model-settings';
import type { WorkflowSetupState } from '../../shared/contracts/workflow-setup';

const path = '/api/team/workflow';
const queryKey = ['team-workflow'];
const pollLimit = 150;
const messages = {
  idle: '',
  saving: 'Saving settings…',
  building: 'Building your Workflow…',
  registering: 'Registering tasks…',
  ready: 'Workflow ready.',
  failed: 'The release failed. Review the build logs in Render.',
  uncertain: 'Check the release history in Render before making another change.',
};
const results = {
  checking: 'Testing the connection…',
  verified: 'Authentication verified. Model access and billing are separate.',
  rejected:
    'Authentication failed. Check the connection settings in Render and your provider account.',
  missing:
    'The Workflow is missing provider settings. Check the IDs or environment variables and release again.',
  unavailable:
    'Couldn’t verify this connection. Check your Workflow release and Render key permissions.',
  uncertain: 'Check the run in Render before starting another test.',
};
const dashboard = (
  <a href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">
    Render Dashboard
  </a>
);
const keyNames = {
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};
export function workflowPending(state?: WorkflowSetupState | null) {
  if (!state) return false;
  return (
    ['saving', 'building', 'registering'].includes(state.status) || state.connection === 'checking'
  );
}

export function useWorkflowStatus(enabled = true) {
  const request = usePrivateApi();
  return useQuery({
    enabled,
    queryKey,
    queryFn: ({ signal }) => request<WorkflowSetupState | null>(path, undefined, signal),
    retry: false,
    refetchInterval: ({ state }) =>
      state.data && workflowPending(state.data) && state.dataUpdateCount < pollLimit && !state.error
        ? 3000
        : false,
  });
}

export function WorkflowSetup({
  fallbackProvider,
  additional,
  children,
  manual,
}: {
  fallbackProvider: ModelProvider;
  additional?: { provider: ModelProvider; locked: boolean; onSaved: () => void };
  children: ReactNode;
  manual: ReactNode;
}) {
  const request = usePrivateApi(),
    client = useQueryClient();
  const [saving, setSaving] = useState(''),
    [error, setError] = useState('');
  const [choice, setChoice] = useState<ModelProvider>();
  const [saved, setSaved] = useState<ModelProvider>();
  const [editing, setEditing] = useState(false);
  const query = useWorkflowStatus();
  const raw = query.data;
  const target = additional?.provider ?? raw?.provider;
  const state =
    raw && (raw.target ?? raw.provider) !== target
      ? { ...raw, connection: undefined, directory: undefined, subject: undefined }
      : raw;
  if (query.isPending)
    return (
      <p role="status">
        <LoadingLabel>Checking Workflow setup…</LoadingLabel>
      </p>
    );
  if (query.isError || state === undefined)
    return (
      <div className="owner-action">
        <p role="alert">
          Couldn’t verify the linked Workflow. Check the {dashboard} and your Render key
          permissions.
        </p>
        <button className="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Check again
        </button>
        <details>
          <summary>Manual setup</summary>
          {manual}
          {children}
        </details>
      </div>
    );
  if (!state)
    return (
      <>
        {manual}
        {children}
      </>
    );
  const provider = additional?.provider ?? state.provider ?? fallbackProvider;
  const selected = choice ?? provider;
  const switching = selected !== provider;
  const busy = workflowPending(state);
  const autoChecking = (client.getQueryState(queryKey)?.dataUpdateCount ?? 0) < pollLimit;
  const phase = state.connection === 'checking' ? results.checking : messages[state.status];
  const ready = state.status === 'ready' && (state.target ?? state.provider) === provider;
  const supported = provider === 'openai' || provider === 'anthropic';
  const verified = state.connection === 'verified';
  const connected = verified && !editing && !busy && !saving;
  const showForm = !busy && (editing || (!ready && !verified));
  const environment = state.identity
    ? 'https://dashboard.render.com/wf/' + state.identity.workflowId + '/env'
    : 'https://dashboard.render.com/';
  async function send(payload: Record<string, unknown>) {
    if (!state || saving || busy) return;
    setSaving(
      payload.action === 'test'
        ? results.checking
        : payload.action === 'publish-provider'
          ? 'Saving provider…'
          : payload.action === 'select'
            ? 'Updating team default…'
            : 'Saving settings and starting the release…',
    );
    setError('');
    setSaved(undefined);
    try {
      await client.cancelQueries({ queryKey });
      const result = await request<WorkflowSetupState>(path, {
        ...payload,
        ...(additional ? { provider, action: payload.action ?? 'release-provider' } : {}),
        revision: state.revision,
      });
      client.setQueryData(queryKey, result);
      if (payload.action === 'publish-provider' && additional) {
        await client.invalidateQueries({ queryKey: ['model-catalog'] });
        additional.onSaved();
        return;
      }
      if (payload.action === 'select') {
        setChoice(undefined);
        setSaved(result.provider);
        await Promise.all(
          ['team-invitations', 'workspace', 'model-settings', 'model-catalog'].map((key) =>
            client.invalidateQueries({ queryKey: [key] }),
          ),
        );
      }
      setEditing(false);
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'Check Render before starting another operation.',
      );
      await query.refetch();
    } finally {
      setSaving('');
    }
  }
  function release(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!Object.keys(fields).length) return;
    void send({ provider, mode: 'workload-identity', fields, confirmed: true });
  }
  const reuse = (
    <button
      type="button"
      className="button"
      onClick={() => void send({ provider, mode: 'existing', fields: {}, confirmed: true })}
    >
      Release with existing settings
    </button>
  );
  const connectionActions = (
    <div className="connection-actions">
      <div className="workflow-buttons">
        <button
          type="button"
          className={ready && !verified ? 'button primary' : 'button'}
          onClick={() => void send({ action: 'test' })}
        >
          Test connection
        </button>
        {!showForm && !additional?.locked && (
          <button type="button" className="button" onClick={() => setEditing(true)}>
            Update connection settings
          </button>
        )}
      </div>
      <p>
        Testing runs a short Workflow to verify access and list models. It sends no model prompt and
        starts no sandbox.
      </p>
    </div>
  );
  return (
    <div className="owner-action workflow-setup">
      {state.canSwitch && !additional && (
        <div className="provider-picker">
          <SelectField
            label="Team default"
            value={selected}
            disabled={busy || !!saving || state.status === 'uncertain'}
            options={MODEL_PROVIDERS.map((id) => ({
              value: id,
              label: PROVIDER_LABELS[id],
              icon: <ProviderLogo provider={id} />,
            }))}
            onChange={(value) => {
              if (isModelProvider(value)) {
                setChoice(value);
                setSaved(undefined);
                setError('');
              }
            }}
          />
          {switching && (
            <>
              <p>
                Use {PROVIDER_LABELS[selected]} as the team default. Personal and per-bot choices
                stay the same. You’ll configure and release the Workflow next.
              </p>
              <div className="workflow-buttons">
                <button
                  type="button"
                  className="button primary"
                  disabled={!!saving || busy}
                  onClick={() => void send({ action: 'select', provider: selected })}
                >
                  {saving ? (
                    <LoadingLabel>{saving}</LoadingLabel>
                  ) : (
                    <>Use {PROVIDER_LABELS[selected]}</>
                  )}
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={!!saving}
                  onClick={() => setChoice(undefined)}
                >
                  Cancel
                </button>
              </div>
            </>
          )}
          {saved === provider && (
            <p role="status">
              {PROVIDER_LABELS[provider]} is now the team default. Bot tasks are still off.
            </p>
          )}
        </div>
      )}
      {!switching && !connected && (
        <h3>
          <ProviderLogo provider={provider} />
          Connect {PROVIDER_LABELS[provider]}
        </h3>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {switching ? null : connected ? (
        <>
          <div className="provider-success">
            <div role="status">
              <h3>
                <CircleCheck size={20} aria-hidden="true" /> Connected to{' '}
                {PROVIDER_LABELS[provider]}
              </h3>
              <p>
                {additional
                  ? state.directory
                    ? 'Authentication verified. Adding this provider makes its eligible models available to teammates.'
                    : 'No model list returned. Check model listing permissions before adding this provider.'
                  : state.directory
                    ? 'Authentication verified. Choose your team’s default model next.'
                    : results.verified}
              </p>
            </div>
            {additional
              ? state.directory && (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => void send({ action: 'publish-provider' })}
                  >
                    Save {PROVIDER_LABELS[provider]} connection
                  </button>
                )
              : children}
          </div>
          <details className="connection-options">
            <summary>Connection settings</summary>
            {connectionActions}
          </details>
        </>
      ) : saving || busy ? (
        <div className="workflow-progress">
          <div role="status" aria-atomic="true">
            {saving || query.isFetching || autoChecking ? (
              <LoadingLabel>{saving || phase}</LoadingLabel>
            ) : (
              phase
            )}
            {!saving && (
              <small>
                {autoChecking
                  ? 'This page updates automatically.'
                  : 'Automatic updates paused. Check the latest status from Render.'}
              </small>
            )}
          </div>
          {!saving && !autoChecking && (
            <button
              type="button"
              className="button"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Check status
            </button>
          )}
        </div>
      ) : (
        <>
          {state.status !== 'idle' && <p role="status">{messages[state.status]}</p>}
          {state.connection && <p role="status">{results[state.connection]}</p>}
          {state.subject && !verified && (
            <p>
              Workflow subject <code>{state.subject}</code>
            </p>
          )}
          {additional?.locked && (
            <p>
              If {PROVIDER_LABELS[provider]} is already configured on the Workflow, test the
              connection below.
              {supported && ' To set up workload identity here, turn off bot tasks first.'}
            </p>
          )}
          {showForm && (
            <>
              {supported && !additional?.locked && (
                <form method="post" autoComplete="off" onSubmit={release}>
                  <ProviderTrust
                    key={[provider, state.identity?.workspaceId, state.identity?.workflowId].join(
                      ':',
                    )}
                    provider={provider}
                    state={state}
                  />
                </form>
              )}
              {provider !== 'openai' && (
                <details open={!supported || !!additional?.locked}>
                  <summary>Use an API key in Render</summary>
                  <p>
                    Open{' '}
                    <a href={environment} target="_blank" rel="noopener noreferrer">
                      {state.slug} → Environment
                    </a>
                    . Set <code>{keyNames[provider]}</code> there.
                    {provider === 'anthropic' ? (
                      <>
                        {' '}
                        Set{' '}
                        <code>
                          {state.canSwitch ? 'ANTHROPIC_AUTH_MODE' : 'MODEL_AUTH_MODE'}
                        </code>{' '}
                        to <code>api-key</code>. Remove any previous Anthropic federation settings
                        before switching.
                      </>
                    ) : (
                      <> You also need a qualified model in the shared tool catalog.</>
                    )}
                  </p>
                  <p>
                    {additional?.locked
                      ? 'Save and release the Workflow in Render, then return here to test the connection.'
                      : 'Save the variables in Render, then return here and release with existing settings.'}{' '}
                    Keep the key out of Bot Hub.
                  </p>
                  {!additional?.locked && <div className="workflow-buttons">{reuse}</div>}
                </details>
              )}
              <div className="workflow-buttons">
                {provider === 'openai' && !additional?.locked && (
                  <details>
                    <summary>Already set up in Render?</summary>
                    {reuse}
                  </details>
                )}
                {editing && (
                  <button className="button" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}
          {(state.status === 'ready' || state.status === 'idle') && !editing && connectionActions}
          {!verified && !editing && !additional && (
            <details>
              <summary>Prefer the Render Dashboard?</summary>
              {manual}
            </details>
          )}
        </>
      )}
    </div>
  );
}
