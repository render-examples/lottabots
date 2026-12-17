import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePrivateApi } from './private-session';
import { useWorkflowStatus } from './workflow-setup';

export function RefreshModels() {
  const workflow = useWorkflowStatus(),
    client = useQueryClient(),
    request = usePrivateApi();
  const [started, setStarted] = useState(false),
    [error, setError] = useState(false);
  const state = workflow.data;
  const [submitting, setSubmitting] = useState(false);
  const checking = submitting || state?.connection === 'checking';
  useEffect(() => {
    if (started && state?.connection === 'verified' && state.directory)
      void client.invalidateQueries({ queryKey: ['model-catalog'] });
  }, [started, state, client]);
  if (!state) return null;
  async function refresh() {
    if (!state || checking) return;
    setSubmitting(true);
    setStarted(false);
    setError(false);
    try {
      const result = await request('/api/team/workflow', {
        action: 'test',
        revision: state.revision,
      });
      client.setQueryData(['team-workflow'], result);
      setStarted(true);
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="owner-action">
      <button
        type="button"
        className="button"
        disabled={checking || workflow.isFetching}
        onClick={() => void refresh()}
      >
        {checking ? 'Refreshing models…' : 'Refresh models'}
      </button>
      <p role="status">
        {error || workflow.isError
          ? 'Could not confirm the refresh. Check the Workflow run in Render.'
          : checking
            ? 'Checking available models…'
            : started
              ? state.directory
                ? 'Model list updated. Choose a model in Settings → AI defaults.'
                : 'No list returned. Check model listing permissions and the Workflow release. Your default is unchanged.'
              : 'Runs a short Workflow check. Your team default stays the same.'}
      </p>
    </div>
  );
}
