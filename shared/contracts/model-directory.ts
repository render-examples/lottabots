import { isModelProvider, normalizeModelSelection, type ModelProvider } from './model-settings.ts';
import { isRecord, record } from './validation.ts';

export type ModelDirectory = { provider: ModelProvider; ids: string[] };
export const maxDirectorySize = 512;

// Never expose private fine-tune names, arbitrary aliases, routing presets or credential-like IDs.
export function publicModelId(provider: ModelProvider, value: unknown): string | undefined {
  if (typeof value !== 'string' || /(?:^|\/)(?:sk-|rnd-|rbk_|AIza|Bearer|eyJ)/i.test(value)) return;
  if (provider === 'openai' && !/^(?:gpt-|o\d)/.test(value)) return;
  if (provider === 'anthropic' && !value.startsWith('claude-')) return;
  if (
    /(?:^|[-/.])(?:realtime|audio|tts|transcribe|image|embedding|moderation|search-preview|deep-research|live|vision-preview)(?:[-/.]|$)/i.test(
      value,
    )
  )
    return;
  try {
    return normalizeModelSelection({ provider, model: value }).model;
  } catch {
    return;
  }
}

export function parseDirectory(raw: unknown): ModelDirectory {
  const { provider, ids } = record(raw);
  if (
    !isModelProvider(provider) ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > maxDirectorySize ||
    new Set(ids).size !== ids.length
  )
    throw Error('Invalid provider model list');
  return {
    provider,
    ids: ids.map((value: unknown) => {
      const id = publicModelId(provider, value);
      if (!id) throw Error('Invalid provider model');
      return id;
    }),
  };
}

export type ModelDirectories = Partial<Record<ModelProvider, ModelDirectory>>;
export function parseDirectories(raw: unknown): ModelDirectories {
  if (!isRecord(raw)) throw Error('Invalid provider directories');
  const directories: ModelDirectories = {};
  for (const [key, value] of Object.entries(raw)) {
    const directory = parseDirectory(value);
    if (key !== directory.provider) throw Error('Mismatched provider directory');
    directories[directory.provider] = directory;
  }
  return directories;
}
