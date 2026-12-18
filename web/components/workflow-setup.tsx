import { useState, useRef, useEffect, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ArrowRight, Info } from 'lucide-react';
import type { WorkflowSetupState } from '../../shared/contracts/workflow-setup';
import type { ModelProvider } from '../../shared/contracts/model-settings';
import { ProviderTrust } from './provider-trust';
import { ProviderLogo, PROVIDER_LABELS } from './provider-logo';
import { usePrivateApi } from './private-session';
import { LoadingLabel } from './loading';
import { Modal } from './ui';
import { syncProvider } from '../lib/provider-sync';
const path = '/api/team/workflow';
const queryKey = ['team-workflow'];
const wait = () => new Promise<void>((resolve) => window.setTimeout(resolve, 2400));
export function workflowPending(state?: WorkflowSetupState | null) {
  return (
    !!state &&
    (['saving', 'building', 'registering'].includes(state.status) ||
      state.connection === 'checking' ||
      state.maintenance === 'updating' ||
      state.maintenance === 'restoring')
  );
}
export function useWorkflowStatus(enabled = true) {
  const request = usePrivateApi(),
    client = useQueryClient();
  const query = useQuery({
    enabled,
    queryKey,
    queryFn: ({ signal }) => request<WorkflowSetupState | null>(path, undefined, signal),
    retry: false,
    refetchInterval: ({ state }) =>
      workflowPending(state.data) && state.dataUpdateCount < 250 && !state.error ? 3000 : false,
  });
  const phase = query.data?.maintenance;
  useEffect(() => {
    if (phase === 'failed' || phase === 'complete') {
      for (const key of ['team-invitations', 'workspace', 'model-catalog'])
        void client.invalidateQueries({ queryKey: [key] });
    }
  }, [client, phase]);
  return query;
}
export function ProviderPicker({
  ids,
  onPick,
  disabled = false,
}: {
  ids: readonly ModelProvider[];
  onPick: (id: ModelProvider) => void;
  disabled?: boolean;
}) {
  return (
    <div className="owner-options">
      {ids.map((id) => (
        <button type="button" disabled={disabled} key={id} onClick={() => onPick(id)}>
          <ProviderLogo provider={id} />
          <span>
            <strong>{PROVIDER_LABELS[id]}</strong>
            <small>
              {id === 'openai'
                ? 'OpenAI service account'
                : id === 'anthropic'
                  ? 'Workload identity or API key in Render'
                  : 'API key in Render and a compatible shared tool catalog'}
            </small>
          </span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  );
}

type Props = {
  state: WorkflowSetupState;
  available: ModelProvider[];
  initial?: ModelProvider;
  enabled: boolean;
  onClose: () => void;
  onDone: (provider: ModelProvider, updated: boolean) => void;
};
export function ProviderDialog({ state, available, initial, enabled, onClose, onDone }: Props) {
  const [id, pick] = useState(initial);
  const [phase, setPhase] = useState(''),
    [error, setError] = useState('');
  const [fields, review] = useState<Record<string, FormDataEntryValue>>();
  const [draft, setDraft] = useState<Record<string, string>>();
  const [apiKey, keyMode] = useState(false);
  const client = useQueryClient(),
    request = usePrivateApi();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const selected = id ?? state.provider;
  const label = PROVIDER_LABELS[selected];
  const identity = selected === 'openai' || selected === 'anthropic';
  const environment = state.identity
    ? 'https://dashboard.render.com/wf/' + state.identity.workflowId + '/env'
    : 'https://dashboard.render.com/';
  const start = async (mode: 'existing' | 'workload-identity' | 'check') => {
    if (!id || phase) return;
    setError('');
    setPhase('Checking the Workflow…');
    const send = (payload?: Record<string, unknown>) => request<WorkflowSetupState>(path, payload);
    try {
      let current = state;
      if (!enabled && selected !== current.provider) {
        current = await send({ action: 'select', provider: selected, revision: current.revision });
      }
      const update = enabled && mode !== 'check';
      if (mode !== 'check') {
        setPhase(update ? 'Pausing bots and updating the Workflow…' : 'Releasing your Workflow…');
        current = await send({
          ...(update ? { action: 'update-connection' } : {}),
          provider: selected,
          revision: current.revision,
          fields: mode === 'existing' ? {} : fields,
          mode,
          confirmed: true,
        });
        const revision = current.revision;
        for (let n = 0; n < 240 && workflowPending(current); n++) {
          setPhase(
            current.maintenance === 'restoring'
              ? 'Bringing bots back online…'
              : current.connection === 'checking'
                ? 'Checking ' + label + ' access…'
                : current.status === 'registering'
                  ? 'Registering the Workflow…'
                  : 'Updating the Workflow…',
          );
          await wait();
          if (!active.current) return;
          current = await send();
          if (current.target !== selected || (!update && current.revision !== revision))
            throw Error('The Workflow changed. Refresh your provider list.');
        }
        if (
          current.status !== 'ready' ||
          (update && (current.maintenance !== 'complete' || current.connection !== 'verified'))
        )
          throw Error(
            'Could not confirm the update. Review the Workflow in Render before making another change.',
          );
      }
      if (!update) {
        setPhase('Checking ' + label + ' access and loading models…');
        await syncProvider(selected, current, send, wait, enabled);
      }
      await refresh();
      if (active.current) onDone(selected, update);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the Workflow in Render before continuing.');
      await refresh();
    } finally {
      if (active.current) setPhase('');
    }
  };
  async function refresh() {
    await Promise.all(
      ['team-workflow', 'team-invitations', 'model-catalog', 'model-settings', 'workspace'].map(
        (k) => client.invalidateQueries({ queryKey: [k] }),
      ),
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const values: Record<string, string> = {};
    for (const [name, value] of new FormData(e.currentTarget)) {
      if (typeof value === 'string') values[name] = value;
    }
    setDraft(values);
    review(values);
    setError('');
  }
  const title = !id ? 'Add a provider' : (initial && enabled ? 'Update ' : 'Connect ') + label;
  const close = () => {
    if (!phase) onClose();
  };
  return (
    <Modal title={title} className="owner-dialog" onClose={close}>
      <div className="workflow-setup" key={id}>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!phase && workflowPending(state) ? (
          <div role="status">
            <LoadingLabel>Waiting for the current provider check to finish…</LoadingLabel>
          </div>
        ) : !id ? (
          <ProviderPicker ids={available} onPick={pick} />
        ) : phase ? (
          <div className="workflow-progress">
            <div role="status">
              <LoadingLabel>{phase}</LoadingLabel>
              <small>This page updates automatically.</small>
            </div>
          </div>
        ) : (
          <>
            <div className="workflow-context">
              <ProviderLogo provider={selected} />
              <strong>{state.slug}</strong>
            </div>
            {fields ? (
              <>
                <h3>Review changes</h3>
                <p>
                  Save the {label} IDs on <strong>{state.slug}</strong>, release the Workflow and
                  verify access. The check can incur compute charges. It sends no prompt.
                </p>
                {enabled && (
                  <div className="update-note">
                    <Info size={17} />
                    <div>
                      <strong>Bots will pause briefly for everyone</strong>
                      <p>
                        We’ll check for active work first. Once the new connection is verified, bots
                        come back online automatically. Your team default stays the same.
                      </p>
                    </div>
                  </div>
                )}
                <div className="workflow-buttons">
                  <button className="button" onClick={() => review(undefined)}>
                    Back
                  </button>
                  <button
                    className="button primary"
                    disabled={workflowPending(state)}
                    onClick={() => void start('workload-identity')}
                  >
                    {initial && enabled ? 'Update connection' : 'Connect ' + label}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <details className="connection-options">
                  <summary>Already configured in Render?</summary>
                  <p>
                    Check {label} on the released Workflow and load its models for your team. This
                    runs a short Workflow check without sending a prompt.
                  </p>
                  <button
                    className="button"
                    disabled={workflowPending(state)}
                    onClick={() => void start('check')}
                  >
                    Check connection
                  </button>
                </details>
                {selected === 'anthropic' && (
                  <button className="underline" onClick={() => keyMode(!apiKey)}>
                    {apiKey ? 'Use workload identity' : 'Use an API key in Render'}
                  </button>
                )}
                {identity && !apiKey ? (
                  <form method="post" autoComplete="off" onSubmit={submit}>
                    <ProviderTrust
                      draft={draft}
                      provider={selected === 'openai' ? 'openai' : 'anthropic'}
                      state={
                        state.target && state.target !== selected
                          ? { ...state, subject: undefined }
                          : state
                      }
                    />
                  </form>
                ) : (
                  <>
                    <h3>Add the key in Render</h3>
                    <p>
                      Open{' '}
                      <a href={environment} target="_blank" rel="noopener noreferrer">
                        {state.slug} → Environment
                      </a>
                      . Add <code>{selected.toUpperCase()}_API_KEY</code> and paste the key there.
                    </p>
                    {selected === 'anthropic' ? (
                      <p>
                        Set{' '}
                        <code>{state.canSwitch ? 'ANTHROPIC_AUTH_MODE' : 'MODEL_AUTH_MODE'}</code>{' '}
                        to <code>api-key</code>. Remove any previous Anthropic federation settings.
                      </p>
                    ) : (
                      <p>
                        Make sure your shared tool catalog includes a compatible model
                        {selected === 'openrouter' ? ' and upstream route' : ''}.
                      </p>
                    )}
                    <p>
                      {enabled
                        ? 'Save and release the Workflow in Render, then return here.'
                        : 'Save the variables in Render, then return here to release the Workflow.'}{' '}
                      Keep keys out of Bot Hub.
                    </p>
                    <button
                      className="button primary"
                      disabled={workflowPending(state)}
                      onClick={() => void start(enabled ? 'check' : 'existing')}
                    >
                      {enabled ? 'Check connection' : 'Release and check connection'}
                    </button>
                  </>
                )}
                {!enabled && selected === 'openai' && (
                  <details>
                    <summary>IDs saved in Render but not released?</summary>
                    <button className="button" onClick={() => void start('existing')}>
                      Release and check connection
                    </button>
                  </details>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
