import { useState } from 'react';
import { maxModelChoices, testCandidates } from '../../shared/contracts/model-shortlist';
import type { WorkflowSetupState, ModelTestIssue } from '../../shared/contracts/workflow-setup';
import { PROVIDER_LABELS } from './provider-logo';
import './provider-model-test.css';

const issueText: Record<ModelTestIssue, string> = {
  route: 'No route accepted the test request. Check your provider routing settings.',
  privacy:
    'Your provider’s data policy excludes this route. Review your account settings or choose a different model.',
  parameters: 'No route accepted the requested parameters. Tool support is still unknown.',
  access: 'The provider denied access to this model. Check your account permissions.',
  credits: 'Check your provider’s credits and spending limits before testing again.',
  rate: 'The provider is rate limiting requests. Wait before testing again.',
  service: 'The provider didn’t respond successfully. Wait before testing again.',
  tool: 'The model didn’t make the requested screenshot tool call. Try another model.',
  image:
    'The model didn’t return the expected tool call after the sample image. Try another model.',
  replay: 'The model didn’t use the previous tool result as expected. Try another model.',
  listing: 'The model couldn’t be confirmed in the latest list. Refresh from Connection settings.',
  limit: 'The test hit a token limit. Tool support is still unknown.',
  output_limit:
    'The model ran out of response tokens. You can test it again or choose another model.',
  context_limit:
    'The test input was too large for this model. Choose a model with a larger context window.',
  request: 'The provider rejected the test request. Tool support is still unknown.',
  schema: 'The provider rejected the bot’s tool definitions. Tool support is still unknown.',
  response: 'Bot Hub couldn’t read a complete response. Tool support is still unknown.',
  filtered: 'The provider filtered the test response. Tool support is still unknown.',
};

const progress = {
  computer: 'The test stopped at the first tool call.',
  coding_agent: 'The screenshot call worked. The test stopped while reading the image.',
  web_search: 'The screenshot and image checks passed. The test stopped at the final tool call.',
};

type Props = {
  result: WorkflowSetupState;
  saved: boolean;
  searchAvailable: boolean;
  onTest: (model: string) => void;
  onSettings: () => void;
};

export function ProviderModelTest({ result, saved, searchAvailable, onTest, onSettings }: Props) {
  const directory = result.directory;
  const failed = result.failedModel;
  const models = testCandidates(directory?.ids ?? [], result.candidateSearch);
  const issue = result.modelIssue;
  const limited = issue === 'limit' || issue === 'output_limit' || issue === 'context_limit';
  const retry = limited && issue !== 'context_limit' && failed ? failed : '';
  const [query, search] = useState(models.indexOf(retry) >= maxModelChoices ? retry : '');
  const [selected, choose] = useState(
    failed
      ? retry
      : (models.find((m) => !directory?.checks?.some((c) => c.model === m)) ?? models[0] ?? ''),
  );
  if (!directory) return null;
  const label = PROVIDER_LABELS[directory.provider];
  const matches = models.filter((m) => m.toLowerCase().includes(query.trim().toLowerCase()));
  const visible = matches.slice(0, maxModelChoices);
  const candidate = visible.includes(selected) ? selected : '';
  return (
    <>
      <h3>
        {limited
          ? 'Test incomplete'
          : failed
            ? 'Choose another model'
            : 'Test a ' + label + ' model'}
      </h3>
      <div className="provider-test-summary">
        <strong>
          {saved ? 'Your ' + label + ' key is saved.' : label + ' accepted your credentials.'}
        </strong>
        {failed ? (
          <p role="alert">
            <b>{failed}</b>
            {limited ? <br /> : ' didn’t pass the test. '}
            {limited && result.modelStep && progress[result.modelStep] + ' '}
            {issue
              ? issueText[issue]
              : 'The check couldn’t confirm tool support. You can try again or pick another model.'}
          </p>
        ) : (
          <p>Models that pass the tool and image test become available in Bot settings.</p>
        )}
      </div>
      {models.length > maxModelChoices && (
        <input
          type="search"
          aria-label="Search models"
          placeholder={'Search ' + models.length + ' models'}
          value={query}
          onChange={(event) => search(event.currentTarget.value)}
        />
      )}
      <small aria-live="polite">
        {matches.length === 0 ? (
          'No matches. Try a different name.'
        ) : (
          <>
            Showing {visible.length}
            {matches.length > visible.length ? ' of ' + matches.length : ''}{' '}
            {matches.length === 1 ? 'model' : 'models'},{' '}
            {directory.provider === 'openrouter'
              ? 'newest first. OpenRouter lists tool support for these models.'
              : 'ordered by version.'}
          </>
        )}
      </small>
      {visible.length > 0 && (
        <div className="test-model-list" role="radiogroup" aria-label="Model">
          {visible.map((model) => (
            <label key={model}>
              <input
                type="radio"
                name="test-model"
                checked={candidate === model}
                onChange={() => choose(model)}
              />
              <span>{model}</span>
              {failed === model ? (
                <small>{limited ? 'Incomplete' : 'Test failed'}</small>
              ) : directory.checks?.some((c) => c.model === model) ? (
                <small>Previously tested</small>
              ) : null}
            </label>
          ))}
        </div>
      )}
      <p>
        Each test sends up to three billable requests with a sample image. No bot data is sent and
        no sandbox starts.
      </p>
      {(!searchAvailable || directory.provider === 'openrouter') && (
        <details>
          <summary>How bots use this model</summary>
          {directory.provider === 'openrouter' && (
            <p>OpenRouter uses the tested provider route for future tasks.</p>
          )}
          {!searchAvailable && (
            <p>
              Web search is off. To enable it later, set BRAVE_SEARCH_API_KEY on the web service.
            </p>
          )}
        </details>
      )}
      <div className="workflow-buttons">
        <button type="button" className="underline" onClick={onSettings}>
          Connection settings
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!candidate}
          onClick={() => onTest(candidate)}
        >
          {candidate && candidate === failed ? 'Test again' : 'Test and connect'}
        </button>
      </div>
    </>
  );
}
