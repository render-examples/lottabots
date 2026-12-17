import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, RefreshCw, ChevronRight } from 'lucide-react';
import { modelChoices } from '../../shared/contracts/model-choices';
import type { ModelCatalog } from '../../shared/contracts/model-catalog';
import type { ModelProvider } from '../../shared/contracts/model-settings';
import type { WorkflowSetupState } from '../../shared/contracts/workflow-setup';
import { syncProvider } from '../lib/provider-sync';
import { usePrivateApi } from './private-session';
import { ProviderLogo, PROVIDER_LABELS } from './provider-logo';
import { LoadingLabel } from './loading';

export function useProviderSync() {
  const client = useQueryClient();
  const request = usePrivateApi();
  return useMutation({
    retry: false,
    mutationFn: async ({
      provider,
      state,
    }: {
      provider: ModelProvider;
      state: WorkflowSetupState;
      adding: boolean;
    }) => {
      const result = await syncProvider(
        provider,
        state,
        (payload) => request<WorkflowSetupState>('/api/team/workflow', payload),
        () => new Promise((resolve) => setTimeout(resolve, 2000)),
      );
      await client.invalidateQueries({ queryKey: ['model-catalog'] });
      return result.target;
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['team-workflow'] });
    },
  });
}

export function ProviderRow({
  provider,
  primary,
  connected,
  catalog,
  disabled,
  onSetup,
  refresh,
  sync,
}: {
  provider: ModelProvider;
  primary: boolean;
  connected: boolean;
  catalog: ModelCatalog;
  disabled: boolean;
  onSetup?: () => void;
  refresh: () => void;
  sync: ReturnType<typeof useProviderSync>;
}) {
  const label = PROVIDER_LABELS[provider];
  const choices = modelChoices(provider, catalog).filter((m) => m.selections.length);
  const busy = sync.isPending && sync.variables.provider === provider;

  const error = sync.isError && sync.variables.provider === provider;
  const count = choices.length;
  return (
    <li className="provider-row">
      <div className="provider-line">
        <div className="provider-title">
          <ProviderLogo provider={provider} />
          <div>
            <h3>{label}</h3>
            <div className="provider-state">
              {connected && (
                <>
                  <CircleCheck size={14} aria-hidden="true" />
                  Connected
                </>
              )}
              {primary && <span>{connected ? ' · ' : ''}Team default</span>}
              {!connected && !primary && 'Not connected'}
            </div>
          </div>
        </div>
        <div className="provider-actions">
          {connected && (
            <button
              className="button small"
              type="button"
              disabled={disabled}
              aria-label={'Refresh ' + label + ' models'}
              onClick={refresh}
            >
              {busy ? (
                <LoadingLabel>Refreshing…</LoadingLabel>
              ) : (
                <>
                  <RefreshCw size={14} aria-hidden="true" />
                  Refresh
                </>
              )}
            </button>
          )}
          {onSetup && (
            <button
              className="button small"
              type="button"
              disabled={disabled}
              onClick={onSetup}
              aria-label={(connected ? 'Manage ' : 'Add ') + label}
            >
              {connected ? 'Manage' : 'Add'}
            </button>
          )}
        </div>
      </div>
      {connected && (
        <div className="provider-models">
          {count > 0 ? (
            <details>
              <summary>
                <ChevronRight size={14} aria-hidden="true" />
                {count} {count === 1 ? 'model' : 'models'} in Bot settings
              </summary>
              <ul>
                {choices.map((choice) => (
                  <li key={choice.model}>{choice.label}</li>
                ))}
              </ul>
            </details>
          ) : (
            <p>
              No eligible models yet. Qualify a model in the shared tool catalog before using this
              provider.
            </p>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {sync.error.message}
        </p>
      )}
    </li>
  );
}
