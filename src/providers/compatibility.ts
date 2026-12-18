import { randomInt, randomUUID } from 'node:crypto';
import type { TranscriptMessage, ModelInput, ModelResult } from '../../shared/contracts/model.ts';
import { record, isRecord } from '../../shared/contracts/validation.ts';
import { readResponseJson } from '../http/response-body.ts';
import { diagnosticTools } from './tool-diagnostics.ts';
import { createModelClient } from './model.ts';
import type { ExecutionProfile } from '../../shared/contracts/execution-profile.ts';
const squares = [
  {
    color: 'red',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAAxElEQVR42u3RMQ0AAAjAsPk3DTLgaDIFa1M6zAIAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABAADAAgAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAjAixYgaMOy89oM6gAAAABJRU5ErkJggg==',
  },
  {
    color: 'blue',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAAxElEQVR42u3RMQ0AAAjAsPk3DTLgaDIFazU6zQIAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABAADAAgAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAjAgxaY6MOyPWy6nwAAAABJRU5ErkJggg==',
  },
];
export async function toolRoute(
  model: string,
  headers: Record<string, string>,
  request: typeof fetch = fetch,
) {
  const response = await request('https://openrouter.ai/api/v1/models/' + model + '/endpoints', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error();
  const { endpoints } = record(record(await readResponseJson(response, 1048576)).data);
  if (!Array.isArray(endpoints)) throw Error();
  for (const entry of endpoints as unknown[]) {
    if (
      isRecord(entry) &&
      entry.model_id === model &&
      entry.status === 0 &&
      Array.isArray(entry.supported_parameters) &&
      entry.supported_parameters.includes('tools') &&
      typeof entry.tag === 'string' &&
      /^[a-z0-9][a-z0-9._/-]{0,119}$/.test(entry.tag) &&
      !Object.values(headers).some((h) => entry.tag === h.replace(/^Bearer /, ''))
    )
      return entry.tag;
  }
  throw Error('No pinned tool route');
}
// Exercise the same tool definitions and transcript serialization used during a
// task. No user messages, tool executors, sandbox or checkpoint writes.
export async function exerciseTools(
  client: (input: ModelInput) => Promise<ModelResult>,
  provider: string,
  profile: ExecutionProfile,
) {
  const tools = diagnosticTools(provider, profile);
  const square = squares[randomInt(squares.length)];
  const token = randomUUID();
  const system =
    'Compatibility test. Use exactly one tool per turn. First call computer with action screenshot. Then read the solid color in its result and call coding_agent with just the lowercase color name as prompt. Finally call web_search with the exact string returned by coding_agent as query. All tools are simulated.';
  const messages: TranscriptMessage[] = [
    { role: 'user', content: [{ type: 'text', text: 'Start the test now.' }] },
  ];
  for (const [name, field, value] of [
    ['computer', 'action', 'screenshot'],
    ['coding_agent', 'prompt', square.color],
    ['web_search', 'query', token],
  ]) {
    if (!tools.some((t) => t.name === name)) throw Error();
    const result = await client({
      system,
      messages: structuredClone(messages),
      tools,
      maxOutputTokens: 1024,
    });
    const calls = result.content.filter((b) => b.type === 'tool_use');
    const call = calls[0];
    if (calls.length !== 1 || !call.id || call.name !== name || call.input[field] !== value)
      throw Error('Tool check failed');
    messages.push(
      { role: 'assistant', content: result.content, modelMessages: result.modelMessages },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: call.id,
            content:
              name === 'computer'
                ? [
                    {
                      type: 'image',
                      source: { type: 'base64', media_type: 'image/png', data: square.data },
                    },
                  ]
                : token,
          },
        ],
      },
    );
  }
}
export async function probeModel(
  provider: 'gemini' | 'openrouter',
  model: string,
  headers: Record<string, string>,
  env: NodeJS.ProcessEnv,
  request?: typeof fetch,
) {
  const upstream = provider === 'openrouter' ? await toolRoute(model, headers, request) : undefined;
  const profile: ExecutionProfile = {
    version: 1,
    adapterVersion: 1,
    tools: 'shared-v1',
    coding: 'builtin-v1',
    search: 'brave-v1',
    qualificationId: '0'.repeat(64),
    ...(upstream ? { upstream } : {}),
  };
  const client = createModelClient({
    env,
    fetch: request,
    selection: { provider, model, executionProfile: profile },
  });
  await exerciseTools(client, provider, profile);
  return { probeVersion: 1, checkedModel: model, ...(upstream ? { upstream } : {}) };
}
