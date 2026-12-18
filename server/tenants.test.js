import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { disconnectTenantClients, getDefaultTenantDatabaseUrl, getPlatformDatabaseUrl, getTenantDatabaseUrl, getTenantPrisma, provisionTenantDatabase, pushTenantDatabaseSchema, resolveDatabaseUrl } from './tenants.js';

test('configured database URLs must use SQLite files', () => {
  const previous = {
    DATABASE_URL: process.env.DATABASE_URL,
    PLATFORM_DATABASE_URL: process.env.PLATFORM_DATABASE_URL,
  };
  process.env.DATABASE_URL = 'https://db.example/app';
  process.env.PLATFORM_DATABASE_URL = 'https://db.example/platform';

  try {
    assert.throws(() => getDefaultTenantDatabaseUrl(), /sqlite_database_url_required/);
    assert.throws(() => getPlatformDatabaseUrl(), /sqlite_database_url_required/);
    assert.throws(() => getTenantPrisma('https://db.example/tenant'), /sqlite_database_url_required/);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('npm and Compose SQLite URLs map to the same runtime database directory', () => {
  const previous = {
    BLM_DATA_DIR: process.env.BLM_DATA_DIR,
    DATABASE_URL: process.env.DATABASE_URL,
    PLATFORM_DATABASE_URL: process.env.PLATFORM_DATABASE_URL,
    TENANT_DATA_DIR: process.env.TENANT_DATA_DIR,
  };
  process.env.BLM_DATA_DIR = '/srv/app/runtime-data';
  process.env.DATABASE_URL = 'file:/data/dev.db';
  process.env.PLATFORM_DATABASE_URL = 'file:/data/platform.db';
  process.env.TENANT_DATA_DIR = '/data/tenants';

  try {
    assert.equal(resolveDatabaseUrl(getDefaultTenantDatabaseUrl()), 'file:/srv/app/runtime-data/dev.db');
    assert.equal(resolveDatabaseUrl(getPlatformDatabaseUrl()), 'file:/srv/app/runtime-data/platform.db');
    assert.equal(
      resolveDatabaseUrl(getTenantDatabaseUrl('c0a80123-4567-489a-bcde-123456789012')),
      'file:/srv/app/runtime-data/tenants/c0a80123-4567-489a-bcde-123456789012.db'
    );
    assert.throws(() => resolveDatabaseUrl('file:/data/../outside.db'), /sqlite_database_path_outside_data_dir/);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('tenant database URL uses a server-generated ID under the tenant data directory', () => {
  const tenantId = 'c0a80123-4567-489a-bcde-123456789012';
  assert.equal(
    getTenantDatabaseUrl(tenantId, '/srv/app/tenants'),
    `file:${path.join('/srv/app/tenants', `${tenantId}.db`)}`
  );
});

test('tenant database URL rejects IDs that could escape the tenant directory', () => {
  assert.throws(() => getTenantDatabaseUrl('../../shared'), /invalid_tenant_id/);
});

test('provisioned tenant databases do not share business data', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'blm-tenants-'));
  try {
    const dataDir = path.join(root, 'tenants');
    const firstUrl = await provisionTenantDatabase('c0a80123-4567-489a-bcde-123456789012', dataDir);
    const secondUrl = await provisionTenantDatabase('c0a80123-4567-489a-bcde-123456789013', dataDir);
    const first = getTenantPrisma(firstUrl);
    const second = getTenantPrisma(secondUrl);

    await first.block.create({ data: { name: 'First company', x: 0, y: 0, width: 100, height: 100, floorsCount: 1, aptsPerFloor: 1, color: '#123456' } });

    assert.equal(await first.block.count(), 1);
    assert.equal(await second.block.count(), 0);
  } finally {
    await disconnectTenantClients();
    await rm(root, { recursive: true, force: true });
  }
});

test('SQLite schema push can reuse an existing database without a migration baseline', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'blm-sqlite-push-'));
  try {
    const databaseUrl = `file:${path.join(root, 'dev.db')}`;
    await pushTenantDatabaseSchema(databaseUrl);

    const prisma = getTenantPrisma(databaseUrl);
    await prisma.block.create({
      data: { name: 'Existing block', x: 0, y: 0, width: 100, height: 100, floorsCount: 1, aptsPerFloor: 1, color: '#123456' },
    });

    await pushTenantDatabaseSchema(databaseUrl);
    assert.equal(await prisma.block.count(), 1);
  } finally {
    await disconnectTenantClients();
    await rm(root, { recursive: true, force: true });
  }
});
