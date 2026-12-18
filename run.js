import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2];

if (!['dev', 'server'].includes(mode)) {
  throw new Error('Usage: node run.js <dev|server>');
}

const dataDir = path.join(rootDir, 'runtime-data');
const environment = {
  ...process.env,
  BLM_DATA_DIR: dataDir,
  DATABASE_URL: 'file:/data/dev.db',
  PLATFORM_DATABASE_URL: 'file:/data/platform.db',
  TENANT_DATA_DIR: '/data/tenants',
  NODE_ENV: 'development',
  PORT: process.env.PORT || '4000',
};
environment.VITE_API_URL = process.env.VITE_API_URL || `http://localhost:${environment.PORT}`;

const children = [];
let stopping = false;
let exitCode = 0;

function stop(code) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}

function start(label, executable, args) {
  const child = spawn(executable, args, {
    cwd: rootDir,
    env: environment,
    stdio: 'inherit',
  });
  children.push(child);
  child.on('error', error => {
    console.error(`${label} failed to start`, error);
    stop(1);
  });
  child.on('close', (code, signal) => {
    if (!stopping) stop(code ?? (signal ? 1 : 0));
    if (children.every(process => process.exitCode !== null || process.signalCode !== null)) {
      process.exitCode = exitCode;
    }
  });
}

start('API server', process.execPath, [path.join(rootDir, 'server/index.js')]);

if (mode === 'dev') {
  start('Vite', process.execPath, [
    path.join(rootDir, 'node_modules/vite/bin/vite.js'),
    '--host',
    '0.0.0.0',
    '--port',
    '3001',
    ...process.argv.slice(3),
  ]);
}

process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
