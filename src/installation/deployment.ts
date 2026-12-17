import { parseDirectory } from '../../shared/contracts/model-directory.ts';
import { record } from '../../shared/contracts/validation.ts';
import { isModelProvider } from '../../shared/contracts/model-settings.ts';
import { ownerId } from '../credentials/validation.ts';

// Only nonsecret deployment settings belong in the installation record.
export function deploymentSettings(input: unknown) {
  const { workspaceId, provider, model, directory: raw } = record(input);
  if (!isModelProvider(provider)) throw Error('Choose a supported provider');
  if (raw === undefined && model === undefined)
    return { workspaceId: ownerId(workspaceId), provider };
  const directory = parseDirectory(raw);
  if (
    directory.provider !== provider ||
    typeof model !== 'string' ||
    !directory.ids.includes(model)
  )
    throw Error('Invalid team model');
  return { workspaceId: ownerId(workspaceId), provider, model, directory };
}
