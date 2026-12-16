import type { ModelProvider, ModelSelection } from './model-settings.ts';

export const MODEL_INTENSITIES = ['low', 'medium', 'high'] as const;
export type ModelIntensity = (typeof MODEL_INTENSITIES)[number];
export const INTENSITY_LABELS: Record<ModelIntensity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};
export type ModelOption = {
  model: string;
  label: string;
  description: string;
  intensities: readonly ModelIntensity[];
};
const reasoning = MODEL_INTENSITIES;
/** Deliberately small product menu, reviewed 2026-11-12. These are candidates, not live qualifications. */
export const MODEL_OPTIONS: Record<ModelProvider, readonly ModelOption[]> = {
  openai: [
    {
      model: 'gpt-6.1-sol',
      label: 'GPT-6.1 Sol',
      description: 'Complex tasks and coding',
      intensities: reasoning,
    },
    {
      model: 'gpt-6-astra',
      label: 'GPT-6 Astra',
      description: 'Deep analysis and demanding work',
      intensities: reasoning,
    },
    {
      model: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      description: 'Visual reasoning and computer tasks',
      intensities: reasoning,
    },
    {
      model: 'gpt-6-sol',
      label: 'GPT-6 Sol',
      description: 'Previous-generation general purpose',
      intensities: reasoning,
    },
    {
      model: 'gpt-6-luna',
      label: 'GPT-6 Luna',
      description: 'Fast, focused tasks',
      intensities: reasoning,
    },
  ],
  anthropic: [
    {
      model: 'claude-sonnet-5-5',
      label: 'Claude Sonnet 5.5',
      description: 'Everyday work and coding',
      intensities: reasoning,
    },
    {
      model: 'claude-opus-5-5',
      label: 'Claude Opus 5.5',
      description: 'Complex reasoning and larger projects',
      intensities: reasoning,
    },
    {
      model: 'claude-haiku-5-5',
      label: 'Claude Haiku 5.5',
      description: 'Fast, lightweight tasks',
      intensities: reasoning,
    },
    {
      model: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      description: 'Previous-generation balanced model',
      intensities: reasoning,
    },
    {
      model: 'claude-haiku-4-5',
      label: 'Claude Haiku 4.5',
      description: 'Previous-generation fast model',
      intensities: [],
    },
  ],
  openrouter: [
    {
      model: 'openai/gpt-5.2',
      label: 'GPT-5.2',
      description: 'OpenAI · General purpose and reasoning',
      intensities: reasoning,
    },
    {
      model: 'anthropic/claude-sonnet-4.6',
      label: 'Claude Sonnet 4.6',
      description: 'Anthropic · Balanced work and coding',
      intensities: reasoning,
    },
    {
      model: 'google/gemini-3.1-pro-preview',
      label: 'Gemini 3.1 Pro Preview',
      description: 'Google · Multimodal reasoning',
      intensities: reasoning,
    },
  ],
  gemini: [
    {
      model: 'gemini-3.8-flash',
      label: 'Gemini 3.8 Flash',
      description: 'Latest model for coding and agent tasks',
      intensities: reasoning,
    },
    {
      model: 'gemini-3.7-flash',
      label: 'Gemini 3.7 Flash',
      description: 'Previous-generation agent model',
      intensities: reasoning,
    },
    {
      model: 'gemini-3.6-flash',
      label: 'Gemini 3.6 Flash',
      description: 'General purpose multimodal model',
      intensities: reasoning,
    },
  ],
};
export function modelOption(provider: ModelProvider, model: string) {
  return MODEL_OPTIONS[provider].find((option) => option.model === model);
}
export function modelLabel(selection: Pick<ModelSelection, 'provider' | 'model'>) {
  return modelOption(selection.provider, selection.model)?.label ?? selection.model;
}
export function modelIntensity(
  value: unknown,
  provider: ModelProvider,
  model: string,
): ModelIntensity | undefined {
  if (value === undefined) return undefined;
  const supported = modelOption(provider, model)?.intensities;
  if (typeof value !== 'string' || !supported?.some((level) => level === value))
    throw new Error('This model does not support the selected intensity');
  return supported.find((level) => level === value);
}
