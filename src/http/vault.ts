import type { IncomingMessage, ServerResponse } from 'node:http';
import { CredentialError } from '../credentials/validation.ts';
import { botVault } from '../vault/runtime.ts';
import type { RouteContext } from './context.ts';
import { json } from './primitives.ts';
export async function vaultRoutes(
  context: Pick<RouteContext, 'lab' | 'requestData'>,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
) {
  const route =
    /^\/api\/bots\/([a-z0-9-]+)\/vault(?:\/(request|save|cancel|connect|disconnect|replace|review|delete|format))?$/.exec(
      path,
    );
  if (!route) return false;
  res.setHeader('Cache-Control', 'no-store');
  try {
    const vault = botVault(context.lab);
    if (req.method === 'GET' && !route[2]) return json(res, 200, await vault.state(route[1]));
    if (req.method === 'POST' && route[2])
      return json(
        res,
        200,
        await vault.operate(route[1], route[2], await context.requestData(req, 100000)),
      );
    return json(res, 405, { error: 'Method not allowed' });
  } catch (error) {
    return json(res, 400, {
      error:
        error instanceof CredentialError
          ? error.message
          : 'Secret request could not be confirmed. Refresh its saved state before continuing.',
      code: error instanceof CredentialError ? error.code : 'secret_request_failed',
    });
  }
}
