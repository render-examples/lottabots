import { createModelCredentials, validateModelAuthConfig } from './credentials.ts';
import { providerEnvironment } from './configuration.ts';
import { inspectProjectedIdentity } from './identity-diagnostics.ts';
import { readIdentityToken, type CredentialOptions } from './workload-identity.ts';
import { record } from '../../shared/contracts/validation.ts';

// Only the Workflow receives model credentials. Never return an upstream error,
// a token, or any of the provider's response body to the coordinator.
export async function testProviderConnection(input: unknown, options: CredentialOptions = {}) {
  const { provider, nonce, workflowId, workspaceId } = record(input);
  const source = options.env ?? process.env;
  if (
    (provider !== 'openai' && provider !== 'anthropic') ||
    typeof nonce !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(nonce) ||
    typeof workflowId !== 'string' ||
    !/^wfl-[a-z0-9]+$/.test(workflowId) ||
    typeof workspaceId !== 'string' ||
    !/^tea-[a-z0-9]+$/.test(workspaceId) ||
    (source.RENDER_SERVICE_ID && source.RENDER_SERVICE_ID !== workflowId) ||
    (source.RENDER_WORKSPACE_ID && source.RENDER_WORKSPACE_ID !== workspaceId)
  )
    throw Error('Invalid connection check');
  const result = { provider, nonce };
  if (source.MODEL_PROVIDER !== provider) return { ...result, status: 'missing' };
  const env = providerEnvironment(provider, source);
  let mode;
  try {
    mode = validateModelAuthConfig(env).mode;
  } catch {
    return { ...result, status: 'missing' };
  }
  let subject: string | undefined;
  // Inspect and exchange the same assertion, even if the projected file rotates.
  let assertion: Promise<string> | undefined;
  const readToken = (path: string) =>
    (assertion ??= (options.readToken ?? readIdentityToken)(path));
  let credentials;
  try {
    if (mode === 'workload-identity') {
      const claims = await inspectProjectedIdentity({
        ...options,
        readToken,
        env,
        provider,
        expectedIssuer: 'https://oidc.render.com/' + workspaceId,
      });
      if (
        !claims.sub.startsWith('workspace:' + workspaceId + ':environment:') ||
        !claims.sub.endsWith(':service:' + workflowId) ||
        !/^workspace:tea-[a-z0-9]+:environment:(default|evm-[a-z0-9]+):service:wfl-[a-z0-9]+$/.test(
          claims.sub,
        )
      )
        return { ...result, status: 'rejected' };
      subject = claims.sub;
    }
    credentials = createModelCredentials({ ...options, env, readToken });
    const headers = await credentials.getHeaders();
    if (mode === 'api-key') {
      // A local key check alone cannot establish that the provider accepts it.
      if (provider !== 'anthropic') throw Error();
      const response = await (options.fetch ?? fetch)(
        'https://api.anthropic.com/v1/models?limit=1',
        {
          headers: { ...headers, 'anthropic-version': '2023-06-01' },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        },
      );
      await response.body?.cancel();
      if (!response.ok) throw Error();
    }
    return { ...result, status: 'verified', subject };
  } catch {
    return { ...result, status: 'rejected', subject };
  } finally {
    credentials?.invalidate();
  }
}
