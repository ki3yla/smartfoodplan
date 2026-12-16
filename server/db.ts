import Database from 'better-sqlite3';
import path from 'path';
import type {
  BudgetSetting,
  Ingredient,
  ProductionLog,
  ProductionPlan,
  ReceiptRecord,
  Recipe,
  RecipeItem,
  SavedLocation,
  StockMovement,
  UserProfile,
} from '../src/types.ts';
import { evaluateProductionPlan } from './feasibility.ts';
import { KEK_BATIK_CATALOG } from '../src/lib/kekBatikCatalog.ts';

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), 'smart_foodplan.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      business_name TEXT NOT NULL,
      business_type TEXT NOT NULL DEFAULT 'Bakery & Kuih',
      currency TEXT NOT NULL DEFAULT 'RM',
      default_budget REAL NOT NULL DEFAULT 600,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Dry Goods',
      unit TEXT NOT NULL DEFAULT 'g',
      stock_qty REAL NOT NULL DEFAULT 0,
      min_stock_qty REAL NOT NULL DEFAULT 0,
      cost_per_unit REAL NOT NULL DEFAULT 0,
      pack_size REAL NOT NULL DEFAULT 1,
      pack_price REAL NOT NULL DEFAULT 0,
      supplier TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      ingredient_id INTEGER,
      ingredient_name TEXT NOT NULL,
      change_qty REAL NOT NULL,
      unit TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Dessert',
      yield_unit TEXT NOT NULL DEFAULT 'bekas',
      overhead_per_unit REAL NOT NULL DEFAULT 0.85,
      default_selling_price REAL NOT NULL DEFAULT 15.0,
      prep_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recipe_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL,
      ingredient_id INTEGER,
      ingredient_name TEXT NOT NULL,
      qty_per_unit REAL NOT NULL,
      unit TEXT NOT NULL,
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS production_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      recipe_id INTEGER,
      food_name TEXT NOT NULL,
      target_qty INTEGER NOT NULL,
      recommended_qty INTEGER NOT NULL,
      planned_date TEXT NOT NULL,
      budget_limit REAL NOT NULL DEFAULT 0,
      selling_price_per_unit REAL NOT NULL DEFAULT 0,
      estimated_ingredient_cost REAL NOT NULL DEFAULT 0,
      estimated_overhead_cost REAL NOT NULL DEFAULT 0,
      estimated_total_cost REAL NOT NULL DEFAULT 0,
      cost_per_unit REAL NOT NULL DEFAULT 0,
      predicted_demand INTEGER NOT NULL DEFAULT 0,
      ai_rationale TEXT NOT NULL DEFAULT '',
      feasibility_status TEXT NOT NULL,
      feasibility_reasons_json TEXT NOT NULL DEFAULT '[]',
      ingredients_snapshot_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'planned',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS production_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plan_id INTEGER,
      food_name TEXT NOT NULL,
      planned_qty INTEGER NOT NULL,
      actual_qty INTEGER NOT NULL,
      wastage_qty INTEGER NOT NULL DEFAULT 0,
      actual_cost REAL NOT NULL DEFAULT 0,
      actual_revenue REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      logged_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      vendor_name TEXT NOT NULL,
      receipt_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      applied_to_stock INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      period TEXT NOT NULL DEFAULT 'weekly',
      amount_limit REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS saved_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'supplier',
      place_id TEXT NOT NULL,
      place_name TEXT NOT NULL,
      formatted_address TEXT NOT NULL DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  runHybridPhase1Migrations();
  ensureSampleWorkspace();
  syncAllKekBatikWorkspaces();
}

const HYBRID_PHASE1_MIGRATION_ID = 'hybrid_phase1_v1';

function getExistingColumns(tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function ensureColumn(tableName: string, columnName: string, definitionSql: string): boolean {
  const cols = getExistingColumns(tableName);
  if (cols.has(columnName)) return false;
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  return true;
}

export function runHybridPhase1Migrations(options?: { onBeforeCommit?: () => void }): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const alreadyApplied = db
    .prepare('SELECT 1 FROM schema_migrations WHERE id = ?')
    .get(HYBRID_PHASE1_MIGRATION_ID);

  if (alreadyApplied) {
    return;
  }

  const applyPhase1Tx = db.transaction(() => {
    // 1. users: optional global kitchen capacity in hours (never assumes a fixed unit cap)
    ensureColumn('users', 'daily_capacity_hours', 'REAL DEFAULT NULL');

    // 2. recipes: recipe-specific capacity, prep time, editable shelf-life estimates (NULL by default), and fixed batch overhead
    ensureColumn('recipes', 'max_daily_capacity', 'INTEGER DEFAULT NULL');
    ensureColumn('recipes', 'prep_hours_per_unit', 'REAL DEFAULT NULL');
    ensureColumn('recipes', 'shelf_life_days', 'INTEGER DEFAULT NULL');
    ensureColumn('recipes', 'shelf_life_is_estimate', 'INTEGER NOT NULL DEFAULT 1');
    ensureColumn('recipes', 'shelf_life_note', "TEXT NOT NULL DEFAULT ''");
    ensureColumn('recipes', 'fixed_batch_overhead', 'REAL NOT NULL DEFAULT 0');

    // 3. production_logs: explicit sales vs carryover vs samples/unclassified units (sold_qty stays NULL when unrecorded)
    ensureColumn('production_logs', 'sold_qty', 'INTEGER DEFAULT NULL');
    ensureColumn('production_logs', 'carryover_qty', 'INTEGER DEFAULT NULL');
    ensureColumn('production_logs', 'sample_consumption_qty', 'INTEGER DEFAULT NULL');
    ensureColumn('production_logs', 'other_unclassified_qty', 'INTEGER DEFAULT NULL');
    ensureColumn('production_logs', 'cost_is_estimated', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('production_logs', 'record_source', "TEXT NOT NULL DEFAULT 'user'");

    // 4. production_plans: demand provenance, planning horizon, incomplete cost flag, and active constraint snapshot
    ensureColumn('production_plans', 'planning_horizon_days', 'INTEGER NOT NULL DEFAULT 1');
    ensureColumn('production_plans', 'demand_source', "TEXT NOT NULL DEFAULT 'manual'");
    ensureColumn('production_plans', 'wma_baseline_qty', 'REAL DEFAULT NULL');
    ensureColumn('production_plans', 'estimated_fixed_overhead', 'REAL NOT NULL DEFAULT 0');
    ensureColumn('production_plans', 'has_incomplete_cost', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('production_plans', 'constraint_summary_json', "TEXT NOT NULL DEFAULT '{}'");
    ensureColumn('production_plans', 'record_source', "TEXT NOT NULL DEFAULT 'user'");

    // 5. Verified one-time provenance tagging for pre-existing seeded demo records only.
    //    Executed unconditionally inside this guarded migration transaction (independent of ensureColumn() booleans)
    //    while preserving strict seed-matching criteria so user-created records on demo accounts stay 'user'.
    db.prepare(
      `UPDATE production_logs
       SET record_source = 'seed_demo'
       WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)
         AND sold_qty IS NULL
         AND notes = 'Recorded actual batch output and sales.'`
    ).run();

    const knownSeedRationales = [
      'Weekday cafe consignment & walk-in orders.',
      'Mid-week pre-order batch for office tea break.',
      'Weekend bazaar surge predicted (+20% Saturday traffic).',
      'Steady daily retail + GrabFood demand; recommended 30 units keeps stock healthy.',
      'Weekend dessert pre-orders rising, but dark chocolate compound stock limits max output.',
      'Corporate gift inquiry for 40 boxes; exceeds tight RM 320 batch budget.',
    ];
    const placeholders = knownSeedRationales.map(() => '?').join(', ');
    db.prepare(
      `UPDATE production_plans
       SET record_source = 'seed_demo'
       WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)
         AND (
           ai_rationale IN (${placeholders})
           OR feasibility_reasons_json LIKE '%Completed historical production batch.%'
         )`
    ).run(...knownSeedRationales);

    if (options?.onBeforeCommit) {
      options.onBeforeCommit();
    }

    // 6. Record migration state ONLY after all schema changes and provenance updates succeed
    db.prepare(
      `INSERT INTO schema_migrations (id, applied_at)
       VALUES (?, ?)`
    ).run(HYBRID_PHASE1_MIGRATION_ID, new Date().toISOString());
  });

  applyPhase1Tx();
}

function ensureSampleWorkspace(): void {
  const existing = db
    .prepare('SELECT id FROM users WHERE is_demo = 1 LIMIT 1')
    .get() as { id: number } | undefined;

  if (existing) return;

  const now = new Date().toISOString();
  // Demo workspace user (accessed strictly via explicit demo session endpoint; non-loginable password hash)
  const insertUser = db.prepare(`
    INSERT INTO users (email, password_hash, full_name, business_name, business_type, currency, default_budget, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  const res = insertUser.run(
    'demo@smartfoodplan.my',
    'DEMO_ACCOUNT_NO_PASSWORD_LOGIN',
    'Syakila Ali',
    'Dapur Kek Batik Syakila',
    'Bakery & Kuih Tradisional',
    'RM',
    550,
    now
  );
  const demoUserId = Number(res.lastInsertRowid);
  seedStarterCatalogForUser(demoUserId, true);
}

export function seedStarterCatalogForUser(userId: number, includeHistory = false): void {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const addDays = (delta: number) => {
    const d = new Date();
    d.setDate(d.getDate() + delta);
    return d.toISOString().slice(0, 10);
  };

  const ingInsert = db.prepare(`
    INSERT INTO ingredients (user_id, name, category, unit, stock_qty, min_stock_qty, cost_per_unit, pack_size, pack_price, supplier, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const starterIngredients = [
    {
      name: 'Biskut Marie',
      category: 'Dry Goods',
      unit: 'g',
      stockQty: 3600,
      minStockQty: 1200,
      packSize: 300,
      packPrice: 3.9,
      supplier: 'Tey Seng Supermarket',
    },
    {
      name: 'Butter (Salted)',
      category: 'Dairy & Fats',
      unit: 'g',
      stockQty: 2250,
      minStockQty: 1000,
      packSize: 250,
      packPrice: 14.5,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Susu Pekat Manis',
      category: 'Dairy & Fats',
      unit: 'g',
      stockQty: 3120,
      minStockQty: 1560,
      packSize: 500,
      packPrice: 3.9,
      supplier: 'Tey Seng Supermarket',
    },
    {
      name: 'Serbuk Koko',
      category: 'Chocolate & Cocoa',
      unit: 'g',
      stockQty: 750,
      minStockQty: 500,
      packSize: 500,
      packPrice: 18.9,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Milo Chocolate Malt',
      category: 'Chocolate & Cocoa',
      unit: 'g',
      stockQty: 1800,
      minStockQty: 800,
      packSize: 1000,
      packPrice: 21.5,
      supplier: 'Mydin Wholesale',
    },
    {
      name: 'Coklat Masakan (Dark Compound)',
      category: 'Chocolate & Cocoa',
      unit: 'g',
      stockQty: 950,
      minStockQty: 1000, // deliberately slightly low to trigger real low-stock alert!
      packSize: 1000,
      packPrice: 24.0,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Whipping Cream',
      category: 'Dairy & Fats',
      unit: 'ml',
      stockQty: 1500,
      minStockQty: 1000,
      packSize: 1000,
      packPrice: 19.8,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Telur Gred A',
      category: 'Fresh Produce',
      unit: 'pcs',
      stockQty: 42,
      minStockQty: 30,
      packSize: 30,
      packPrice: 15.6,
      supplier: 'Pasar Borong Selangor',
    },
    {
      name: 'Gula Kastor',
      category: 'Dry Goods',
      unit: 'g',
      stockQty: 2500,
      minStockQty: 1000,
      packSize: 1000,
      packPrice: 4.8,
      supplier: 'Mydin Wholesale',
    },
    {
      name: 'Tepung Gandum',
      category: 'Dry Goods',
      unit: 'g',
      stockQty: 4000,
      minStockQty: 1500,
      packSize: 1000,
      packPrice: 3.4,
      supplier: 'Mydin Wholesale',
    },
    {
      name: 'Santan Pekat',
      category: 'Dairy & Fats',
      unit: 'ml',
      stockQty: 600,
      minStockQty: 800, // low stock alert!
      packSize: 1000,
      packPrice: 11.5,
      supplier: 'Pasar Borong Selangor',
    },
    {
      name: 'Serbuk Horlicks',
      category: 'Dry Goods',
      unit: 'g',
      stockQty: 1200,
      minStockQty: 400,
      packSize: 400,
      packPrice: 15.8,
      supplier: 'Mydin Wholesale',
    },
    {
      name: 'Cream Cheese',
      category: 'Dairy & Fats',
      unit: 'g',
      stockQty: 1250,
      minStockQty: 500,
      packSize: 250,
      packPrice: 11.5,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Esen Vanila',
      category: 'Baking & Flavouring',
      unit: 'ml',
      stockQty: 150,
      minStockQty: 50,
      packSize: 50,
      packPrice: 4.5,
      supplier: 'Bake With Yen',
    },
    {
      name: 'Susu Cair',
      category: 'Dairy & Fats',
      unit: 'ml',
      stockQty: 1170,
      minStockQty: 390,
      packSize: 390,
      packPrice: 3.8,
      supplier: 'Tey Seng Supermarket',
    },
    {
      name: 'Bekas Plastik 500ml + Sudu',
      category: 'Packaging',
      unit: 'pcs',
      stockQty: 160,
      minStockQty: 50,
      packSize: 50,
      packPrice: 18.5,
      supplier: 'SK Packaging PJ',
    },
  ];

  const ingIds = new Map<string, { id: number; unit: string; costPerUnit: number }>();

  for (const item of starterIngredients) {
    const costPerUnit = Number((item.packPrice / item.packSize).toFixed(6));
    const r = ingInsert.run(
      userId,
      item.name,
      item.category,
      item.unit,
      item.stockQty,
      item.minStockQty,
      costPerUnit,
      item.packSize,
      item.packPrice,
      item.supplier,
      now
    );
    ingIds.set(item.name, {
      id: Number(r.lastInsertRowid),
      unit: item.unit,
      costPerUnit,
    });
  }

  // Budgets
  db.prepare(
    `INSERT INTO budgets (user_id, name, period, amount_limit, active, created_at) VALUES (?, ?, ?, ?, 1, ?)`
  ).run(userId, 'Weekly Production Budget', 'weekly', 550, now);

  // Recipes
  const recipeInsert = db.prepare(`
    INSERT INTO recipes (user_id, name, category, yield_unit, overhead_per_unit, default_selling_price, prep_notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const itemInsert = db.prepare(`
    INSERT INTO recipe_items (recipe_id, ingredient_id, ingredient_name, qty_per_unit, unit)
    VALUES (?, ?, ?, ?, ?)
  `);

  const starterRecipes = [
    ...KEK_BATIK_CATALOG.map((variant) => ({
      name: variant.name,
      category: variant.category,
      yieldUnit: variant.yieldUnit,
      overheadPerUnit: variant.tiers[0].overheadPerUnit,
      defaultSellingPrice: variant.tiers[0].suggestedPrice,
      prepNotes: `${variant.description} ${variant.optionalNotes}`,
      items: variant.baseItems.map((it) => ({ name: it.ingredientName, qty: it.qtyPerUnit })),
    })),
    {
      name: 'Brownies Kedut Premium',
      category: 'Baked Pastry',
      yieldUnit: 'box',
      overheadPerUnit: 1.1,
      defaultSellingPrice: 25.0,
      prepNotes: '6-inch box, bake 28 mins at 165C.',
      items: [
        { name: 'Coklat Masakan (Dark Compound)', qty: 90 },
        { name: 'Butter (Salted)', qty: 55 },
        { name: 'Telur Gred A', qty: 2 },
        { name: 'Gula Kastor', qty: 60 },
        { name: 'Tepung Gandum', qty: 40 },
        { name: 'Serbuk Koko', qty: 15 },
      ],
    },
    {
      name: 'Kuih Seri Muka Pandan',
      category: 'Kuih Tradisional',
      yieldUnit: 'bekas',
      overheadPerUnit: 0.65,
      defaultSellingPrice: 12.0,
      prepNotes: 'Steamed glutinous rice & pandan custard.',
      items: [
        { name: 'Santan Pekat', qty: 85 },
        { name: 'Telur Gred A', qty: 1 },
        { name: 'Gula Kastor', qty: 45 },
        { name: 'Tepung Gandum', qty: 35 },
        { name: 'Bekas Plastik 500ml + Sudu', qty: 1 },
      ],
    },
  ];

  const createdRecipes: Array<{ id: number; name: string; overheadPerUnit: number; defaultSellingPrice: number; items: RecipeItem[] }> = [];

  for (const r of starterRecipes) {
    const res = recipeInsert.run(
      userId,
      r.name,
      r.category,
      r.yieldUnit,
      r.overheadPerUnit,
      r.defaultSellingPrice,
      r.prepNotes,
      now
    );
    const recipeId = Number(res.lastInsertRowid);
    const recipeItems: RecipeItem[] = [];
    for (const ri of r.items) {
      const ing = ingIds.get(ri.name);
      if (ing) {
        itemInsert.run(recipeId, ing.id, ri.name, ri.qty, ing.unit);
        recipeItems.push({
          recipeId,
          ingredientId: ing.id,
          ingredientName: ri.name,
          qtyPerUnit: ri.qty,
          unit: ing.unit,
        });
      }
    }
    createdRecipes.push({
      id: recipeId,
      name: r.name,
      overheadPerUnit: r.overheadPerUnit,
      defaultSellingPrice: r.defaultSellingPrice,
      items: recipeItems,
    });
  }

  if (!includeHistory) return;

  const inventory = getIngredientsByUser(userId);
  const planInsert = db.prepare(`
    INSERT INTO production_plans (
      user_id, recipe_id, food_name, target_qty, recommended_qty, planned_date,
      budget_limit, selling_price_per_unit, estimated_ingredient_cost, estimated_overhead_cost,
      estimated_total_cost, cost_per_unit, predicted_demand, ai_rationale,
      feasibility_status, feasibility_reasons_json, ingredients_snapshot_json, status, record_source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed_demo', ?)
  `);

  const logInsert = db.prepare(`
    INSERT INTO production_logs (
      user_id, plan_id, food_name, planned_qty, actual_qty, wastage_qty,
      actual_cost, actual_revenue, notes, logged_date, record_source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed_demo', ?)
  `);

  const movInsert = db.prepare(`
    INSERT INTO stock_movements (
      user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type,
      unit_cost, total_cost, reference, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Completed historical plans & logs for rich charts
  const pastPlans = [
    {
      recipeIdx: 0,
      qty: 30,
      actualQty: 32,
      wastage: 1,
      date: addDays(-6),
      rationale: 'Weekday cafe consignment & walk-in orders.',
    },
    {
      recipeIdx: 1,
      qty: 20,
      actualQty: 18,
      wastage: 2,
      date: addDays(-4),
      rationale: 'Mid-week pre-order batch for office tea break.',
    },
    {
      recipeIdx: 0,
      qty: 45,
      actualQty: 46,
      wastage: 0,
      date: addDays(-2),
      rationale: 'Weekend bazaar surge predicted (+20% Saturday traffic).',
    },
  ];

  for (const p of pastPlans) {
    const rec = createdRecipes[p.recipeIdx];
    const evalRes = evaluateProductionPlan({
      targetQty: p.qty,
      overheadPerUnit: rec.overheadPerUnit,
      sellingPricePerUnit: rec.defaultSellingPrice,
      budgetLimit: 550,
      recipeItems: rec.items,
      inventory,
    });
    const planRes = planInsert.run(
      userId,
      rec.id,
      rec.name,
      p.qty,
      p.qty,
      p.date,
      550,
      rec.defaultSellingPrice,
      evalRes.estimatedIngredientCost,
      evalRes.estimatedOverheadCost,
      evalRes.estimatedTotalCost,
      evalRes.costPerUnit,
      p.qty + 2,
      p.rationale,
      'Feasible',
      JSON.stringify(['Completed historical production batch.']),
      JSON.stringify(evalRes.ingredientsSnapshot),
      'completed',
      p.date + 'T08:30:00.000Z'
    );
    const actualCost = Number((evalRes.estimatedTotalCost * (p.actualQty / p.qty)).toFixed(2));
    const actualRevenue = Number(((p.actualQty - p.wastage) * rec.defaultSellingPrice).toFixed(2));
    logInsert.run(
      userId,
      Number(planRes.lastInsertRowid),
      rec.name,
      p.qty,
      p.actualQty,
      p.wastage,
      actualCost,
      actualRevenue,
      'Recorded actual batch output and sales.',
      p.date,
      p.date + 'T18:00:00.000Z'
    );
  }

  // Active upcoming plans demonstrating Feasibility states
  const upcomingPlans = [
    {
      recipeIdx: 0, // Kek Batik Biasa / Klasik - 28 bekas -> Feasible
      qty: 28,
      recommendedQty: 30,
      predictedDemand: 30,
      budget: 550,
      date: today,
      rationale: 'Steady daily retail + GrabFood demand; recommended 30 units keeps stock healthy.',
    },
    {
      recipeIdx: 1, // Kek Batik Ganache - 35 bekas -> Insufficient Stock (needs 1750g Coklat Masakan, only 950g)
      qty: 35,
      recommendedQty: 18,
      predictedDemand: 24,
      budget: 550,
      date: addDays(1),
      rationale: 'Weekend dessert pre-orders rising, but dark chocolate compound stock limits max output.',
    },
    {
      recipeIdx: 4, // Brownies Kedut Premium - 40 boxes -> Over Budget if budget is 320
      qty: 40,
      recommendedQty: 32,
      predictedDemand: 34,
      budget: 320,
      date: addDays(2),
      rationale: 'Corporate gift inquiry for 40 boxes; exceeds tight RM 320 batch budget.',
    },
  ];

  for (const up of upcomingPlans) {
    const rec = createdRecipes[up.recipeIdx];
    const evalRes = evaluateProductionPlan({
      targetQty: up.qty,
      overheadPerUnit: rec.overheadPerUnit,
      sellingPricePerUnit: rec.defaultSellingPrice,
      budgetLimit: up.budget,
      recipeItems: rec.items,
      inventory,
    });
    planInsert.run(
      userId,
      rec.id,
      rec.name,
      up.qty,
      up.recommendedQty,
      up.date,
      up.budget,
      rec.defaultSellingPrice,
      evalRes.estimatedIngredientCost,
      evalRes.estimatedOverheadCost,
      evalRes.estimatedTotalCost,
      evalRes.costPerUnit,
      up.predictedDemand,
      up.rationale,
      evalRes.feasibilityStatus,
      JSON.stringify(evalRes.feasibilityReasons),
      JSON.stringify(evalRes.ingredientsSnapshot),
      'planned',
      now
    );
  }

  // Initial stock movements
  const sampleMovements = [
    {
      name: 'Biskut Marie',
      changeQty: 1800,
      type: 'purchase',
      totalCost: 23.4,
      ref: 'INV-8812',
      notes: 'Restock 6 packs x 300g',
      date: addDays(-5),
    },
    {
      name: 'Butter (Salted)',
      changeQty: 1250,
      type: 'receipt_scan',
      totalCost: 72.5,
      ref: 'RCPT-045199',
      notes: 'Scanned from Tey Seng Supermarket receipt',
      date: addDays(-3),
    },
    {
      name: 'Coklat Masakan (Dark Compound)',
      changeQty: -1050,
      type: 'production',
      totalCost: 25.2,
      ref: 'BATCH-KB-18',
      notes: 'Used for Kek Batik Indulgence batch',
      date: addDays(-2),
    },
  ];

  for (const m of sampleMovements) {
    const ing = ingIds.get(m.name);
    if (ing) {
      movInsert.run(
        userId,
        ing.id,
        m.name,
        m.changeQty,
        ing.unit,
        m.type,
        ing.costPerUnit,
        m.totalCost,
        m.ref,
        m.notes,
        m.date + 'T10:15:00.000Z'
      );
    }
  }
}

const KEK_BATIK_DEFAULT_INGREDIENTS = [
  {
    name: 'Biskut Marie',
    category: 'Dry Goods',
    unit: 'g',
    stockQty: 3600,
    minStockQty: 1200,
    packSize: 300,
    packPrice: 3.9,
    supplier: 'Tey Seng Supermarket',
  },
  {
    name: 'Butter (Salted)',
    category: 'Dairy & Fats',
    unit: 'g',
    stockQty: 2250,
    minStockQty: 1000,
    packSize: 250,
    packPrice: 14.5,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Susu Pekat Manis',
    category: 'Dairy & Fats',
    unit: 'g',
    stockQty: 3120,
    minStockQty: 1560,
    packSize: 500,
    packPrice: 3.9,
    supplier: 'Tey Seng Supermarket',
  },
  {
    name: 'Milo Chocolate Malt',
    category: 'Chocolate & Cocoa',
    unit: 'g',
    stockQty: 1800,
    minStockQty: 800,
    packSize: 1000,
    packPrice: 21.5,
    supplier: 'Mydin Wholesale',
  },
  {
    name: 'Serbuk Koko',
    category: 'Chocolate & Cocoa',
    unit: 'g',
    stockQty: 750,
    minStockQty: 500,
    packSize: 500,
    packPrice: 18.9,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Coklat Masakan (Dark Compound)',
    category: 'Chocolate & Cocoa',
    unit: 'g',
    stockQty: 950,
    minStockQty: 1000,
    packSize: 1000,
    packPrice: 24.0,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Whipping Cream',
    category: 'Dairy & Fats',
    unit: 'ml',
    stockQty: 1500,
    minStockQty: 1000,
    packSize: 1000,
    packPrice: 19.8,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Serbuk Horlicks',
    category: 'Dry Goods',
    unit: 'g',
    stockQty: 1200,
    minStockQty: 400,
    packSize: 400,
    packPrice: 15.8,
    supplier: 'Mydin Wholesale',
  },
  {
    name: 'Cream Cheese',
    category: 'Dairy & Fats',
    unit: 'g',
    stockQty: 1250,
    minStockQty: 500,
    packSize: 250,
    packPrice: 11.5,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Esen Vanila',
    category: 'Baking & Flavouring',
    unit: 'ml',
    stockQty: 150,
    minStockQty: 50,
    packSize: 50,
    packPrice: 4.5,
    supplier: 'Bake With Yen',
  },
  {
    name: 'Susu Cair',
    category: 'Dairy & Fats',
    unit: 'ml',
    stockQty: 1170,
    minStockQty: 390,
    packSize: 390,
    packPrice: 3.8,
    supplier: 'Tey Seng Supermarket',
  },
  {
    name: 'Telur Gred A',
    category: 'Fresh Produce',
    unit: 'pcs',
    stockQty: 42,
    minStockQty: 30,
    packSize: 30,
    packPrice: 15.6,
    supplier: 'Pasar Borong Selangor',
  },
  {
    name: 'Gula Kastor',
    category: 'Dry Goods',
    unit: 'g',
    stockQty: 2500,
    minStockQty: 1000,
    packSize: 1000,
    packPrice: 4.8,
    supplier: 'Mydin Wholesale',
  },
  {
    name: 'Tepung Gandum',
    category: 'Dry Goods',
    unit: 'g',
    stockQty: 4000,
    minStockQty: 1500,
    packSize: 1000,
    packPrice: 3.4,
    supplier: 'Mydin Wholesale',
  },
  {
    name: 'Bekas Plastik 500ml + Sudu',
    category: 'Packaging',
    unit: 'pcs',
    stockQty: 160,
    minStockQty: 50,
    packSize: 50,
    packPrice: 18.5,
    supplier: 'SK Packaging PJ',
  },
];

export function syncKekBatikCatalogForUser(userId: number): {
  addedIngredients: number;
  syncedRecipes: number;
} {
  const now = new Date().toISOString();
  const existingIngs = getIngredientsByUser(userId);
  const ingMap = new Map<string, Ingredient>();
  for (const ing of existingIngs) {
    ingMap.set(ing.name.trim().toLowerCase(), ing);
  }

  const ingInsert = db.prepare(`
    INSERT INTO ingredients (user_id, name, category, unit, stock_qty, min_stock_qty, cost_per_unit, pack_size, pack_price, supplier, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let addedIngredients = 0;
  for (const def of KEK_BATIK_DEFAULT_INGREDIENTS) {
    const key = def.name.trim().toLowerCase();
    if (!ingMap.has(key)) {
      const cpu = Number((def.packPrice / def.packSize).toFixed(6));
      const r = ingInsert.run(
        userId,
        def.name,
        def.category,
        def.unit,
        def.stockQty,
        def.minStockQty,
        cpu,
        def.packSize,
        def.packPrice,
        def.supplier,
        now
      );
      ingMap.set(key, {
        id: Number(r.lastInsertRowid),
        userId,
        name: def.name,
        category: def.category,
        unit: def.unit,
        stockQty: def.stockQty,
        minStockQty: def.minStockQty,
        costPerUnit: cpu,
        packSize: def.packSize,
        packPrice: def.packPrice,
        supplier: def.supplier,
        updatedAt: now,
      });
      addedIngredients++;
    }
  }

  const existingRecipes = getRecipesByUser(userId);
  const recipeInsert = db.prepare(`
    INSERT INTO recipes (user_id, name, category, yield_unit, overhead_per_unit, default_selling_price, prep_notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const itemDelete = db.prepare(`DELETE FROM recipe_items WHERE recipe_id = ?`);
  const itemInsert = db.prepare(`
    INSERT INTO recipe_items (recipe_id, ingredient_id, ingredient_name, qty_per_unit, unit)
    VALUES (?, ?, ?, ?, ?)
  `);

  let syncedRecipes = 0;

  for (const variant of KEK_BATIK_CATALOG) {
    const match = existingRecipes.find(
      (r) =>
        r.name.toLowerCase() === variant.name.toLowerCase() ||
        variant.aliases.some((alias) => alias.toLowerCase() === r.name.toLowerCase())
    );

    if (!match) {
      const r = recipeInsert.run(
        userId,
        variant.name,
        variant.category,
        variant.yieldUnit,
        variant.tiers[0].overheadPerUnit,
        variant.tiers[0].suggestedPrice,
        `${variant.description} ${variant.optionalNotes}`,
        now
      );
      const recipeId = Number(r.lastInsertRowid);
      for (const bi of variant.baseItems) {
        const ing = ingMap.get(bi.ingredientName.toLowerCase());
        if (ing) {
          itemInsert.run(recipeId, ing.id, ing.name, bi.qtyPerUnit, ing.unit);
        }
      }
      syncedRecipes++;
    } else if (
      match.name === 'Kek Batik Classic' ||
      (variant.id === 'kek-batik-indulgence' &&
        !match.items.some((it) => it.ingredientName.toLowerCase() === 'cream cheese'))
    ) {
      // Upgrade legacy seed naming/layers without removing historical plan links
      db.prepare(
        `UPDATE recipes
         SET name = ?, category = ?, yield_unit = ?, overhead_per_unit = ?, default_selling_price = ?, prep_notes = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        variant.name,
        variant.category,
        variant.yieldUnit,
        variant.tiers[0].overheadPerUnit,
        variant.tiers[0].suggestedPrice,
        `${variant.description} ${variant.optionalNotes}`,
        match.id,
        userId
      );
      itemDelete.run(match.id);
      for (const bi of variant.baseItems) {
        const ing = ingMap.get(bi.ingredientName.toLowerCase());
        if (ing) {
          itemInsert.run(match.id, ing.id, ing.name, bi.qtyPerUnit, ing.unit);
        }
      }
      syncedRecipes++;
    }
  }

  return { addedIngredients, syncedRecipes };
}

function syncAllKekBatikWorkspaces(): void {
  const users = db.prepare('SELECT id FROM users').all() as Array<{ id: number }>;
  for (const u of users) {
    syncKekBatikCatalogForUser(u.id);
  }
}

// Query mappers
export function mapUserRow(row: any): UserProfile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    businessName: row.business_name,
    businessType: row.business_type,
    currency: row.currency,
    defaultBudget: row.default_budget,
    dailyCapacityHours: row.daily_capacity_hours ?? null,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

export function getIngredientsByUser(userId: number): Ingredient[] {
  const rows = db
    .prepare('SELECT * FROM ingredients WHERE user_id = ? ORDER BY name ASC')
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    stockQty: r.stock_qty,
    minStockQty: r.min_stock_qty,
    costPerUnit: r.cost_per_unit,
    packSize: r.pack_size,
    packPrice: r.pack_price,
    supplier: r.supplier,
    updatedAt: r.updated_at,
  }));
}

export function getStockMovementsByUser(userId: number): StockMovement[] {
  const rows = db
    .prepare('SELECT * FROM stock_movements WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 120')
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    ingredientId: r.ingredient_id,
    ingredientName: r.ingredient_name,
    changeQty: r.change_qty,
    unit: r.unit,
    movementType: r.movement_type,
    unitCost: r.unit_cost,
    totalCost: r.total_cost,
    reference: r.reference,
    notes: r.notes,
    createdAt: r.created_at,
  }));
}

export function getRecipesByUser(userId: number): Recipe[] {
  const rows = db
    .prepare('SELECT * FROM recipes WHERE user_id = ? ORDER BY name ASC')
    .all(userId) as any[];
  const itemStmt = db.prepare('SELECT * FROM recipe_items WHERE recipe_id = ? ORDER BY id ASC');

  return rows.map((r) => {
    const items = (itemStmt.all(r.id) as any[]).map((it) => ({
      id: it.id,
      recipeId: it.recipe_id,
      ingredientId: it.ingredient_id,
      ingredientName: it.ingredient_name,
      qtyPerUnit: it.qty_per_unit,
      unit: it.unit,
    }));
    return {
      id: r.id,
      userId: r.user_id,
      name: r.name,
      category: r.category,
      yieldUnit: r.yield_unit,
      overheadPerUnit: r.overhead_per_unit,
      defaultSellingPrice: r.default_selling_price,
      prepNotes: r.prep_notes,
      maxDailyCapacity: r.max_daily_capacity ?? null,
      prepHoursPerUnit: r.prep_hours_per_unit ?? null,
      shelfLifeDays: r.shelf_life_days ?? null,
      shelfLifeIsEstimate: r.shelf_life_is_estimate !== undefined ? Boolean(r.shelf_life_is_estimate) : true,
      shelfLifeNote: r.shelf_life_note ?? '',
      fixedBatchOverhead: Number(r.fixed_batch_overhead ?? 0),
      items,
      createdAt: r.created_at,
    };
  });
}

export function getPlansByUser(userId: number): ProductionPlan[] {
  const rows = db
    .prepare('SELECT * FROM production_plans WHERE user_id = ? ORDER BY planned_date DESC, id DESC')
    .all(userId) as any[];
  return rows.map(mapPlanRow);
}

export function mapPlanRow(r: any): ProductionPlan {
  return {
    id: r.id,
    userId: r.user_id,
    recipeId: r.recipe_id,
    foodName: r.food_name,
    targetQty: r.target_qty,
    recommendedQty: r.recommended_qty,
    plannedDate: r.planned_date,
    budgetLimit: r.budget_limit,
    sellingPricePerUnit: r.selling_price_per_unit,
    estimatedIngredientCost: r.estimated_ingredient_cost,
    estimatedOverheadCost: r.estimated_overhead_cost,
    estimatedTotalCost: r.estimated_total_cost,
    costPerUnit: r.cost_per_unit,
    predictedDemand: r.predicted_demand,
    aiRationale: r.ai_rationale,
    feasibilityStatus: r.feasibility_status,
    feasibilityReasons: JSON.parse(r.feasibility_reasons_json || '[]'),
    ingredientsSnapshot: JSON.parse(r.ingredients_snapshot_json || '[]'),
    status: r.status,
    planningHorizonDays: r.planning_horizon_days ?? 1,
    demandSource: r.demand_source ?? 'manual',
    wmaBaselineQty: r.wma_baseline_qty ?? null,
    estimatedFixedOverhead: Number(r.estimated_fixed_overhead ?? 0),
    hasIncompleteCost: Boolean(r.has_incomplete_cost),
    constraintSummary: JSON.parse(r.constraint_summary_json || '{}'),
    recordSource: r.record_source ?? 'user',
    createdAt: r.created_at,
  };
}

export function getLogsByUser(userId: number): ProductionLog[] {
  const rows = db
    .prepare('SELECT * FROM production_logs WHERE user_id = ? ORDER BY logged_date DESC, id DESC')
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    planId: r.plan_id,
    foodName: r.food_name,
    plannedQty: r.planned_qty,
    actualQty: r.actual_qty,
    wastageQty: r.wastage_qty,
    actualCost: r.actual_cost,
    actualRevenue: r.actual_revenue,
    soldQty: r.sold_qty ?? null,
    carryoverQty: r.carryover_qty ?? null,
    sampleConsumptionQty: r.sample_consumption_qty ?? null,
    otherUnclassifiedQty: r.other_unclassified_qty ?? null,
    costIsEstimated: Boolean(r.cost_is_estimated),
    recordSource: r.record_source ?? 'user',
    notes: r.notes,
    loggedDate: r.logged_date,
    createdAt: r.created_at,
  }));
}

export function getReceiptsByUser(userId: number): ReceiptRecord[] {
  const rows = db
    .prepare('SELECT * FROM receipts WHERE user_id = ? ORDER BY receipt_date DESC, id DESC')
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    vendorName: r.vendor_name,
    receiptDate: r.receipt_date,
    totalAmount: r.total_amount,
    items: JSON.parse(r.items_json || '[]'),
    appliedToStock: Boolean(r.applied_to_stock),
    createdAt: r.created_at,
  }));
}

export function getBudgetsByUser(userId: number): BudgetSetting[] {
  const rows = db
    .prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY id DESC')
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    name: r.name,
    period: r.period,
    amountLimit: r.amount_limit,
    active: Boolean(r.active),
    createdAt: r.created_at,
  }));
}

export function getSavedLocationsByUser(userId: number): SavedLocation[] {
  const rows = db
    .prepare(
      `SELECT * FROM saved_locations
       WHERE user_id = ?
       ORDER BY CASE WHEN role = 'kitchen' THEN 0 ELSE 1 END, updated_at DESC, id DESC`
    )
    .all(userId) as any[];
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    label: r.label,
    role: r.role,
    placeId: r.place_id,
    placeName: r.place_name,
    formattedAddress: r.formatted_address,
    lat: Number(r.lat),
    lng: Number(r.lng),
    notes: r.notes,
    updatedAt: r.updated_at,
  }));
}
