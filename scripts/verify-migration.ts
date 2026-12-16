import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const BACKUP_FILE = path.resolve('backups/smart_foodplan.pre-hybrid-20261214-230900.db');
const TEST_DB_FILE = path.resolve('backups/smart_foodplan.migration-test.db');
const RECOVERY_DB_FILE = path.resolve('backups/smart_foodplan.recovery-test.db');
const ORIGINAL_DB_FILE = path.resolve('smart_foodplan.db');
const EXPECTED_ORIGINAL_SHA256 =
  '89a2318c76452be80e1d743f163f3dd96623b2b05604aa06985c6b5501238362';
const TEST_PORT = 3101;

const PHASE1_COLUMNS: Record<string, string[]> = {
  users: ['daily_capacity_hours'],
  recipes: [
    'max_daily_capacity',
    'prep_hours_per_unit',
    'shelf_life_days',
    'shelf_life_is_estimate',
    'shelf_life_note',
    'fixed_batch_overhead',
  ],
  production_logs: [
    'sold_qty',
    'carryover_qty',
    'sample_consumption_qty',
    'other_unclassified_qty',
    'cost_is_estimated',
    'record_source',
  ],
  production_plans: [
    'planning_horizon_days',
    'demand_source',
    'wma_baseline_qty',
    'estimated_fixed_overhead',
    'has_incomplete_cost',
    'constraint_summary_json',
    'record_source',
  ],
};

function resetDbFromBackup(targetPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(targetPath + suffix)) {
      fs.unlinkSync(targetPath + suffix);
    }
  }
  fs.copyFileSync(BACKUP_FILE, targetPath);
}

function cleanupDbFiles(targetPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(targetPath + suffix)) {
      fs.unlinkSync(targetPath + suffix);
    }
  }
}

function getOriginalDbSha256(): string {
  return crypto.createHash('sha256').update(fs.readFileSync(ORIGINAL_DB_FILE)).digest('hex');
}

function getTableInventory(dbPath: string) {
  const conn = new Database(dbPath, { readonly: true });
  const tables = conn
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r: any) => r.name as string);

  const counts: Record<string, number> = {};
  const ids: Record<string, number[]> = {};
  for (const t of tables) {
    counts[t] = (conn.prepare(`SELECT COUNT(*) as c FROM ${t}`).get() as { c: number }).c;
    const cols = conn
      .prepare(`PRAGMA table_info(${t})`)
      .all()
      .map((r: any) => r.name as string);
    if (cols.includes('id')) {
      ids[t] = conn
        .prepare(`SELECT id FROM ${t} ORDER BY id ASC`)
        .all()
        .map((r: any) => r.id as number);
    }
  }
  const integrity = conn.pragma('integrity_check') as Array<{ integrity_check: string }>;
  const fk = conn.pragma('foreign_key_check') as unknown[];
  conn.close();
  return { tables, counts, ids, integrity, fk };
}

function getColumnNames(dbPath: string, tableName: string): string[] {
  const conn = new Database(dbPath, { readonly: true });
  const cols = conn
    .prepare(`PRAGMA table_info(${tableName})`)
    .all()
    .map((r: any) => r.name as string);
  conn.close();
  return cols;
}

function snapshotAllDomainTables(dbPath: string) {
  const conn = new Database(dbPath, { readonly: true });
  const data = {
    users: conn.prepare('SELECT * FROM users ORDER BY id').all() as any[],
    recipes: conn.prepare('SELECT * FROM recipes ORDER BY id').all() as any[],
    recipe_items: conn.prepare('SELECT * FROM recipe_items ORDER BY id').all() as any[],
    ingredients: conn.prepare('SELECT * FROM ingredients ORDER BY id').all() as any[],
    budgets: conn.prepare('SELECT * FROM budgets ORDER BY id').all() as any[],
    stock_movements: conn.prepare('SELECT * FROM stock_movements ORDER BY id').all() as any[],
    production_plans: conn.prepare('SELECT * FROM production_plans ORDER BY id').all() as any[],
    production_logs: conn.prepare('SELECT * FROM production_logs ORDER BY id').all() as any[],
    schema_migrations: conn.prepare('SELECT * FROM schema_migrations ORDER BY id').all() as any[],
  };
  conn.close();
  return data;
}

async function waitForServer(
  url: string,
  proc: ChildProcess,
  getStderr: () => string,
  timeoutMs = 20000
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`Test server exited early (code=${proc.exitCode}): ${getStderr()}`);
    }
    try {
      const res = await fetch(url);
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Test server failed to start within ${timeoutMs}ms. stderr=${getStderr()}`);
}

function startIsolatedServer(): {
  proc: ChildProcess;
  getStderr: () => string;
  stop: () => Promise<void>;
} {
  const tsxBin = path.resolve('node_modules/.bin/tsx');
  const proc = spawn(tsxBin, ['server.ts'], {
    detached: true,
    env: {
      ...process.env,
      DB_PATH: TEST_DB_FILE,
      PORT: String(TEST_PORT),
      NODE_ENV: 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  proc.stderr?.on('data', (d) => {
    stderr += d.toString();
  });
  const stop = async () => {
    if (proc.pid && proc.exitCode === null) {
      try {
        process.kill(-proc.pid, 'SIGKILL');
      } catch {
        try {
          proc.kill('SIGKILL');
        } catch {
          // already exited
        }
      }
    }
    await new Promise((r) => setTimeout(r, 350));
  };
  return { proc, getStderr: () => stderr, stop };
}

function runPartialSchemaRecoverySubtest(): {
  recoveredMissingColumns: number;
  demoSeedLogsTagged: number;
  demoSeedPlansTagged: number;
  demoAccountUserPlanKeptUser: boolean;
  demoAccountUserLogKeptUser: boolean;
  migrationRecorded: boolean;
} {
  resetDbFromBackup(RECOVERY_DB_FILE);
  try {
    // Simulate legacy partial-crash state:
    // record_source already exists with DEFAULT 'user', other Phase 1 columns are missing,
    // schema_migrations has NOT recorded 'hybrid_phase1_v1', AND user-created records exist on demo user (id=1).
    const prep = new Database(RECOVERY_DB_FILE);
    prep.exec(`ALTER TABLE production_logs ADD COLUMN sold_qty INTEGER DEFAULT NULL`);
    prep.exec(`ALTER TABLE production_logs ADD COLUMN record_source TEXT NOT NULL DEFAULT 'user'`);
    prep.exec(`ALTER TABLE production_plans ADD COLUMN record_source TEXT NOT NULL DEFAULT 'user'`);
    prep
      .prepare(
        `INSERT INTO production_plans (
          user_id, recipe_id, food_name, target_qty, recommended_qty, planned_date,
          budget_limit, selling_price_per_unit, estimated_ingredient_cost, estimated_overhead_cost,
          estimated_total_cost, cost_per_unit, predicted_demand, ai_rationale,
          feasibility_status, feasibility_reasons_json, ingredients_snapshot_json, status, created_at
        ) VALUES (1, 1, 'Kek Batik Biasa / Klasik', 12, 12, '2026-12-18', 300, 15, 60, 10, 70, 5.83, 12,
          'Custom user-entered batch on demo account.', 'Feasible', '[]', '[]', 'planned', '2026-12-14T12:00:00.000Z')`
      )
      .run();
    prep
      .prepare(
        `INSERT INTO production_logs (
          user_id, plan_id, food_name, planned_qty, actual_qty, wastage_qty,
          actual_cost, actual_revenue, notes, logged_date, created_at
        ) VALUES (1, NULL, 'Kek Batik Biasa / Klasik', 10, 10, 0, 58, 150,
          'User custom log on demo account.', '2026-12-14', '2026-12-14T12:30:00.000Z')`
      )
      .run();
    prep.close();

    // Run initDatabase() in a clean child process pointed ONLY at RECOVERY_DB_FILE
    const tsxBin = path.resolve('node_modules/.bin/tsx');
    const child = spawnSync(
      tsxBin,
      [
        '-e',
        `import('./server/db.ts').then(m => { m.initDatabase(); m.db.close(); })`,
      ],
      {
        env: { ...process.env, DB_PATH: RECOVERY_DB_FILE },
        encoding: 'utf8',
      }
    );
    assert.equal(child.status, 0, `Recovery child process failed: ${child.stderr}`);

    const verify = new Database(RECOVERY_DB_FILE, { readonly: true });
    let recoveredMissingColumns = 0;
    for (const [table, cols] of Object.entries(PHASE1_COLUMNS)) {
      const actualCols = (verify.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name);
      for (const col of cols) {
        assert.ok(actualCols.includes(col), `Recovery missing ${table}.${col}`);
        recoveredMissingColumns++;
      }
    }

    const logs = verify.prepare('SELECT id, notes, sold_qty, record_source FROM production_logs ORDER BY id').all() as any[];
    const plans = verify.prepare('SELECT id, ai_rationale, record_source FROM production_plans ORDER BY id').all() as any[];
    const mig = verify
      .prepare("SELECT * FROM schema_migrations WHERE id = 'hybrid_phase1_v1'")
      .get() as any;
    const integrity = verify.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const fk = verify.pragma('foreign_key_check') as unknown[];
    verify.close();

    assert.deepEqual(integrity, [{ integrity_check: 'ok' }]);
    assert.equal(fk.length, 0);
    assert.ok(mig && mig.id === 'hybrid_phase1_v1', 'hybrid_phase1_v1 should be recorded after recovery');

    const seedLogs = logs.filter((l) => l.id <= 3);
    const seedPlans = plans.filter((p) => p.id <= 6);
    for (const sl of seedLogs) {
      assert.equal(sl.record_source, 'seed_demo', `Recovered seed log ${sl.id} must be seed_demo`);
      assert.equal(sl.sold_qty, null);
    }
    for (const sp of seedPlans) {
      assert.equal(sp.record_source, 'seed_demo', `Recovered seed plan ${sp.id} must be seed_demo`);
    }

    const userPlan = plans.find((p) => p.id === 7);
    const userLog = logs.find((l) => l.id === 4);
    assert.equal(userPlan?.record_source, 'user', 'Demo-account user-created plan must remain user');
    assert.equal(userLog?.record_source, 'user', 'Demo-account user-created log must remain user');

    return {
      recoveredMissingColumns,
      demoSeedLogsTagged: seedLogs.length,
      demoSeedPlansTagged: seedPlans.length,
      demoAccountUserPlanKeptUser: userPlan?.record_source === 'user',
      demoAccountUserLogKeptUser: userLog?.record_source === 'user',
      migrationRecorded: Boolean(mig),
    };
  } finally {
    cleanupDbFiles(RECOVERY_DB_FILE);
  }
}

async function main() {
  assert.ok(fs.existsSync(BACKUP_FILE), `Backup file missing: ${BACKUP_FILE}`);
  resetDbFromBackup(TEST_DB_FILE);

  // Confirm original DB untouched before starting
  assert.equal(
    getOriginalDbSha256(),
    EXPECTED_ORIGINAL_SHA256,
    'Original smart_foodplan.db hash mismatch before test!'
  );

  const before = getTableInventory(BACKUP_FILE);
  assert.equal(before.tables.length, 12, 'Expected 12 domain tables in pre-migration backup');
  assert.deepEqual(before.integrity, [{ integrity_check: 'ok' }]);
  assert.equal(before.fk.length, 0);

  // Isolate DB_PATH BEFORE importing ./server/db.ts
  process.env.DB_PATH = TEST_DB_FILE;
  const { initDatabase, runHybridPhase1Migrations } = await import('../server/db.ts');

  // --- TEST 1: SIMULATED FAILURE & SQLITE TRANSACTIONAL DDL/DML ROLLBACK ---
  assert.throws(
    () =>
      runHybridPhase1Migrations({
        onBeforeCommit: () => {
          throw new Error('SIMULATED_CRASH_BEFORE_COMMIT');
        },
      }),
    /SIMULATED_CRASH_BEFORE_COMMIT/
  );

  const afterRollback = getTableInventory(TEST_DB_FILE);
  for (const t of before.tables) {
    assert.equal(afterRollback.counts[t], before.counts[t], `Rollback changed count on ${t}`);
    assert.deepEqual(afterRollback.ids[t], before.ids[t], `Rollback changed IDs on ${t}`);
  }
  for (const [table, cols] of Object.entries(PHASE1_COLUMNS)) {
    const actualCols = getColumnNames(TEST_DB_FILE, table);
    for (const col of cols) {
      assert.ok(!actualCols.includes(col), `DDL rollback failed: ${table}.${col} persisted after crash!`);
    }
  }
  {
    const conn = new Database(TEST_DB_FILE, { readonly: true });
    const migRows = conn.prepare('SELECT * FROM schema_migrations').all();
    conn.close();
    assert.equal(migRows.length, 0, 'schema_migrations must remain empty after rollback');
  }
  assert.deepEqual(afterRollback.integrity, [{ integrity_check: 'ok' }]);
  assert.equal(afterRollback.fk.length, 0);

  // --- TEST 2A: RECOVERY & SUCCESSFUL MIGRATION RUN 1 ---
  initDatabase();
  const afterRun1 = getTableInventory(TEST_DB_FILE);
  for (const t of before.tables) {
    assert.equal(afterRun1.counts[t], before.counts[t], `Run 1 changed count on ${t}`);
    assert.deepEqual(afterRun1.ids[t], before.ids[t], `Run 1 changed IDs on ${t}`);
  }
  assert.ok(afterRun1.tables.includes('schema_migrations'), 'Missing schema_migrations table');
  assert.equal(afterRun1.counts.schema_migrations, 1, 'Expected 1 row in schema_migrations');
  assert.deepEqual(afterRun1.integrity, [{ integrity_check: 'ok' }]);
  assert.equal(afterRun1.fk.length, 0);

  // --- TEST 2B: PARTIAL-COLUMN RECOVERY SUBTEST (WITH DEMO-USER CREATED RECORDS) ---
  const partialRecoveryResult = runPartialSchemaRecoverySubtest();

  // --- TEST 3: MIGRATION RUN 2 (IDEMPOTENCY CHECK) ---
  initDatabase();
  const afterRun2 = getTableInventory(TEST_DB_FILE);
  assert.deepEqual(afterRun2.counts, afterRun1.counts, 'Row counts changed on Run 2!');
  assert.deepEqual(afterRun2.ids, afterRun1.ids, 'Row IDs changed on Run 2!');
  assert.deepEqual(afterRun2.integrity, [{ integrity_check: 'ok' }]);
  assert.equal(afterRun2.fk.length, 0);

  for (const [table, cols] of Object.entries(PHASE1_COLUMNS)) {
    const actualCols = getColumnNames(TEST_DB_FILE, table);
    for (const col of cols) {
      assert.ok(actualCols.includes(col), `Missing column ${table}.${col}`);
    }
  }

  {
    const testConn = new Database(TEST_DB_FILE, { readonly: true });
    const mig = testConn
      .prepare("SELECT id, applied_at FROM schema_migrations WHERE id = 'hybrid_phase1_v1'")
      .get() as { id: string; applied_at: string } | undefined;
    assert.ok(mig?.id === 'hybrid_phase1_v1' && Boolean(mig.applied_at), 'Missing hybrid_phase1_v1 row');

    const logs = testConn.prepare('SELECT * FROM production_logs ORDER BY id').all() as any[];
    for (const l of logs) {
      assert.equal(l.sold_qty, null, `Log ${l.id} sold_qty must remain NULL`);
      assert.equal(l.carryover_qty, null, `Log ${l.id} carryover_qty must remain NULL`);
      assert.equal(l.sample_consumption_qty, null, `Log ${l.id} sample_consumption_qty must remain NULL`);
      assert.equal(l.record_source, 'seed_demo', `Log ${l.id} should be verified seed_demo`);
    }

    const plans = testConn.prepare('SELECT * FROM production_plans ORDER BY id').all() as any[];
    for (const p of plans) {
      assert.equal(p.record_source, 'seed_demo', `Plan ${p.id} should be verified seed_demo`);
    }

    const recipes = testConn.prepare('SELECT * FROM recipes ORDER BY id').all() as any[];
    for (const r of recipes) {
      assert.equal(r.shelf_life_days, null, `Recipe ${r.id} shelf_life_days must stay NULL`);
      assert.equal(r.max_daily_capacity, null, `Recipe ${r.id} max_daily_capacity must stay NULL`);
    }
    testConn.close();
  }

  // --- TEST 4: API COMPATIBILITY, USER-CREATED RECORDS ON DEMO ACCOUNT, & SERVER RESTART ---
  const baseUrl = `http://localhost:${TEST_PORT}`;
  const apiResults: Array<{ endpoint: string; status: number }> = [];
  let postCreateSnapshot: ReturnType<typeof snapshotAllDomainTables>;
  let createdPlanId: number;
  let createdLogId: number;

  const srv1 = startIsolatedServer();
  try {
    await waitForServer(`${baseUrl}/api/auth/me`, srv1.proc, srv1.getStderr);

    const demoRes = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
    assert.equal(demoRes.status, 200, 'POST /api/auth/demo failed');
    const demoJson = (await demoRes.json()) as any;
    const token = demoJson.token;
    assert.ok(token, 'Missing demo session token');
    assert.equal(demoJson.user.dailyCapacityHours, null);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    const endpoints = [
      { path: '/api/dashboard', check: (d: any) => assert.equal(d.totalPlans, 6) },
      {
        path: '/api/recipes',
        check: (d: any) => {
          assert.equal(d.recipes.length, 6);
          assert.equal(d.recipes[0].shelfLifeDays, null);
          assert.equal(d.recipes[0].maxDailyCapacity, null);
        },
      },
      { path: '/api/ingredients', check: (d: any) => assert.equal(d.ingredients.length, 16) },
      {
        path: '/api/plans',
        check: (d: any) => {
          assert.equal(d.plans.length, 6);
          assert.equal(d.plans[0].recordSource, 'seed_demo');
        },
      },
      {
        path: '/api/logs',
        check: (d: any) => {
          assert.equal(d.logs.length, 3);
          assert.equal(d.logs[0].soldQty, null);
          assert.equal(d.logs[0].recordSource, 'seed_demo');
        },
      },
      { path: '/api/budgets', check: (d: any) => assert.equal(d.budgets.length, 1) },
      { path: '/api/locations', check: (d: any) => assert.ok(Array.isArray(d.locations)) },
      {
        path: '/api/svm/overview',
        check: (d: any) => assert.ok(Number.isFinite(d.modelMetrics?.r2Score)),
      },
    ];

    for (const ep of endpoints) {
      const r = await fetch(`${baseUrl}${ep.path}`, { headers });
      assert.equal(r.status, 200, `${ep.path} returned ${r.status}`);
      const json = await r.json();
      ep.check(json);
      apiResults.push({ endpoint: ep.path, status: r.status });
    }

    const calcRes = await fetch(`${baseUrl}/api/calculator/evaluate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetQty: 20 }),
    });
    assert.equal(calcRes.status, 200);
    apiResults.push({ endpoint: 'POST /api/calculator/evaluate', status: calcRes.status });

    // Create new plan on demo account
    const planRes = await fetch(`${baseUrl}/api/plans`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        recipeId: 1,
        foodName: 'Kek Batik Biasa / Klasik',
        targetQty: 15,
        plannedDate: '2026-12-20',
        budgetLimit: 400,
        useAiForecast: false,
      }),
    });
    assert.equal(planRes.status, 201);
    const planJson = (await planRes.json()) as any;
    createdPlanId = planJson.plan.id;
    assert.equal(createdPlanId, 7);
    assert.equal(planJson.plan.recordSource, 'user');
    apiResults.push({ endpoint: 'POST /api/plans', status: planRes.status });

    // Create new log WITHOUT sold_qty on demo account
    const logRes = await fetch(`${baseUrl}/api/logs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        planId: createdPlanId,
        foodName: 'Kek Batik Biasa / Klasik',
        plannedQty: 15,
        actualQty: 14,
        wastageQty: 1,
        actualCost: 98.5,
        actualRevenue: 195,
        notes: 'Phase 1 transactional verification log without soldQty',
        loggedDate: '2026-12-20',
        deductStock: false,
      }),
    });
    assert.equal(logRes.status, 201);
    const logJson = (await logRes.json()) as any;
    const createdLog = logJson.logs.find((l: any) => l.planId === createdPlanId);
    assert.ok(createdLog);
    createdLogId = createdLog.id;
    assert.equal(createdLog.soldQty, null);
    assert.equal(createdLog.recordSource, 'user');
    apiResults.push({ endpoint: 'POST /api/logs', status: logRes.status });

    postCreateSnapshot = snapshotAllDomainTables(TEST_DB_FILE);
  } finally {
    await srv1.stop();
  }

  // Restart isolated server #2 against the SAME migrated test DB
  const srv2 = startIsolatedServer();
  try {
    await waitForServer(`${baseUrl}/api/auth/me`, srv2.proc, srv2.getStderr);
    const demo2 = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
    assert.equal(demo2.status, 200);
    const { token: token2 } = (await demo2.json()) as any;
    const headers2 = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token2}`,
    };

    const plansRes2 = await fetch(`${baseUrl}/api/plans`, { headers: headers2 });
    assert.equal(plansRes2.status, 200);
    const plans2 = ((await plansRes2.json()) as any).plans;

    const logsRes2 = await fetch(`${baseUrl}/api/logs`, { headers: headers2 });
    assert.equal(logsRes2.status, 200);
    const logs2 = ((await logsRes2.json()) as any).logs;

    assert.equal(plans2.length, 7);
    assert.equal(logs2.length, 4);

    const afterRestartSnapshot = snapshotAllDomainTables(TEST_DB_FILE);
    assert.deepEqual(afterRestartSnapshot, postCreateSnapshot, 'Server restart altered database records!');

    // Run initDatabase() once more directly to prove repeated execution is a safe no-op
    initDatabase();
    const afterThirdInitSnapshot = snapshotAllDomainTables(TEST_DB_FILE);
    assert.deepEqual(afterThirdInitSnapshot, postCreateSnapshot, 'Repeated initDatabase() altered database records!');
  } finally {
    await srv2.stop();
  }

  const finalCheck = getTableInventory(TEST_DB_FILE);
  assert.deepEqual(finalCheck.integrity, [{ integrity_check: 'ok' }]);
  assert.equal(finalCheck.fk.length, 0);

  const origHashAfter = getOriginalDbSha256();
  assert.equal(origHashAfter, EXPECTED_ORIGINAL_SHA256, 'Original smart_foodplan.db was modified!');

  console.log(
    JSON.stringify(
      {
        status: 'ALL_PHASE1_TRANSACTIONAL_CHECKS_PASSED',
        beforeDomainCounts: before.counts,
        rollbackVerified: {
          ddlRolledBack: true,
          schemaMigrationsEmpty: true,
          domainCountsPreserved: true,
        },
        afterRun1Counts: afterRun1.counts,
        afterRun2Counts: afterRun2.counts,
        partialRecoveryResult,
        integrityRun1: afterRun1.integrity,
        integrityRun2: afterRun2.integrity,
        integrityAfterRestart: finalCheck.integrity,
        foreignKeyErrorsAfterRestart: finalCheck.fk.length,
        apiResults,
        demoUserCreatedRecordsPreserved: {
          createdPlanId,
          planRecordSource: postCreateSnapshot.production_plans.find((p: any) => p.id === createdPlanId)?.record_source,
          createdLogId,
          logRecordSource: postCreateSnapshot.production_logs.find((l: any) => l.id === createdLogId)?.record_source,
          logSoldQty: postCreateSnapshot.production_logs.find((l: any) => l.id === createdLogId)?.sold_qty,
        },
        allTablesIdenticalAfterRestartAndReinit: true,
        originalDbSha256: origHashAfter,
        originalDbSha256Unchanged: origHashAfter === EXPECTED_ORIGINAL_SHA256,
      },
      null,
      2
    )
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('MIGRATION_VERIFICATION_FAILED:', err);
    process.exit(1);
  });
