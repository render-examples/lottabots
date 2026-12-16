import type { IncomingMessage, ServerResponse } from 'node:http';
import { record } from '../../shared/contracts/validation.ts';
import type { CommandResult } from '../session.ts';
export const stringField = (value: unknown, name: string): string => {
  if (typeof value !== 'string') throw new Error(`${name} must be a string`);
  return value;
};
export const optionalString = (value: unknown, name: string): string | undefined =>
  value === undefined ? undefined : stringField(value, name);
export const booleanField = (value: unknown, name: string): boolean => {
  if (typeof value !== 'boolean') throw new Error(`${name} must be a boolean`);
  return value;
};
export const optionalBoolean = (value: unknown, name: string): boolean | undefined =>
  value === undefined ? undefined : booleanField(value, name);
export const commandResult = (value: unknown): CommandResult => {
  const result = record(value);
  for (const key of ['error', 'jpeg', 'text'])
    if (result[key] !== undefined && typeof result[key] !== 'string')
      throw new Error('Invalid command result');
  for (const key of ['x', 'y'])
    if (result[key] !== undefined && typeof result[key] !== 'number')
      throw new Error('Invalid command result');
  return result as CommandResult;
};
export const stringArray = (value: unknown): string[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item: unknown) => typeof item === 'string'))
    throw new Error('Artifact IDs must be strings');
  return value as string[];
};
export const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
  return true;
};
export async function body(req: IncomingMessage, limit = 6_000_000) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const item of req) {
    const chunk = Buffer.isBuffer(item) ? item : Buffer.from(String(item));
    size += chunk.length;
    if (size > limit) throw new Error('Request exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export const data = async (req: IncomingMessage, limit?: number): Promise<unknown> =>
  JSON.parse((await body(req, limit)).toString() || '{}');

export function end(res: ServerResponse, content?: Buffer) {
  res.end(content);
  return true;
}
