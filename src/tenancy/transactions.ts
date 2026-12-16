import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

type Scope = { active: boolean; workspaceId: string | null; client: pg.PoolClient };
/** Serialize one workspace's in-memory transitions, not unrelated workspaces.
 * The ownership advisory lock stays on a separate, dedicated connection.
 */
export class TenantTransactions {
  private scope = new AsyncLocalStorage<Scope>();
  private tails = new Map<string | null, Promise<void>>();
  private pool: pg.Pool;
  constructor(
    config: pg.PoolConfig,
    privateAvailable: () => boolean,
    onFailure: (error: Error) => void,
  ) {
    this.pool = new pg.Pool({ ...config, max: 8, idleTimeoutMillis: 30_000 });
    this.pool.on('error', onFailure);
    this.available = privateAvailable;
  }
  private available: () => boolean;
  get workspaceId() {
    const scope = this.scope.getStore();
    return scope?.active ? scope.workspaceId : undefined;
  }
  async run<T>(workspaceId: string | null, fn: () => Promise<T>): Promise<T> {
    const current = this.scope.getStore();
    if (current?.active) {
      if (workspaceId !== null && current.workspaceId !== workspaceId)
        throw new Error('Cross-workspace transaction is forbidden');
      return fn();
    }
    const previous = this.tails.get(workspaceId);
    let release!: () => void;
    const tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(workspaceId, tail);
    await previous;
    let client: pg.PoolClient | undefined,
      scope: Scope | undefined,
      discard = false;
    try {
      if (!this.available())
        throw new Error('Tenant database unavailable; uncertain operations are not replayed');
      client = await this.pool.connect();
      if (!this.available()) throw new Error('Tenant database unavailable');
      scope = { active: true, workspaceId, client };
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.workspace_id',$1,true)", [workspaceId || '']);
      const result = await this.scope.run(scope, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (client)
        await client.query('ROLLBACK').catch(() => {
          discard = true;
        });
      throw error;
    } finally {
      if (scope) scope.active = false;
      client?.release(discard);
      release();
      if (this.tails.get(workspaceId) === tail) this.tails.delete(workspaceId);
    }
  }
  query<Row extends pg.QueryResultRow>(sql: string, values: unknown[] = []) {
    const scope = this.scope.getStore();
    if (!scope?.active) throw new Error('Tenant query requires a transaction');
    return scope.client.query<Row>(sql, values);
  }
  async close() {
    await Promise.all(this.tails.values());
    await this.pool.end();
  }
}
