import { openDatabases, runMigrations } from '../src/server/db/index.js';

const databases = openDatabases({ migrate: false });

try {
  const applied = runMigrations(databases);
  const operationalIntegrity = databases.operational.prepare('PRAGMA quick_check').get() as {
    quick_check: string;
  };
  const warehouseIntegrity = databases.warehouse.prepare('PRAGMA quick_check').get() as {
    quick_check: string;
  };

  if (operationalIntegrity.quick_check !== 'ok' || warehouseIntegrity.quick_check !== 'ok') {
    throw new Error(
      `SQLite quick_check failed: operational=${operationalIntegrity.quick_check}, ` +
        `warehouse=${warehouseIntegrity.quick_check}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        operationalDatabase: databases.operationalPath,
        warehouseDatabase: databases.warehousePath,
        applied,
        sqlite: databases.capabilities,
        integrity: 'ok',
      },
      null,
      2,
    ),
  );
} finally {
  databases.close();
}
