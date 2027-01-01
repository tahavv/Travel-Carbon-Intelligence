import '../common/load-env.js';
import { createPool } from '../common/db/db.js';
import {
  defaultRegistryPath,
  loadRegistry,
} from '../methodologies/registry-loader.js';
import { syncRegistry } from './registry-sync.js';

const pool = createPool();
try {
  console.log(
    `Synced ${await syncRegistry(pool, loadRegistry(defaultRegistryPath()))} release(s).`,
  );
} finally {
  await pool.end();
}
