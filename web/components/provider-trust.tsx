import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { WorkflowSetupState } from '../../shared/contracts/workflow-setup';
import {
  providerIdPattern,
  validProviderId,
  workflowFields,
} from '../../shared/contracts/workflow-setup';

function CopyClaim({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState('');
  return (
    <div className="trust-claim">
      <strong>{label}</strong>
      <code>{value}</code>
      <button
        className="button"
        type="button"
        aria-label={'Copy ' + label}
        title={'Copy ' + label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setMessage('Copied');
          } catch {
            setMessage('Select and copy the value manually.');
          }
        }}
      >
        {message === 'Copied' ? <Check size={15} /> : <Copy size={15} />}
      </button>
      {message && <small role="status">{message}</small>}
    </div>
  );
}

function environmentFrom(value: string) {
  const trimmed = value.trim();
  if (trimmed === 'default' || /^evm-[a-z0-9]{20}$/.test(trimmed)) return trimmed;
  if (!URL.canParse(trimmed)) return;
  const url = new URL(trimmed);
  if (url.origin !== 'https://dashboard.render.com') return;
  return url.pathname.match(/\/(evm-[a-z0-9]{20})(?:\/|$)/)?.[1];
}

export function ProviderTrust({
  provider,
  state,
  environment,
  setEnvironment,
}: {
  provider: 'openai' | 'anthropic';
  state: WorkflowSetupState;
  environment: string;
  setEnvironment: (value: string) => void;
}) {
  const [step, setStep] = useState(1);
  const identity = state.identity;
  const openai = provider === 'openai';
  const envId = identity?.environmentId ?? environmentFrom(environment);
  const subject =
    state.subject ??
    (identity && envId
      ? 'workspace:' +
        identity.workspaceId +
        ':environment:' +
        envId +
        ':service:' +
        identity.workflowId
      : undefined);
  const consoleUrl = openai
    ? 'https://platform.openai.com/settings/organization/security/workload-identity-provider'
    : 'https://platform.claude.com/settings/workload-identity-federation';
  return (
    <>
      <div className="trust-guide">
        <h4>1. Allow this Workflow in {openai ? 'OpenAI' : 'Anthropic'}</h4>
        {step === 1 ? (
          <>
            {identity ? (
              <>
                <div className="subject-panel">
                  {subject ? (
                    <>
                      <CopyClaim label="Subject" value={subject} />
                      <p>
                        {openai ? (
                          <>
                            In the service account mapping, match the <code>sub</code> claim to this
                            entire value.
                          </>
                        ) : (
                          <>
                            Paste this value into <strong>Subject pattern</strong> in the federation
                            rule. It gives access only to this Workflow.
                          </>
                        )}
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>Workflow subject</strong>
                      <p>
                        Open{' '}
                        <a
                          href={'https://dashboard.render.com/wf/' + identity.workflowId}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {state.slug} in Render
                        </a>
                        , click the environment name at the top, then paste that page’s URL below to
                        get the subject.
                      </p>
                    </>
                  )}
                  {!identity.environmentId && !state.subject && (
                    <label className="field">
                      Render environment URL or ID
                      <input
                        type="text"
                        value={environment}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://dashboard.render.com/project/…"
                        onChange={(event) => setEnvironment(event.target.value)}
                      />
                      {environment && !envId ? (
                        <small>Enter an environment URL, an evm- ID or default.</small>
                      ) : envId && envId === identity.suggestedEnvironmentId ? (
                        <small>
                          Suggested from this app. If the Workflow is in another environment, paste
                          its URL here.
                        </small>
                      ) : !envId ? (
                        <small>Use default only for a Workflow outside a project.</small>
                      ) : null}
                    </label>
                  )}
                </div>
                <CopyClaim
                  label="Issuer URL"
                  value={'https://oidc.render.com/' + identity.workspaceId}
                />
                <CopyClaim
                  label="Audience"
                  value={openai ? 'api.openai.com' : 'api.anthropic.com'}
                />
              </>
            ) : (
              <a href="https://render.com/docs/oidc" target="_blank" rel="noopener noreferrer">
                Find your Workflow subject and issuer in Render
              </a>
            )}
            <p>
              {openai ? (
                <>
                  In OpenAI Security, create a workload identity provider with the issuer and
                  audience above. Add a mapping for your project service account using the subject.
                </>
              ) : (
                <>
                  Ask an Anthropic admin to create a{' '}
                  <a
                    href="https://platform.claude.com/settings/service-accounts"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Developer service account
                  </a>
                  , add the issuer and create a federation rule. You can also use an API key in
                  Render below.
                </>
              )}
            </p>
            <a
              className="trust-console"
              href={consoleUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open {openai ? 'OpenAI security settings' : 'Claude Console'}{' '}
              <ExternalLink size={14} />
            </a>
            <small>
              Requires Render Pro or higher and access to{' '}
              {openai ? 'OpenAI organization security' : 'Anthropic admin'} settings.
            </small>
            <button className="button" type="button" onClick={() => setStep(2)}>
              Continue to provider IDs
            </button>
          </>
        ) : (
          <button type="button" className="underline" onClick={() => setStep(1)}>
            Show trust settings
          </button>
        )}
      </div>
      {step === 2 && (
        <div className="trust-guide">
          <h4>2. Enter the IDs from {openai ? 'OpenAI' : 'Anthropic'}</h4>
          <p>
            {openai
              ? 'Find the service account’s User ID under People.'
              : 'Find the rule under Rules and the other IDs in your Claude Console settings.'}{' '}
            Only enter IDs here. Keep API keys in Render.
          </p>
          {Object.entries(workflowFields[provider] ?? {}).map(([name, label]) => (
            <label key={name} className="field">
              {label}
              <input
                name={name}
                type="text"
                required
                autoComplete="off"
                spellCheck={false}
                maxLength={160}
                pattern={providerIdPattern.replace('_-', '_\\-')}
                onChange={(event) => {
                  const el = event.currentTarget;
                  el.setCustomValidity(
                    !el.value || validProviderId(el.value)
                      ? ''
                      : 'Enter a provider ID. Never paste an API key here.',
                  );
                }}
              />
            </label>
          ))}
          <p>
            Save these IDs on <strong>{state.slug}</strong> and release the Workflow. Bot tasks stay
            off.
          </p>
          <button className="button primary">Save IDs and release</button>
        </div>
      )}
    </>
  );
}
