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
}: {
  provider: 'openai' | 'anthropic';
  state: WorkflowSetupState;
}) {
  const [environment, setEnvironment] = useState(state.identity?.suggestedEnvironmentId ?? '');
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
      <p>
        Use a short-lived identity from Render. You’ll need a Pro workspace or higher and admin
        access to {openai ? 'OpenAI' : 'Anthropic'}.
      </p>
      <div className="trust-guide">
        <h4>1. Allow this Workflow in {openai ? 'OpenAI' : 'Anthropic'}</h4>
        {step === 1 ? (
          <>
            <p>
              {openai ? (
                'Create an identity provider, then map the exact subject to a project service account.'
              ) : (
                <>
                  Create a{' '}
                  <a
                    href="https://platform.claude.com/settings/service-accounts"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Developer service account
                  </a>
                  . Add a custom OIDC issuer, then create a rule for that account using this exact
                  subject.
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
            {identity ? (
              <>
                <CopyClaim
                  label="Issuer URL"
                  value={'https://oidc.render.com/' + identity.workspaceId}
                />
                <CopyClaim
                  label="Audience"
                  value={openai ? 'api.openai.com' : 'api.anthropic.com'}
                />
                {subject ? <CopyClaim label="Subject" value={subject} /> : null}
                {!identity.environmentId && !state.subject && (
                  <label className="field">
                    Render environment URL or ID
                    <input
                      type="text"
                      value={environment}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="evm-…"
                      onChange={(event) => setEnvironment(event.target.value)}
                    />
                    <small>
                      {environment && !envId
                        ? 'Enter an environment URL, an evm- ID or default.'
                        : envId && envId === identity.suggestedEnvironmentId
                          ? 'Suggested from this app. If the Workflow is in another environment, paste its URL here.'
                          : 'Paste the URL of the Workflow’s environment settings. Use default only for a Workflow outside a project.'}
                    </small>
                  </label>
                )}
              </>
            ) : (
              <p>
                Follow the{' '}
                <a href="https://render.com/docs/oidc" target="_blank" rel="noopener noreferrer">
                  Render identity guide
                </a>{' '}
                for your issuer and exact subject.
              </p>
            )}
            <button className="button" type="button" onClick={() => setStep(2)}>
              I’ve set up trust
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
