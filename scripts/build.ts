import { rm } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
// Validate the actual provider requests before replacing any generated output.
// These contract tests use synthetic responses and never access model credentials.
const contracts = spawnSync('npm', ['run', 'check:agent-contracts'], { stdio: 'inherit' });
if (contracts.status !== 0) process.exit(contracts.status ?? 1);
// Nitro can retain removed public assets between builds. Clear only generated
// output so a legacy index.html cannot shadow the current Start route.
await rm(new URL('../.output/', import.meta.url), { recursive: true, force: true });
const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 1));
