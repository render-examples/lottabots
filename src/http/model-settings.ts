import { selectableCatalog } from '../providers/catalog.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RouteContext } from './context.ts';
import { json } from './primitives.ts';

export async function modelSettingsRoutes(
  { store, owned, requestData }: Pick<RouteContext, 'store' | 'owned' | 'requestData'>,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<boolean> {
  if (path === '/api/model-catalog' && req.method === 'GET')
    return json(res, 200, await owned(() => selectableCatalog(store.modelCatalog)));
  if (path !== '/api/model-settings') return false;
  if (req.method === 'GET') return json(res, 200, await owned(() => store.modelSettings()));
  if (req.method === 'POST') {
    const input = await requestData(req, 2000);
    return json(res, 200, await owned(() => store.updateModelSettings(input)));
  }
  return false;
}
