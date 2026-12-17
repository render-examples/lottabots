import type { ModelProvider } from './model-settings.ts';

export type CredentialMode = 'api-key' | 'workload-identity' | 'existing';
type Fields = Record<string, string>;
export const workflowFields: Record<ModelProvider, Partial<Record<CredentialMode, Fields>>> = {
  openai: {
    'workload-identity': {
      OPENAI_IDENTITY_PROVIDER_ID: 'Identity provider ID',
      OPENAI_SERVICE_ACCOUNT_ID: 'Service account ID',
    },
  },
  anthropic: {
    'api-key': { ANTHROPIC_API_KEY: 'API key' },
    'workload-identity': {
      ANTHROPIC_FEDERATION_RULE_ID: 'Federation rule ID',
      ANTHROPIC_ORGANIZATION_ID: 'Organization ID',
      ANTHROPIC_SERVICE_ACCOUNT_ID: 'Service account ID',
      ANTHROPIC_WORKSPACE_ID: 'Anthropic workspace ID',
    },
  },
  gemini: { 'api-key': { GEMINI_API_KEY: 'API key' } },
  openrouter: { 'api-key': { OPENROUTER_API_KEY: 'API key' } },
};
export type WorkflowSetupState = {
  commit: string;
  slug: string;
  revision: string;
  status: 'idle' | 'saving' | 'building' | 'registering' | 'ready' | 'failed' | 'uncertain';
};
