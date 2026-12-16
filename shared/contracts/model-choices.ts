import { MODEL_OPTIONS, type ModelOption } from './model-options.ts';
import type { ModelCatalog } from './model-catalog.ts';
import type { ModelProvider, ModelSelection } from './model-settings.ts';
export type ModelChoice = ModelOption & { selections: ModelSelection[] };
/** UI and settings validation use exact qualified variants; no invented capability passes. */
export function modelChoices(provider: ModelProvider, catalog: ModelCatalog): ModelChoice[] {
  return MODEL_OPTIONS[provider].map((option) => ({
    ...option,
    selections:
      catalog.mode === 'shared-v1'
        ? catalog.models
            .filter((model) => model.provider === provider && model.model === option.model)
            .map(({ provider, model, intensity }) => ({
              provider,
              model,
              ...(intensity === undefined ? {} : { intensity }),
            }))
        : ['openai', 'anthropic'].includes(provider)
          ? [
              { provider, model: option.model },
              ...option.intensities.map((intensity) => ({
                provider,
                model: option.model,
                intensity,
              })),
            ]
          : [],
  }));
}
