import { record } from '../../shared/contracts/validation.ts';
import { isModelProvider } from '../../shared/contracts/model-settings.ts';
import { ownerId } from '../credentials/validation.ts';

// Only nonsecret deployment settings belong in the installation record.
export function deploymentSettings(input: unknown) {
  const { workspaceId, provider } = record(input);
  if (!isModelProvider(provider)) throw Error('Choose a supported provider');
  return { workspaceId: ownerId(workspaceId), provider };
}
