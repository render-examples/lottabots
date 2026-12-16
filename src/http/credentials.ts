import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RouteContext } from './context.ts';
import { CredentialError } from '../credentials/validation.ts';
import { json } from './primitives.ts';
export async function credentialRoutes(
  context: Pick<RouteContext, 'lab' | 'requestData'>,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
) {
  const route =
    /^\/api\/bots\/([a-z0-9-]+)\/credentials(?:\/(setup|create|update|delete|reconcile))?$/.exec(
      path,
    );
  if (!route) return false;
  try {
    if (req.method === 'GET' && !route[2])
      return json(res, 200, await context.lab.credentials.state(route[1]));
    if (req.method === 'POST' && route[2])
      return json(
        res,
        200,
        await context.lab.credentials.operate(
          route[1],
          route[2],
          await context.requestData(req, 20000),
        ),
      );
    return json(res, 405, { error: 'Method not allowed' });
  } catch (error) {
    // Never reflect parsing errors or provider bodies containing user-submitted values.
    return json(res, 400, {
      error:
        error instanceof CredentialError
          ? error.message
          : 'Credential request failed. Stop the bot’s sandbox before making changes and check your access.',
      code: error instanceof CredentialError ? error.code : 'credential_request_failed',
    });
  }
}
