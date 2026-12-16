import { isRecord } from '../../shared/contracts/validation.ts';
import type { CredentialMetadata } from '../../shared/contracts/bot-credentials.ts';
import { CredentialError, fail, groupId, ownerId, credentialId, metadata } from './validation.ts';
export type RenderGroup = { id: string; ownerId: string; name: string; isDefault: boolean };
export class CredentialClient {
  readonly ownerId: string;
  #token: string;
  #fetch: typeof fetch;
  constructor({
    workspaceId = process.env.RENDER_WORKSPACE_ID,
    token = process.env.RENDER_API_KEY,
    fetch: transport = fetch,
  }: { workspaceId?: string; token?: string; fetch?: typeof fetch } = {}) {
    this.ownerId = ownerId(workspaceId);
    if (!token) fail('setup_required', 'Render API access is not configured.');
    this.#token = token;
    this.#fetch = transport;
  }
  async #request(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.#fetch(`https://api.render.com/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.#token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      fail(
        method === 'GET' ? 'broker_unavailable' : 'outcome_unknown',
        method === 'GET'
          ? 'Render credential access could not be checked.'
          : 'Render may have accepted the change. It was not retried. Review its state before continuing.',
      );
    }
    if (!response.ok) {
      // Do not forward upstream errors, which can echo submitted secret values.
      await response.body?.cancel();
      const code =
        response.status === 404
          ? 'broker_not_available'
          : response.status === 401 || response.status === 403
            ? 'broker_forbidden'
            : method === 'GET'
              ? 'broker_unavailable'
              : 'outcome_unknown';
      throw new CredentialError(
        code,
        response.status === 404
          ? 'Credential brokering is unavailable for this group. Check the sandbox_credentials_enabled workspace flag.'
          : response.status === 401 || response.status === 403
            ? 'The Render key cannot manage credentials in this workspace.'
            : 'Render could not confirm the operation. No automatic retry was made.',
      );
    }
    if (response.status === 202 || response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      fail(
        method === 'GET' ? 'invalid_response' : 'outcome_unknown',
        'Render returned an unreadable response.',
      );
    }
  }
  #group(value: unknown): RenderGroup {
    if (
      !isRecord(value) ||
      value.ownerId !== this.ownerId ||
      typeof value.name !== 'string' ||
      typeof value.isDefault !== 'boolean'
    )
      fail('group_ownership', 'Sandbox group does not belong to this Render workspace.');
    return {
      id: groupId(value.id),
      ownerId: this.ownerId,
      name: value.name,
      isDefault: value.isDefault === true,
    };
  }
  async groups(): Promise<RenderGroup[]> {
    const result: RenderGroup[] = [];
    let cursor = '';
    for (let page = 0; page < 100; page++) {
      const data = await this.#request(
        `/sandbox-groups?ownerId=${this.ownerId}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      if (!Array.isArray(data)) fail('invalid_response', 'Invalid Render group response.');
      for (const entry of data) {
        if (!isRecord(entry)) fail('invalid_response', 'Invalid Render group response.');
        result.push(this.#group(entry.sandboxGroup));
      }
      if (data.length < 100) return result;
      const last: unknown = data.at(-1);
      if (!isRecord(last) || typeof last.cursor !== 'string' || last.cursor === cursor)
        fail('invalid_response', 'Invalid Render group pagination.');
      cursor = last.cursor;
    }
    fail('invalid_response', 'Too many Render sandbox groups to reconcile safely.');
  }
  async group(id: string) {
    return this.#group(await this.#request(`/sandbox-groups/${groupId(id)}`));
  }
  async privateGroup(id: string, expectedName: string) {
    const group = await this.group(id);
    if (group.name !== expectedName || group.isDefault)
      fail('group_ownership', 'This bot requires its own non-default sandbox group.');
    return group;
  }
  async createGroup(name: string) {
    return this.#group(
      await this.#request('/sandbox-groups', 'POST', {
        ownerId: this.ownerId,
        name,
        region: 'oregon',
      }),
    );
  }
  async credentials(id: string): Promise<CredentialMetadata[]> {
    await this.group(id);
    const data = await this.#request(`/sandbox-groups/${groupId(id)}/credentials`);
    if (!Array.isArray(data) || data.length > 25)
      fail('invalid_response', 'Invalid credential response.');
    return data.map(metadata);
  }
  async assertEmptyGroup(id: string): Promise<void> {
    if ((await this.credentials(id)).length)
      fail(
        'group_ownership',
        'Shared sandbox groups must contain no credentials, including disabled credentials.',
      );
  }
  async save(id: string, config: CredentialMetadata, value: string | undefined, create: boolean) {
    await this.group(id);
    const { id: key, ...fields } = config;
    await this.#request(
      `/sandbox-groups/${groupId(id)}/credentials${create ? '' : `/${credentialId(key)}`}`,
      create ? 'POST' : 'PATCH',
      { ...(create ? { id: key } : {}), ...fields, ...(value === undefined ? {} : { value }) },
    );
  }
  async remove(id: string, key: string) {
    await this.group(id);
    await this.#request(
      `/sandbox-groups/${groupId(id)}/credentials/${credentialId(key)}`,
      'DELETE',
    );
  }
}
