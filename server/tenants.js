import { execFile } from 'child_process';
import { mkdir, rm } from 'fs/promises';
import path from 'path';
import { promisify } from 'util';
import { PrismaClient } from '@prisma/client';

const execFileAsync = promisify(execFile);
const tenantClients = new Map();
const defaultDataDir = () => path.resolve(process.env.BLM_DATA_DIR || path.join(process.cwd(), 'runtime-data'));
const defaultTenantDataDir = () => process.env.TENANT_DATA_DIR || '/data/tenants';

function requireSqliteUrl(databaseUrl) {
  if (typeof databaseUrl !== 'string' || !databaseUrl.startsWith('file:')) {
    throw new Error('sqlite_database_url_required');
  }
  return databaseUrl;
}

export function resolveDatabaseUrl(databaseUrl) {
  const sqliteUrl = requireSqliteUrl(databaseUrl);
  const sqlitePath = sqliteUrl.slice('file:'.length);
  if (sqlitePath === '/data' || sqlitePath.startsWith('/data/')) {
    const relativePath = path.posix.relative('/data', sqlitePath);
    if (relativePath === '..' || relativePath.startsWith('../')) {
      throw new Error('sqlite_database_path_outside_data_dir');
    }
    return `file:${path.join(defaultDataDir(), ...relativePath.split('/'))}`;
  }
  return sqliteUrl;
}

export function getPlatformDatabaseUrl() {
  return requireSqliteUrl(process.env.PLATFORM_DATABASE_URL || 'file:/data/platform.db');
}

export function getDefaultTenantDatabaseUrl() {
  return requireSqliteUrl(process.env.DATABASE_URL || 'file:/data/dev.db');
}

export function getTenantDatabaseUrl(tenantId, dataDir = defaultTenantDataDir()) {
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) throw new Error('invalid_tenant_id');
  return `file:${path.join(path.resolve(dataDir), `${tenantId}.db`)}`;
}

export async function provisionTenantDatabase(tenantId, dataDir) {
  const databaseUrl = getTenantDatabaseUrl(tenantId, dataDir);
  const databasePath = resolveDatabaseUrl(databaseUrl).slice('file:'.length);
  await mkdir(path.dirname(databasePath), { recursive: true });

  try {
    await migrateTenantDatabase(databaseUrl);
    return databaseUrl;
  } catch (error) {
    await rm(databasePath, { force: true });
    throw error;
  }
}

export async function migrateTenantDatabase(databaseUrl) {
  const sqliteUrl = resolveDatabaseUrl(databaseUrl);
  const databasePath = sqliteUrl.slice('file:'.length).split('?')[0];
  await mkdir(path.dirname(path.resolve(databasePath)), { recursive: true });

  const prismaCli = path.resolve(process.cwd(), 'node_modules/prisma/build/index.js');
  await execFileAsync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
    env: { ...process.env, DATABASE_URL: sqliteUrl },
    timeout: 120_000,
    maxBuffer: 1024 * 1024,
  });
}

export async function pushTenantDatabaseSchema(databaseUrl) {
  const sqliteUrl = resolveDatabaseUrl(databaseUrl);

  const prismaCli = path.resolve(process.cwd(), 'node_modules/prisma/build/index.js');
  await execFileAsync(process.execPath, [prismaCli, 'db', 'push', '--schema', 'prisma/schema.prisma'], {
    env: { ...process.env, DATABASE_URL: sqliteUrl },
    timeout: 120_000,
    maxBuffer: 1024 * 1024,
  });
}

export function getTenantPrisma(databaseUrl) {
  const sqliteUrl = resolveDatabaseUrl(databaseUrl);
  let client = tenantClients.get(sqliteUrl);
  if (!client) {
    client = new PrismaClient({ datasources: { db: { url: sqliteUrl } } });
    tenantClients.set(sqliteUrl, client);
  }
  return client;
}

export async function disconnectTenantClient(databaseUrl) {
  const sqliteUrl = resolveDatabaseUrl(databaseUrl);
  const client = tenantClients.get(sqliteUrl);
  if (!client) return;
  await client.$disconnect();
  tenantClients.delete(sqliteUrl);
}

export async function deleteTenantDatabase(databaseUrl) {
  const sqliteUrl = resolveDatabaseUrl(databaseUrl);
  await disconnectTenantClient(sqliteUrl);
  await rm(sqliteUrl.slice('file:'.length), { force: true });
}

export async function disconnectTenantClients() {
  await Promise.all([...tenantClients.values()].map(client => client.$disconnect()));
  tenantClients.clear();
}
