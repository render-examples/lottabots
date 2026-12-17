import { SelectField } from './select-field';
import { ApiError } from '../lib/api';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePrivateApi } from './private-session';
import { PROVIDER_LABELS } from './provider-logo';
import type { ModelProvider } from '../../shared/contracts/model-settings';
import {
  workflowFields,
  type CredentialMode,
  type WorkflowSetupState,
} from '../../shared/contracts/workflow-setup';

const path = '/api/team/workflow';
const queryKey = ['team-workflow'];
const messages = {
  idle: '',
  saving: 'Saving Workflow settings…',
  building: 'Render is building your Workflow…',
  registering: 'Render is registering your bot tasks…',
  ready:
    'Workflow ready. Render registered your tasks. The release does not test your provider credentials.',
  failed: 'Release failed. Check the build and registration logs in Render before trying again.',
  uncertain: 'Check the Workflow environment and release history in Render before trying again.',
};
const dashboard = (
  <a href="https://dashboard.render.com/" target="_blank" rel="noopener noreferrer">
    Render Dashboard
  </a>
);

export function WorkflowSetup({
  provider,
  children,
  manual,
  onRelease,
}: {
  onRelease: () => void;
  provider: ModelProvider;
  children: ReactNode;
  manual: ReactNode;
}) {
  const request = usePrivateApi(),
    client = useQueryClient();
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const [mode, setMode] = useState<CredentialMode>(
    provider === 'openai' ? 'workload-identity' : 'api-key',
  );
  const [editing, setEditing] = useState(false);
  const fields = workflowFields[provider];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => request<WorkflowSetupState | null>(path, undefined, signal),
    retry: false,
    refetchInterval: ({ state }) =>
      state.data &&
      ['saving', 'building', 'registering'].includes(state.data.status) &&
      state.dataUpdateCount < 150 &&
      !state.error
        ? 4000
        : false,
  });
  const state = query.data;
  if (query.isPending) return <p role="status">Checking Workflow setup…</p>;
  if (query.isError || state === undefined)
    return (
      <div className="owner-action">
        <p role="alert">
          Couldn’t check the Workflow. Check the {dashboard} before releasing again.
        </p>
        <button className="button" onClick={() => void query.refetch()}>
          Check status
        </button>
      </div>
    );
  if (!state)
    return (
      <>
        {manual}
        {children}
      </>
    );
  const pending = ['saving', 'building', 'registering'].includes(state.status);
  const ready = state.status === 'ready';
  async function release(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || pending || !state) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    form.reset();
    onRelease();
    setSaving(true);
    setError('');
    try {
      await client.cancelQueries({ queryKey });
      const result = await request<WorkflowSetupState>(path, {
        provider,
        mode,
        fields,
        revision: state.revision,
        confirmed: true,
      });
      client.setQueryData(queryKey, result);
      setEditing(false);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : 'Check the release history in Render before trying again.',
      );
      await query.refetch();
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="owner-action workflow-setup">
      <h3>{ready && !editing ? 'Workflow released' : 'Connect ' + PROVIDER_LABELS[provider]}</h3>
      {saving ? (
        <p role="status">Saving settings and requesting a release…</p>
      ) : (
        <>
          {state.status !== 'idle' && (
            <p role="status">
              {messages[state.status]} {!ready && dashboard}
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error} {dashboard}
            </p>
          )}
          {pending ? (
            <button
              className="button"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Check status
            </button>
          ) : ready && !editing ? (
            <button className="underline" onClick={() => setEditing(true)}>
              Update credentials or release again
            </button>
          ) : (
            <form method="post" autoComplete="off" onSubmit={(event) => void release(event)}>
              <SelectField
                label="Credentials"
                value={mode}
                options={[
                  ...(fields['api-key'] ? [{ value: 'api-key', label: 'API key' }] : []),
                  ...(fields['workload-identity']
                    ? [{ value: 'workload-identity', label: 'Workload identity' }]
                    : []),
                  { value: 'existing', label: 'Use existing Workflow credentials' },
                ]}
                onChange={(value) => {
                  if (value === 'api-key' || value === 'workload-identity' || value === 'existing')
                    setMode(value);
                }}
              />
              {mode === 'workload-identity' && (
                <p>
                  First{' '}
                  <a href="https://render.com/docs/oidc" target="_blank" rel="noopener noreferrer">
                    set up trust with {PROVIDER_LABELS[provider]}
                  </a>
                  . Enter the IDs from your provider. Render supplies the token file.
                </p>
              )}
              {mode === 'api-key' && provider === 'anthropic' && (
                <p>
                  If you already use workload identity, remove federation settings in Render before
                  switching to an API key.
                </p>
              )}
              {Object.entries(fields[mode] ?? {}).map(([name, label]) => (
                <label key={name} className="field">
                  {mode === 'api-key' ? PROVIDER_LABELS[provider] + ' API key' : label}
                  <input
                    name={name}
                    required
                    maxLength={2048}
                    pattern="[!-~]+"
                    type={mode === 'api-key' ? 'password' : 'text'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
              ))}
              {(provider === 'gemini' || provider === 'openrouter') && (
                <p>
                  You’ll also need a qualified model in the shared tool catalog before enabling
                  tasks.
                </p>
              )}
              <p>
                {mode !== 'existing' &&
                  'The app sends these values to Render to replace the matching Workflow settings. It keeps no copy. '}
                This releases <strong>render-bots-tasks</strong> at the app’s current commit{' '}
                <code>{state.commit.slice(0, 7)}</code>.
              </p>
              <div>
                <button className="button primary">
                  {mode === 'existing' ? 'Release Workflow' : 'Save and release Workflow'}
                </button>
                {ready && (
                  <button type="button" className="button" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}
          {ready && !editing && (
            <>
              <p>
                To test your provider, open <strong>render-bots-tasks</strong> in the {dashboard}{' '}
                and run <code>verify-model-tools</code> with no arguments. This optional check makes
                a billable model request. Look for <code>ok: true</code>.
              </p>
              {children}
            </>
          )}
          {state.status === 'idle' && (
            <details>
              <summary>Prefer the Render Dashboard?</summary>
              {manual}
              {children}
            </details>
          )}
        </>
      )}
    </div>
  );
}
