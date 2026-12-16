import { useState } from 'react';
import { Check, Copy, ArrowRight } from 'lucide-react';
import type { ModelProvider } from '../../shared/contracts/model-settings';
import { api } from '../lib/api';
import { Avatar, Logo } from './ui';
import './team.css';

function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return (
    'rbk_' +
    btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  );
}
async function subject(key: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('');
}
export function CopyValue({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState('');
  return (
    <div className="team-copy">
      <input aria-label={label} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="button"
        onClick={() =>
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(value))
            .then(
              () => setState('Copied'),
              () => setState('Select and copy the text manually.'),
            )
        }
      >
        {state === 'Copied' ? <Check size={16} /> : <Copy size={16} />}
        {state === 'Copied' ? 'Copied' : 'Copy'}
      </button>
      {state && state !== 'Copied' && <small role="status">{state}</small>}
    </div>
  );
}
const providers: Record<ModelProvider, string> = {
  anthropic: 'Anthropic · ANTHROPIC_API_KEY with MODEL_AUTH_MODE=api-key, or workload identity',
  openai: 'OpenAI · workload identity with a service account and managed token file',
  gemini: 'Gemini · GEMINI_API_KEY and a qualified shared-v1 model',
  openrouter: 'OpenRouter · OPENROUTER_API_KEY and a qualified shared-v1 publisher/model',
};
export function TeamSetup({
  provider,
  invite,
  onSignedIn,
  onCancel,
}: {
  provider?: ModelProvider;
  invite?: string;
  onSignedIn: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(''),
    [company, setCompany] = useState(''),
    [code, setCode] = useState('');
  const [key] = useState(newKey),
    [saved, setSaved] = useState(false),
    [step, setStep] = useState(0);
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const owner = !!provider;
  const steps = owner
    ? ['Name your team', 'Save your key', 'Connect your Workflow']
    : ['Your profile', 'Save your key', 'Open your hub'];
  async function submit() {
    if (pending) return;
    setError('');
    if (step === 0) {
      setStep(1);
      return;
    }
    setPending(true);
    try {
      if (step === 1) {
        const profile = { name: name.trim(), subject: await subject(key) };
        if (owner)
          await api('/api/setup', { ...profile, code: code.trim(), company: company.trim() });
        else await api('/api/auth/join', { ...profile, invite });
        setCode('');
        setStep(2);
      } else {
        if (!(await fetch('/healthz', { cache: 'no-store' })).ok)
          throw Error('Your hub is still starting. Wait a few seconds and open it again.');
        await api('/login', { password: key });
        onSignedIn();
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not confirm setup. Try signing in with your saved key.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="sign-in">
      <header>
        <Logo />
      </header>
      <main className="login-layout team-layout">
        <section className="login-intro">
          <div className="login-companions">
            <Avatar name="Pip" botId="welcome-pip" />
            <Avatar name="Miso" botId="welcome-miso" />
            <Avatar name="Nova" botId="welcome-nova" />
          </div>
          <h1>{owner ? 'Set up Render Bots' : 'Join your team'}</h1>
          <p>
            {owner
              ? 'One installation for your team. A private Bot Hub for each person.'
              : 'You’ll get your own bots, files and conversations. Your teammates can share bots with you.'}
          </p>
          <ol className="team-progress">
            {steps.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined}>
                <span>{i < step ? <Check size={14} /> : i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </section>
        <form
          className="login-card team-card"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="label">Step {step + 1} of 3</p>
          <h2>{steps[step]}</h2>
          {step === 0 && (
            <>
              {owner && (
                <>
                  <label className="field">
                    Setup code
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      minLength={32}
                      maxLength={256}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <small>
                      In the Render Dashboard, open render-bots-team → Environment and copy
                      SETUP_CODE.
                    </small>
                  </label>
                  <label className="field">
                    Team name
                    <input
                      required
                      maxLength={100}
                      value={company}
                      autoComplete="organization"
                      onChange={(e) => setCompany(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="field">
                Your name
                <input
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {!owner && (
                <p>
                  This invitation works once. Only continue if you recognize the team that sent it.
                </p>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <p>
                Save this personal sign-in key in your password manager. You’ll need it each time
                you sign in. Nobody on your team can retrieve it.
              </p>
              <CopyValue label="Personal sign-in key" value={key} />
              <label className="team-confirm">
                <input
                  type="checkbox"
                  required
                  checked={saved}
                  onChange={(e) => setSaved(e.target.checked)}
                />
                I saved my key
              </label>
              <p>
                {owner
                  ? 'This initializes the empty database and makes you the owner of ' +
                    company +
                    '. Tasks stay off until you enable them.'
                  : 'Accepting this invitation creates a private Hub for ' + name + '.'}
              </p>
            </>
          )}
          {step === 2 &&
            (provider ? (
              <>
                <p>
                  Your team is ready. Open Settings → Team invitations to invite teammates. To run
                  tasks, configure render-bots-tasks in the Render Dashboard.
                </p>
                <div className="field">
                  RELAY_URL
                  <CopyValue value={window.location.origin} label="Workflow relay URL" />
                </div>
                <p>
                  <strong>Selected provider</strong>
                  <br />
                  {providers[provider]}
                </p>
                <details>
                  <summary>Other supported providers</summary>
                  {Object.entries(providers)
                    .filter(([id]) => id !== provider)
                    .map(([id, line]) => (
                      <p key={id}>{line}</p>
                    ))}
                </details>
                <p>
                  Keep credentials on the Workflow. Follow the README to release it, verify your
                  model and enable execution.
                </p>
              </>
            ) : (
              <p>Your account is ready. Use the key you saved to sign in on other devices.</p>
            ))}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className="button primary"
            disabled={
              pending ||
              (step === 0 && (!name.trim() || (owner && !company.trim()))) ||
              (step === 1 && !saved)
            }
          >
            {pending
              ? 'Working…'
              : step === 0
                ? 'Continue'
                : step === 1
                  ? owner
                    ? 'Create team'
                    : 'Accept invitation'
                  : 'Open Bot Hub'}
            <ArrowRight size={16} />
          </button>
          {step === 1 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setStep(0);
                setError('');
              }}
            >
              Back
            </button>
          )}
          {!owner && step < 2 && (
            <button type="button" onClick={onCancel} disabled={pending}>
              Sign in instead
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
