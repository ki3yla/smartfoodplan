import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  generateResetCode,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './server/auth.ts';
import {
  db,
  getBudgetsByUser,
  getIngredientsByUser,
  getLogsByUser,
  getPlansByUser,
  getReceiptsByUser,
  getRecipesByUser,
  getStockMovementsByUser,
  initDatabase,
  mapPlanRow,
  mapUserRow,
  seedStarterCatalogForUser,
  syncKekBatikCatalogForUser,
} from './server/db.ts';
import { evaluateProductionPlan, generateAlternativePlans, round2 } from './server/feasibility.ts';
import {
  analyzeCostOpportunitiesWithAI,
  checkInventoryLiveWithAI,
  forecastDemandWithAI,
  generateRestockPlanWithAI,
  scanReceiptWithAI,
} from './server/gemini.ts';
import { buildSvmResearchOverview, predictWithSvm } from './server/svm.ts';
import type { DashboardSummary, RecipeItem, ScannedReceiptItem } from './src/types.ts';

interface AuthedRequest extends Request {
  userId?: number;
  rawToken?: string;
}

initDatabase();

const app = express();
app.use(express.json({ limit: '12mb' }));

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();
  const session = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .get(tokenHash, nowIso) as { user_id: number; expires_at: string } | undefined;

  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.userId = session.user_id;
  req.rawToken = rawToken;
  next();
}

function createSessionForUser(userId: number): string {
  const { rawToken, tokenHash, expiresAt } = generateSessionToken();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, now);
  return rawToken;
}

// ---------------- AUTH ROUTES ----------------

app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const {
      email,
      password,
      fullName,
      businessName,
      businessType,
      currency,
      includeSampleData,
    } = req.body ?? {};

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const cleanName = String(fullName || '').trim();
    const cleanBiz = String(businessName || '').trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanPass.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (!cleanName || !cleanBiz) {
      res.status(400).json({ error: 'Full name and business name are required.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(cleanPass);
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, full_name, business_name, business_type, currency, default_budget, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        cleanEmail,
        passwordHash,
        cleanName,
        cleanBiz,
        String(businessType || 'Bakery & Kuih').trim(),
        String(currency || 'RM').trim() || 'RM',
        500,
        now
      );

    const userId = Number(result.lastInsertRowid);
    if (includeSampleData) {
      seedStarterCatalogForUser(userId, true);
    }

    const token = createSessionForUser(userId);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    res.status(201).json({ token, user: mapUserRow(userRow) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const cleanPass = String(req.body?.password || '');

    if (!cleanEmail || !cleanPass) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as any;
    if (!userRow || userRow.is_demo === 1 || !verifyPassword(cleanPass, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSessionForUser(userRow.id);
    res.json({ token, user: mapUserRow(userRow) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Login failed.' });
  }
});

app.post('/api/auth/demo', (_req: Request, res: Response) => {
  try {
    const demoUser = db.prepare('SELECT * FROM users WHERE is_demo = 1 LIMIT 1').get() as any;
    if (!demoUser) {
      res.status(404).json({ error: 'Sample workspace is not available.' });
      return;
    }
    const token = createSessionForUser(demoUser.id);
    res.json({ token, user: mapUserRow(demoUser) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to launch sample workspace.' });
  }
});

const RESET_RATE_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_IP_LIMIT = 10;
const FORGOT_EMAIL_LIMIT = 3;
const RESET_IP_LIMIT = 15;
const RESET_EMAIL_LIMIT = 10;
const MAX_RESET_CODE_ATTEMPTS = 5;
const WEBHOOK_TIMEOUT_MS = 8000;

const rateLimitBuckets = new Map<string, number[]>();
const resetCodeAttempts = new Map<number, number>();

function isRateLimited(key: string, maxRequests: number, windowMs = RESET_RATE_WINDOW_MS): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (rateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    rateLimitBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  rateLimitBuckets.set(key, recent);

  if (rateLimitBuckets.size > 5000) {
    for (const [k, list] of rateLimitBuckets) {
      const pruned = list.filter((ts) => ts > cutoff);
      if (pruned.length === 0) rateLimitBuckets.delete(k);
      else rateLimitBuckets.set(k, pruned);
    }
  }
  return false;
}

function hashesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function invalidateResetRecord(resetId: number): void {
  try {
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ? AND used = 0').run(resetId);
    resetCodeAttempts.delete(resetId);
  } catch {
    console.error('[auth][forgot-password] failed to invalidate reset record');
  }
}

function dispatchResetWebhook(
  resetId: number,
  webhookUrl: string,
  to: string,
  fullName: string,
  code: string
): void {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

  fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to,
      subject: 'Smart FoodPlan Password Reset Code',
      text: `Hi ${fullName}, your password reset code is ${code}. It expires in 15 minutes.`,
    }),
    signal: controller.signal,
  })
    .then((res) => {
      if (!res.ok) {
        invalidateResetRecord(resetId);
        console.error(`[auth][forgot-password] email webhook returned HTTP ${res.status}`);
      }
    })
    .catch((err: any) => {
      invalidateResetRecord(resetId);
      const kind = err?.name === 'AbortError' ? 'timeout' : 'network_error';
      console.error(`[auth][forgot-password] email webhook dispatch failed (${kind})`);
    })
    .finally(() => {
      clearTimeout(timer);
    });
}

app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    if (!webhookUrl) {
      res.status(503).json({
        ok: false,
        error:
          'Password reset email delivery is not configured on this server. Please contact the administrator.',
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (
      isRateLimited(`forgot:ip:${clientIp}`, FORGOT_IP_LIMIT) ||
      isRateLimited(`forgot:email:${cleanEmail}`, FORGOT_EMAIL_LIMIT)
    ) {
      res.status(429).json({
        ok: false,
        error: 'Too many password reset requests. Please try again later.',
      });
      return;
    }

    const userRow = db
      .prepare('SELECT id, email, full_name, is_demo FROM users WHERE email = ?')
      .get(cleanEmail) as any;

    if (userRow && userRow.is_demo !== 1) {
      const { code, codeHash, expiresAt } = generateResetCode();
      const now = new Date().toISOString();

      const issueCodeTx = db.transaction(() => {
        const oldRows = db
          .prepare('SELECT id FROM password_resets WHERE user_id = ? AND used = 0')
          .all(userRow.id) as Array<{ id: number }>;
        db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(
          userRow.id
        );
        for (const old of oldRows) {
          resetCodeAttempts.delete(old.id);
        }
        const insertRes = db
          .prepare(
            'INSERT INTO password_resets (user_id, email, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)'
          )
          .run(userRow.id, cleanEmail, codeHash, expiresAt, now);
        return Number(insertRes.lastInsertRowid);
      });
      const resetId = issueCodeTx();

      // Dispatch asynchronously with timeout so response time never reveals account existence
      dispatchResetWebhook(resetId, webhookUrl, cleanEmail, userRow.full_name, code);
    }

    res.json({
      ok: true,
      message: 'If an account matches this email, a 6-digit verification code has been dispatched.',
      deliveryMode: 'email',
    });
  } catch {
    console.error('[auth][forgot-password] failed to process reset request');
    res.status(500).json({ error: 'Failed to initiate password reset.' });
  }
});

app.post('/api/auth/reset-password', (req: Request, res: Response) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (
      isRateLimited(`reset:ip:${clientIp}`, RESET_IP_LIMIT) ||
      (cleanEmail && isRateLimited(`reset:email:${cleanEmail}`, RESET_EMAIL_LIMIT))
    ) {
      res.status(429).json({
        error: 'Too many verification attempts. Please try again later.',
      });
      return;
    }

    if (!cleanEmail || !code || newPassword.length < 6) {
      res
        .status(400)
        .json({ error: 'Valid email, 6-digit code, and password (min 6 chars) are required.' });
      return;
    }

    const codeHash = hashToken(code);
    const now = new Date().toISOString();
    const latestActive = db
      .prepare(
        `SELECT * FROM password_resets
         WHERE email = ? AND used = 0 AND expires_at > ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(cleanEmail, now) as any;

    if (!latestActive) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    if (!hashesMatch(String(latestActive.code_hash || ''), codeHash)) {
      const nextAttempts = (resetCodeAttempts.get(latestActive.id) || 0) + 1;
      if (nextAttempts >= MAX_RESET_CODE_ATTEMPTS) {
        db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(latestActive.id);
        resetCodeAttempts.delete(latestActive.id);
      } else {
        resetCodeAttempts.set(latestActive.id, nextAttempts);
      }
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    const applyResetTx = db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        newHash,
        latestActive.user_id
      );
      db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(
        latestActive.user_id
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(latestActive.user_id);
    });
    applyResetTx();
    resetCodeAttempts.delete(latestActive.id);

    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  } catch {
    console.error('[auth][reset-password] failed to complete password reset');
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.rawToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(req.rawToken));
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: mapUserRow(userRow) });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const { fullName, businessName, businessType, currency, defaultBudget } = req.body ?? {};
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as any;
  if (!current) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  db.prepare(
    `UPDATE users
     SET full_name = ?, business_name = ?, business_type = ?, currency = ?, default_budget = ?
     WHERE id = ?`
  ).run(
    String(fullName ?? current.full_name).trim(),
    String(businessName ?? current.business_name).trim(),
    String(businessType ?? current.business_type).trim(),
    String(currency ?? current.currency).trim() || 'RM',
    Number(defaultBudget ?? current.default_budget) || 0,
    req.userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  res.json({ user: mapUserRow(updated) });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body ?? {};
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as any;
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (userRow.is_demo === 1) {
    res.status(403).json({ error: 'Password changes are disabled for the shared sample workspace.' });
    return;
  }
  if (!verifyPassword(String(currentPassword || ''), userRow.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (String(newPassword || '').length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(String(newPassword)),
    req.userId
  );
  res.json({ ok: true, message: 'Password updated successfully.' });
});

// ---------------- DASHBOARD ----------------

app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const plans = getPlansByUser(userId);
  const ingredients = getIngredientsByUser(userId);
  const logs = getLogsByUser(userId);
  const movements = getStockMovementsByUser(userId);
  const receipts = getReceiptsByUser(userId);

  const activePlans = plans.filter((p) => p.status === 'planned');
  const completedPlans = plans.filter((p) => p.status === 'completed');

  const totalEstimatedCost = round2(
    activePlans.reduce((sum, p) => sum + p.estimatedTotalCost, 0)
  );
  const totalPredictedDemand = activePlans.reduce((sum, p) => sum + p.predictedDemand, 0);
  const totalActualProduced = logs.reduce((sum, l) => sum + l.actualQty, 0);
  const totalActualCost = round2(logs.reduce((sum, l) => sum + l.actualCost, 0));

  const lowStockAlerts = ingredients.filter((i) => i.stockQty <= i.minStockQty);
  const criticalCount = ingredients.filter((i) => i.stockQty <= i.minStockQty * 0.5).length;
  const lowCount = lowStockAlerts.length - criticalCount;
  const healthyCount = ingredients.length - lowStockAlerts.length;

  const recentActivities: DashboardSummary['recentActivities'] = [
    ...plans.slice(0, 4).map((p) => ({
      id: `plan-${p.id}`,
      type: 'plan' as const,
      title: `Planned ${p.targetQty} ${p.foodName}`,
      detail: `${p.feasibilityStatus} · Date ${p.plannedDate}`,
      amount: p.estimatedTotalCost,
      timestamp: p.createdAt,
    })),
    ...logs.slice(0, 3).map((l) => ({
      id: `log-${l.id}`,
      type: 'log' as const,
      title: `Logged ${l.actualQty} actual ${l.foodName}`,
      detail: `Planned ${l.plannedQty} · Wastage ${l.wastageQty}`,
      amount: l.actualCost,
      timestamp: l.createdAt,
    })),
    ...movements.slice(0, 3).map((m) => ({
      id: `mov-${m.id}`,
      type: 'stock' as const,
      title: `${m.changeQty >= 0 ? '+' : ''}${m.changeQty}${m.unit} ${m.ingredientName}`,
      detail: `${m.movementType.replace('_', ' ')} · ${m.notes || m.reference}`,
      amount: m.totalCost,
      timestamp: m.createdAt,
    })),
    ...receipts.slice(0, 2).map((r) => ({
      id: `rcpt-${r.id}`,
      type: 'receipt' as const,
      title: `Scanned receipt from ${r.vendorName}`,
      detail: `${r.items.length} items · ${r.receiptDate}`,
      amount: r.totalAmount,
      timestamp: r.createdAt,
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 8);

  // Build chronological cost & production chart series from plans & logs
  const byDate = new Map<
    string,
    { label: string; plannedCost: number; actualCost: number; plannedQty: number; actualQty: number }
  >();
  for (const p of [...plans].reverse()) {
    const entry = byDate.get(p.plannedDate) || {
      label: p.plannedDate,
      plannedCost: 0,
      actualCost: 0,
      plannedQty: 0,
      actualQty: 0,
    };
    entry.plannedCost = round2(entry.plannedCost + p.estimatedTotalCost);
    entry.plannedQty += p.targetQty;
    byDate.set(p.plannedDate, entry);
  }
  for (const l of [...logs].reverse()) {
    const entry = byDate.get(l.loggedDate) || {
      label: l.loggedDate,
      plannedCost: 0,
      actualCost: 0,
      plannedQty: 0,
      actualQty: 0,
    };
    entry.actualCost = round2(entry.actualCost + l.actualCost);
    entry.actualQty += l.actualQty;
    byDate.set(l.loggedDate, entry);
  }

  const costSeries = Array.from(byDate.values())
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(-8);

  const topIngredientsByValue = [...ingredients]
    .map((i) => ({
      name: i.name,
      value: round2(i.stockQty * i.costPerUnit),
      stockQty: i.stockQty,
      unit: i.unit,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const summary: DashboardSummary = {
    totalPlans: plans.length,
    activePlans: activePlans.length,
    completedPlans: completedPlans.length,
    totalEstimatedCost,
    totalPredictedDemand,
    totalActualProduced,
    totalActualCost,
    stockSummary: {
      total: ingredients.length,
      healthy: Math.max(0, healthyCount),
      low: Math.max(0, lowCount),
      critical: Math.max(0, criticalCount),
    },
    lowStockAlerts,
    recentActivities,
    costSeries,
    topIngredientsByValue,
  };

  res.json(summary);
});

// ---------------- INGREDIENTS & STOCK ----------------

app.get('/api/ingredients', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ ingredients: getIngredientsByUser(req.userId!) });
});

app.post('/api/ingredients', requireAuth, (req: AuthedRequest, res: Response) => {
  const {
    name,
    category,
    unit,
    stockQty,
    minStockQty,
    packSize,
    packPrice,
    costPerUnit,
    pricingMode,
    supplier,
  } = req.body ?? {};

  const cleanName = String(name || '').trim();
  if (!cleanName) {
    res.status(400).json({ error: 'Ingredient name is required.' });
    return;
  }

  const pSize = Math.max(0.0001, Number(packSize) || 1);
  let pPrice = Math.max(0, Number(packPrice) || 0);
  let computedCpu = Number((pPrice / pSize).toFixed(6));

  if (pricingMode === 'unit' && costPerUnit !== undefined && Number.isFinite(Number(costPerUnit))) {
    computedCpu = Math.max(0, Number(Number(costPerUnit).toFixed(6)));
    pPrice = round2(computedCpu * pSize);
  } else if (pricingMode !== 'pack' && costPerUnit !== undefined && Number(costPerUnit) >= 0 && packPrice === undefined) {
    computedCpu = Math.max(0, Number(Number(costPerUnit).toFixed(6)));
    pPrice = round2(computedCpu * pSize);
  }
  const qty = Math.max(0, Number(stockQty) || 0);
  const minQty = Math.max(0, Number(minStockQty) || 0);
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO ingredients (user_id, name, category, unit, stock_qty, min_stock_qty, cost_per_unit, pack_size, pack_price, supplier, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.userId,
      cleanName,
      String(category || 'Dry Goods').trim(),
      String(unit || 'g').trim(),
      qty,
      minQty,
      computedCpu,
      pSize,
      pPrice,
      String(supplier || '').trim(),
      now
    );

  const ingId = Number(result.lastInsertRowid);
  if (qty > 0) {
    db.prepare(
      `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
       VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, 'INIT', 'Initial stock entry', ?)`
    ).run(
      req.userId,
      ingId,
      cleanName,
      qty,
      String(unit || 'g').trim(),
      computedCpu,
      round2(qty * computedCpu),
      now
    );
  }

  res.status(201).json({ ingredients: getIngredientsByUser(req.userId!) });
});

app.put('/api/ingredients/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const ingId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM ingredients WHERE id = ? AND user_id = ?')
    .get(ingId, req.userId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Ingredient not found.' });
    return;
  }

  const {
    name,
    category,
    unit,
    stockQty,
    minStockQty,
    packSize,
    packPrice,
    costPerUnit,
    pricingMode,
    supplier,
  } = req.body ?? {};

  const pSize = Math.max(0.0001, Number(packSize ?? existing.pack_size) || 1);
  let pPrice = Math.max(0, Number(packPrice ?? existing.pack_price) || 0);
  let computedCpu = Number((pPrice / pSize).toFixed(6));

  if (pricingMode === 'unit' && costPerUnit !== undefined && Number.isFinite(Number(costPerUnit))) {
    computedCpu = Math.max(0, Number(Number(costPerUnit).toFixed(6)));
    pPrice = round2(computedCpu * pSize);
  } else if (pricingMode !== 'pack' && costPerUnit !== undefined && Number.isFinite(Number(costPerUnit)) && packPrice === undefined) {
    computedCpu = Math.max(0, Number(Number(costPerUnit).toFixed(6)));
    pPrice = round2(computedCpu * pSize);
  }
  const newQty = Math.max(0, Number(stockQty ?? existing.stock_qty) || 0);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE ingredients
     SET name = ?, category = ?, unit = ?, stock_qty = ?, min_stock_qty = ?, cost_per_unit = ?, pack_size = ?, pack_price = ?, supplier = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    String(name ?? existing.name).trim(),
    String(category ?? existing.category).trim(),
    String(unit ?? existing.unit).trim(),
    newQty,
    Math.max(0, Number(minStockQty ?? existing.min_stock_qty) || 0),
    computedCpu,
    pSize,
    pPrice,
    String(supplier ?? existing.supplier).trim(),
    now,
    ingId,
    req.userId
  );

  const delta = round2(newQty - existing.stock_qty);
  if (delta !== 0) {
    db.prepare(
      `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
       VALUES (?, ?, ?, ?, ?, 'adjustment', ?, ?, 'EDIT', 'Updated ingredient stock level', ?)`
    ).run(
      req.userId,
      ingId,
      String(name ?? existing.name).trim(),
      delta,
      String(unit ?? existing.unit).trim(),
      computedCpu,
      round2(Math.abs(delta) * computedCpu),
      now
    );
  }

  res.json({ ingredients: getIngredientsByUser(req.userId!) });
});

app.post('/api/ingredients/:id/adjust', requireAuth, (req: AuthedRequest, res: Response) => {
  const ingId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM ingredients WHERE id = ? AND user_id = ?')
    .get(ingId, req.userId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Ingredient not found.' });
    return;
  }

  const { deltaQty, movementType, notes, reference, purchaseTotalCost, updatePrice } = req.body ?? {};
  const delta = Number(deltaQty);
  if (!Number.isFinite(delta) || delta === 0) {
    res.status(400).json({ error: 'Non-zero quantity change is required.' });
    return;
  }

  const updatedQty = Math.max(0, round2(existing.stock_qty + delta));
  const now = new Date().toISOString();
  const mType = ['purchase', 'production', 'adjustment', 'wastage'].includes(movementType)
    ? movementType
    : delta > 0
      ? 'purchase'
      : 'adjustment';

  const hasPurchaseCost =
    mType === 'purchase' &&
    delta > 0 &&
    purchaseTotalCost !== undefined &&
    purchaseTotalCost !== '' &&
    Number.isFinite(Number(purchaseTotalCost)) &&
    Number(purchaseTotalCost) >= 0;

  const effectiveTotalCost = hasPurchaseCost
    ? round2(Number(purchaseTotalCost))
    : round2(Math.abs(delta) * existing.cost_per_unit);

  const effectiveUnitCost = hasPurchaseCost
    ? Number((effectiveTotalCost / Math.abs(delta)).toFixed(6))
    : existing.cost_per_unit;

  if (hasPurchaseCost && updatePrice) {
    db.prepare(
      `UPDATE ingredients
       SET stock_qty = ?, cost_per_unit = ?, pack_size = ?, pack_price = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(updatedQty, effectiveUnitCost, Math.abs(delta), effectiveTotalCost, now, ingId, req.userId);
  } else {
    db.prepare('UPDATE ingredients SET stock_qty = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      updatedQty,
      now,
      ingId,
      req.userId
    );
  }

  db.prepare(
    `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.userId,
    ingId,
    existing.name,
    delta,
    existing.unit,
    mType,
    effectiveUnitCost,
    effectiveTotalCost,
    String(reference || 'MANUAL').trim(),
    String(notes || '').trim(),
    now
  );

  res.json({
    ingredients: getIngredientsByUser(req.userId!),
    movements: getStockMovementsByUser(req.userId!),
  });
});

app.patch('/api/ingredients/prices', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const updates = req.body?.updates;
  if (!Array.isArray(updates) || updates.length === 0) {
    res.status(400).json({ error: 'At least one ingredient price update is required.' });
    return;
  }

  const now = new Date().toISOString();
  const findStmt = db.prepare('SELECT * FROM ingredients WHERE id = ? AND user_id = ?');
  const updateStmt = db.prepare(
    `UPDATE ingredients
     SET pack_size = ?, pack_price = ?, cost_per_unit = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  );

  const runBatch = db.transaction((rows: any[]) => {
    for (const row of rows) {
      const id = Number(row.id);
      if (!Number.isFinite(id)) continue;
      const existing = findStmt.get(id, userId) as any;
      if (!existing) continue;

      const pSize = Math.max(0.0001, Number(row.packSize ?? existing.pack_size) || 1);
      let pPrice = Math.max(0, Number(row.packPrice ?? existing.pack_price) || 0);
      let cpu = Number((pPrice / pSize).toFixed(6));

      if (row.pricingMode === 'unit' && Number.isFinite(Number(row.costPerUnit))) {
        cpu = Math.max(0, Number(Number(row.costPerUnit).toFixed(6)));
        pPrice = round2(cpu * pSize);
      }

      updateStmt.run(pSize, pPrice, cpu, now, id, userId);
    }
  });

  runBatch(updates);
  res.json({ ingredients: getIngredientsByUser(userId) });
});

app.delete('/api/ingredients/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const ingId = Number(req.params.id);
  db.prepare('DELETE FROM ingredients WHERE id = ? AND user_id = ?').run(ingId, req.userId);
  res.json({ ingredients: getIngredientsByUser(req.userId!) });
});

app.get('/api/stock-movements', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ movements: getStockMovementsByUser(req.userId!) });
});

app.post('/api/inventory/restock-plan', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
    const defaultBudget = Math.max(1, Number(userRow?.default_budget) || 550);
    const rawBudget = Number(req.body?.restockBudget);
    const restockBudgetMyr =
      Number.isFinite(rawBudget) && rawBudget > 0 ? round2(rawBudget) : defaultBudget;

    const ingredients = getIngredientsByUser(userId);
    const recipes = getRecipesByUser(userId);
    const plans = getPlansByUser(userId);
    const logs = getLogsByUser(userId);
    const budgets = getBudgetsByUser(userId);
    const movements = getStockMovementsByUser(userId);

    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const nextWeekStr = nextWeek.toISOString().slice(0, 10);

    const plannedOnly = plans.filter((p) => p.status === 'planned');
    const next7DayPlans = plannedOnly.filter(
      (p) => p.plannedDate >= todayStr && p.plannedDate <= nextWeekStr
    );
    const schedulePlans = (next7DayPlans.length > 0 ? next7DayPlans : plannedOnly).slice(0, 10);

    const usageMap = new Map<
      string,
      { ingredientName: string; unit: string; totalUsed: number; totalWasted: number }
    >();
    for (const m of movements) {
      if (m.movementType !== 'production' && m.movementType !== 'wastage') continue;
      const key = `${m.ingredientName.toLowerCase()}__${m.unit}`;
      const existing = usageMap.get(key) || {
        ingredientName: m.ingredientName,
        unit: m.unit,
        totalUsed: 0,
        totalWasted: 0,
      };
      const absQty = Math.abs(m.changeQty);
      if (m.movementType === 'production') {
        existing.totalUsed = round2(existing.totalUsed + absQty);
      } else {
        existing.totalWasted = round2(existing.totalWasted + absQty);
      }
      usageMap.set(key, existing);
    }

    let svmPrediction: {
      costRiskClassification?: string;
      optimalLowCostQty?: number;
      keyCostFactors?: Array<{ factor: string; riskLevel: string; finding: string }>;
    } | null = null;
    try {
      const overview = buildSvmResearchOverview({
        recipes,
        ingredients,
        plans,
        logs,
        budgets,
        defaultBudget,
      });
      svmPrediction = {
        costRiskClassification: overview.defaultPrediction?.svcClassification,
        optimalLowCostQty: overview.defaultPrediction?.optimalLowCostQty,
        keyCostFactors: overview.keyFactors.slice(0, 4).map((f) => ({
          factor: f.factor,
          riskLevel: f.riskLevel,
          finding: f.finding,
        })),
      };
    } catch {
      svmPrediction = null;
    }

    const restockPlan = await generateRestockPlanWithAI({
      businessName: userRow?.business_name || 'Smart FoodPlan Business',
      businessType: userRow?.business_type || 'Small Food Producer',
      restockBudgetMyr,
      currentInventory: ingredients.map((ing) => ({
        name: ing.name,
        category: ing.category,
        unit: ing.unit,
        stockQty: ing.stockQty,
        minStockQty: ing.minStockQty,
        packSize: ing.packSize,
        packPriceMyr: ing.packPrice,
        costPerUnitMyr: ing.costPerUnit,
        supplier: ing.supplier,
      })),
      productionScheduleNext7Days: schedulePlans.map((p) => ({
        foodName: p.foodName,
        plannedDate: p.plannedDate,
        targetQty: p.targetQty,
        recommendedQty: p.recommendedQty,
        feasibilityStatus: p.feasibilityStatus,
        ingredientsNeeded: p.ingredientsSnapshot.map((s) => ({
          ingredientName: s.ingredientName,
          requiredQty: s.requiredQty,
          unit: s.unit,
          shortfallQty: s.shortfallQty,
        })),
      })),
      historicalUsageSummary: Array.from(usageMap.values()),
      svmPrediction,
    });

    res.json({
      restockPlan,
      meta: {
        inventoryCount: ingredients.length,
        upcomingPlansCount: schedulePlans.length,
        budgetLimitMyr: restockBudgetMyr,
      },
    });
  } catch (err: any) {
    res.status(502).json({
      error:
        err?.message || 'Unable to generate AI restock plan right now. Please try again later.',
    });
  }
});

app.post('/api/inventory/live-check', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;

    // Always read fresh live rows from SQLite for real-time accuracy
    const ingredients = getIngredientsByUser(userId);
    const plans = getPlansByUser(userId);
    const movements = getStockMovementsByUser(userId);

    const activePlans = plans.filter((p) => p.status === 'planned');
    const outOfStockCount = ingredients.filter((i) => i.stockQty <= 0).length;
    const lowCount = ingredients.filter((i) => i.stockQty > 0 && i.stockQty <= i.minStockQty).length;
    const healthyCount = ingredients.filter((i) => i.stockQty > i.minStockQty).length;
    const totalStockValueMyr = round2(
      ingredients.reduce((sum, i) => sum + i.stockQty * i.costPerUnit, 0)
    );

    const snapshot = {
      totalItems: ingredients.length,
      healthyCount,
      lowCount,
      outOfStockCount,
      totalStockValueMyr,
      activePlansCount: activePlans.length,
    };

    const check = await checkInventoryLiveWithAI({
      businessName: userRow?.business_name || 'Smart FoodPlan Business',
      businessType: userRow?.business_type || 'Small Food Producer',
      currentInventory: ingredients.map((ing) => ({
        name: ing.name,
        category: ing.category,
        unit: ing.unit,
        stockQty: ing.stockQty,
        minStockQty: ing.minStockQty,
        packSize: ing.packSize,
        packPriceMyr: ing.packPrice,
        costPerUnitMyr: ing.costPerUnit,
        supplier: ing.supplier,
        updatedAt: ing.updatedAt,
      })),
      activePlans: activePlans.slice(0, 10).map((p) => ({
        foodName: p.foodName,
        plannedDate: p.plannedDate,
        targetQty: p.targetQty,
        feasibilityStatus: p.feasibilityStatus,
        shortfalls: p.ingredientsSnapshot
          .filter((s) => s.shortfallQty > 0 || s.stockState !== 'ok')
          .map((s) => ({
            ingredientName: s.ingredientName,
            requiredQty: s.requiredQty,
            availableQty: s.availableQty,
            shortfallQty: s.shortfallQty,
            unit: s.unit,
          })),
      })),
      recentMovements: movements.slice(0, 20).map((m) => ({
        ingredientName: m.ingredientName,
        movementType: m.movementType,
        changeQty: m.changeQty,
        unit: m.unit,
        totalCostMyr: m.totalCost,
        createdAt: m.createdAt,
      })),
    });

    const dataSignature = ingredients
      .map((i) => `${i.id}:${i.stockQty}:${i.minStockQty}:${i.packPrice}:${i.costPerUnit}`)
      .join('|');

    res.json({ check, snapshot, dataSignature });
  } catch (err: any) {
    res.status(502).json({
      error:
        err?.message || 'Unable to run real-time AI stock check right now. Please try again later.',
    });
  }
});

// ---------------- RECIPES ----------------

app.get('/api/recipes', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ recipes: getRecipesByUser(req.userId!) });
});

app.post('/api/recipes', requireAuth, (req: AuthedRequest, res: Response) => {
  const { name, category, yieldUnit, overheadPerUnit, defaultSellingPrice, prepNotes, items } =
    req.body ?? {};
  const cleanName = String(name || '').trim();
  if (!cleanName || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Recipe name and at least one ingredient item are required.' });
    return;
  }

  const now = new Date().toISOString();
  const r = db
    .prepare(
      `INSERT INTO recipes (user_id, name, category, yield_unit, overhead_per_unit, default_selling_price, prep_notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.userId,
      cleanName,
      String(category || 'Food Item').trim(),
      String(yieldUnit || 'unit').trim(),
      Math.max(0, Number(overheadPerUnit) || 0),
      Math.max(0, Number(defaultSellingPrice) || 0),
      String(prepNotes || '').trim(),
      now
    );

  const recipeId = Number(r.lastInsertRowid);
  const itemInsert = db.prepare(
    `INSERT INTO recipe_items (recipe_id, ingredient_id, ingredient_name, qty_per_unit, unit) VALUES (?, ?, ?, ?, ?)`
  );
  for (const it of items as RecipeItem[]) {
    if (!it.ingredientName || !(Number(it.qtyPerUnit) > 0)) continue;
    itemInsert.run(
      recipeId,
      it.ingredientId ?? null,
      String(it.ingredientName).trim(),
      Number(it.qtyPerUnit),
      String(it.unit || 'g').trim()
    );
  }

  res.status(201).json({ recipes: getRecipesByUser(req.userId!) });
});

app.delete('/api/recipes/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const recipeId = Number(req.params.id);
  db.prepare('DELETE FROM recipes WHERE id = ? AND user_id = ?').run(recipeId, req.userId);
  res.json({ recipes: getRecipesByUser(req.userId!) });
});

app.post('/api/recipes/sync-kek-batik', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = syncKekBatikCatalogForUser(req.userId!);
  res.json({
    ...result,
    recipes: getRecipesByUser(req.userId!),
    ingredients: getIngredientsByUser(req.userId!),
  });
});

// ---------------- AI DEMAND FORECAST & PRODUCTION PLANS ----------------

app.post('/api/plans/forecast', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as any;
    const { foodName, targetQty, plannedDate } = req.body ?? {};
    if (!foodName || !(Number(targetQty) > 0)) {
      res.status(400).json({ error: 'Food name and target quantity are required.' });
      return;
    }

    const logs = getLogsByUser(req.userId!).filter(
      (l) => l.foodName.toLowerCase().includes(String(foodName).toLowerCase()) || true
    );

    const forecast = await forecastDemandWithAI({
      foodName: String(foodName).trim(),
      targetQty: Number(targetQty),
      plannedDate: String(plannedDate || new Date().toISOString().slice(0, 10)),
      businessName: userRow?.business_name || 'Food Business',
      businessType: userRow?.business_type || 'Bakery',
      historicalLogs: logs,
    });

    res.json({ forecast });
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'AI demand forecast is temporarily unavailable. Please try again later.',
    });
  }
});

app.get('/api/plans', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ plans: getPlansByUser(req.userId!) });
});

app.post('/api/plans', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
    const {
      recipeId,
      foodName,
      targetQty,
      plannedDate,
      budgetLimit,
      sellingPricePerUnit,
      overheadPerUnit,
      customItems,
      useAiForecast,
    } = req.body ?? {};

    const cleanQty = Math.max(1, Math.round(Number(targetQty) || 0));
    const cleanDate = String(plannedDate || new Date().toISOString().slice(0, 10));
    const recipes = getRecipesByUser(userId);
    const inventory = getIngredientsByUser(userId);

    const matchedRecipe =
      recipes.find((r) => r.id === Number(recipeId)) ||
      recipes.find((r) => r.name.toLowerCase() === String(foodName || '').trim().toLowerCase());

    const recipeItems: RecipeItem[] =
      Array.isArray(customItems) && customItems.length > 0
        ? customItems
        : matchedRecipe?.items || [];

    const finalFoodName = String(foodName || matchedRecipe?.name || '').trim();
    if (!finalFoodName) {
      res.status(400).json({ error: 'Food name is required.' });
      return;
    }

    const finalOverhead =
      overheadPerUnit !== undefined
        ? Number(overheadPerUnit)
        : matchedRecipe?.overheadPerUnit ?? 0.75;
    const finalSellingPrice =
      sellingPricePerUnit !== undefined
        ? Number(sellingPricePerUnit)
        : matchedRecipe?.defaultSellingPrice ?? 15;
    const finalBudget =
      budgetLimit !== undefined ? Number(budgetLimit) : userRow?.default_budget ?? 500;

    let predictedDemand = cleanQty;
    let recommendedQty = cleanQty;
    let aiRationale = 'Direct target batch plan calculated against live ingredient stock and budget rules.';

    if (useAiForecast) {
      const logs = getLogsByUser(userId);
      try {
        const forecast = await forecastDemandWithAI({
          foodName: finalFoodName,
          targetQty: cleanQty,
          plannedDate: cleanDate,
          businessName: userRow?.business_name || 'Food Business',
          businessType: userRow?.business_type || 'Bakery',
          historicalLogs: logs,
        });
        predictedDemand = forecast.predictedDemand;
        recommendedQty = forecast.recommendedQty;
        aiRationale = `${forecast.confidenceLabel}: ${forecast.rationale}`;
      } catch {
        // Never invent forecast values or block saving a plan when AI providers are unavailable.
        predictedDemand = cleanQty;
        recommendedQty = cleanQty;
        aiRationale =
          'AI demand forecasting was unavailable; backend calculations using your target batch quantity, live stock, and budget rules were applied.';
      }
    }

    const evaluated = evaluateProductionPlan({
      targetQty: cleanQty,
      overheadPerUnit: finalOverhead,
      sellingPricePerUnit: finalSellingPrice,
      budgetLimit: finalBudget,
      recipeItems,
      inventory,
    });

    const now = new Date().toISOString();
    const insertRes = db
      .prepare(
        `INSERT INTO production_plans (
          user_id, recipe_id, food_name, target_qty, recommended_qty, planned_date,
          budget_limit, selling_price_per_unit, estimated_ingredient_cost, estimated_overhead_cost,
          estimated_total_cost, cost_per_unit, predicted_demand, ai_rationale,
          feasibility_status, feasibility_reasons_json, ingredients_snapshot_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?)`
      )
      .run(
        userId,
        matchedRecipe?.id ?? null,
        finalFoodName,
        cleanQty,
        recommendedQty,
        cleanDate,
        finalBudget,
        finalSellingPrice,
        evaluated.estimatedIngredientCost,
        evaluated.estimatedOverheadCost,
        evaluated.estimatedTotalCost,
        evaluated.costPerUnit,
        predictedDemand,
        aiRationale,
        evaluated.feasibilityStatus,
        JSON.stringify(evaluated.feasibilityReasons),
        JSON.stringify(evaluated.ingredientsSnapshot),
        now
      );

    const newPlanRow = db
      .prepare('SELECT * FROM production_plans WHERE id = ?')
      .get(Number(insertRes.lastInsertRowid));

    res.status(201).json({
      plan: mapPlanRow(newPlanRow),
      plans: getPlansByUser(userId),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create production plan.' });
  }
});

app.post('/api/plans/:id/regenerate', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const planId = Number(req.params.id);
  const planRow = db
    .prepare('SELECT * FROM production_plans WHERE id = ? AND user_id = ?')
    .get(planId, userId) as any;

  if (!planRow) {
    res.status(404).json({ error: 'Production plan not found.' });
    return;
  }

  const plan = mapPlanRow(planRow);
  const recipes = getRecipesByUser(userId);
  const inventory = getIngredientsByUser(userId);
  const matchedRecipe = recipes.find((r) => r.id === plan.recipeId);
  const recipeItems: RecipeItem[] =
    matchedRecipe?.items ||
    plan.ingredientsSnapshot.map((s) => ({
      ingredientId: s.ingredientId,
      ingredientName: s.ingredientName,
      qtyPerUnit: s.qtyPerUnit,
      unit: s.unit,
    }));

  const overheadPerUnit =
    plan.targetQty > 0 ? round2(plan.estimatedOverheadCost / plan.targetQty) : 0.75;
  const reason = String(req.body?.reason || 'auto');

  const alternatives = generateAlternativePlans({
    targetQty: plan.targetQty,
    overheadPerUnit,
    sellingPricePerUnit: plan.sellingPricePerUnit,
    budgetLimit: Number(req.body?.budgetLimit ?? plan.budgetLimit) || plan.budgetLimit,
    recipeItems,
    inventory,
    reason,
  });

  res.json({ alternatives });
});

app.put('/api/plans/:id/apply-alternative', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const planId = Number(req.params.id);
  const planRow = db
    .prepare('SELECT * FROM production_plans WHERE id = ? AND user_id = ?')
    .get(planId, userId) as any;

  if (!planRow) {
    res.status(404).json({ error: 'Production plan not found.' });
    return;
  }

  const plan = mapPlanRow(planRow);
  const newTargetQty = Math.max(1, Math.round(Number(req.body?.targetQty) || plan.targetQty));
  const newBudget =
    req.body?.budgetLimit !== undefined ? Number(req.body.budgetLimit) : plan.budgetLimit;
  const recipes = getRecipesByUser(userId);
  const inventory = getIngredientsByUser(userId);
  const matchedRecipe = recipes.find((r) => r.id === plan.recipeId);

  const recipeItems: RecipeItem[] =
    matchedRecipe?.items ||
    plan.ingredientsSnapshot.map((s) => ({
      ingredientId: s.ingredientId,
      ingredientName: s.ingredientName,
      qtyPerUnit: s.qtyPerUnit,
      unit: s.unit,
    }));

  const overheadPerUnit =
    plan.targetQty > 0 ? round2(plan.estimatedOverheadCost / plan.targetQty) : 0.75;

  const evaluated = evaluateProductionPlan({
    targetQty: newTargetQty,
    overheadPerUnit,
    sellingPricePerUnit: plan.sellingPricePerUnit,
    budgetLimit: newBudget,
    recipeItems,
    inventory,
  });

  db.prepare(
    `UPDATE production_plans
     SET target_qty = ?, budget_limit = ?, estimated_ingredient_cost = ?, estimated_overhead_cost = ?,
         estimated_total_cost = ?, cost_per_unit = ?, feasibility_status = ?, feasibility_reasons_json = ?,
         ingredients_snapshot_json = ?, ai_rationale = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    newTargetQty,
    newBudget,
    evaluated.estimatedIngredientCost,
    evaluated.estimatedOverheadCost,
    evaluated.estimatedTotalCost,
    evaluated.costPerUnit,
    evaluated.feasibilityStatus,
    JSON.stringify(evaluated.feasibilityReasons),
    JSON.stringify(evaluated.ingredientsSnapshot),
    `Regenerated plan applied (${String(req.body?.label || 'Alternative batch')}).`,
    planId,
    userId
  );

  res.json({ plans: getPlansByUser(userId) });
});

app.delete('/api/plans/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const planId = Number(req.params.id);
  db.prepare('DELETE FROM production_plans WHERE id = ? AND user_id = ?').run(planId, req.userId);
  res.json({ plans: getPlansByUser(req.userId!) });
});

// ---------------- CALCULATOR ----------------

app.post('/api/calculator/evaluate', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const { recipeId, targetQty, overheadPerUnit, sellingPricePerUnit, budgetLimit, customItems } =
    req.body ?? {};
  const recipes = getRecipesByUser(userId);
  const inventory = getIngredientsByUser(userId);

  const matchedRecipe = recipes.find((r) => r.id === Number(recipeId));
  const items: RecipeItem[] =
    Array.isArray(customItems) && customItems.length > 0
      ? customItems
      : matchedRecipe?.items || [];

  const result = evaluateProductionPlan({
    targetQty: Math.max(1, Number(targetQty) || 1),
    overheadPerUnit: Number(overheadPerUnit ?? matchedRecipe?.overheadPerUnit ?? 0),
    sellingPricePerUnit: Number(sellingPricePerUnit ?? matchedRecipe?.defaultSellingPrice ?? 0),
    budgetLimit: Number(budgetLimit || 0),
    recipeItems: items,
    inventory,
  });

  res.json({ evaluation: result });
});

// ---------------- PRODUCTION TRACKING & LOGS ----------------

app.get('/api/logs', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ logs: getLogsByUser(req.userId!) });
});

app.post('/api/logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const { planId, foodName, plannedQty, actualQty, wastageQty, actualCost, actualRevenue, notes, loggedDate, deductStock } =
    req.body ?? {};

  const cleanFood = String(foodName || '').trim();
  const actQty = Math.max(0, Math.round(Number(actualQty) || 0));
  if (!cleanFood || actQty <= 0) {
    res.status(400).json({ error: 'Food name and positive actual produced quantity are required.' });
    return;
  }

  const now = new Date().toISOString();
  const cleanDate = String(loggedDate || now.slice(0, 10));
  const planQty = Math.max(0, Math.round(Number(plannedQty) || actQty));
  const waste = Math.max(0, Math.round(Number(wastageQty) || 0));

  let computedActualCost = Number(actualCost) || 0;
  let computedRevenue = Number(actualRevenue) || 0;

  // Deduct actual ingredient consumption from stock if requested & plan/recipe is linked
  if (deductStock !== false) {
    const planRow = planId
      ? (db
          .prepare('SELECT * FROM production_plans WHERE id = ? AND user_id = ?')
          .get(Number(planId), userId) as any)
      : null;
    const plan = planRow ? mapPlanRow(planRow) : null;
    const recipes = getRecipesByUser(userId);
    const matchedRecipe =
      (plan?.recipeId ? recipes.find((r) => r.id === plan.recipeId) : undefined) ||
      recipes.find((r) => r.name.toLowerCase() === cleanFood.toLowerCase());

    const recipeItems =
      matchedRecipe?.items ||
      plan?.ingredientsSnapshot.map((s) => ({
        ingredientId: s.ingredientId,
        ingredientName: s.ingredientName,
        qtyPerUnit: s.qtyPerUnit,
        unit: s.unit,
      })) ||
      [];

    if (recipeItems.length > 0) {
      let ingCostSum = 0;
      const inventory = getIngredientsByUser(userId);
      for (const item of recipeItems) {
        const ing =
          inventory.find((i) => i.id === item.ingredientId) ||
          inventory.find((i) => i.name.toLowerCase() === item.ingredientName.toLowerCase());
        if (ing) {
          const usedQty = round2(item.qtyPerUnit * actQty);
          const nextStock = Math.max(0, round2(ing.stockQty - usedQty));
          const moveCost = round2(usedQty * ing.costPerUnit);
          ingCostSum += moveCost;

          db.prepare('UPDATE ingredients SET stock_qty = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
            nextStock,
            now,
            ing.id,
            userId
          );
          db.prepare(
            `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
             VALUES (?, ?, ?, ?, ?, 'production', ?, ?, ?, ?, ?)`
          ).run(
            userId,
            ing.id,
            ing.name,
            -usedQty,
            ing.unit,
            ing.costPerUnit,
            moveCost,
            planId ? `PLAN-${planId}` : 'ACTUAL-LOG',
            `Actual production of ${actQty} ${cleanFood}`,
            now
          );
        }
      }
      if (computedActualCost <= 0) {
        const oh = matchedRecipe?.overheadPerUnit ?? 0.75;
        computedActualCost = round2(ingCostSum + oh * actQty);
      }
      if (computedRevenue <= 0 && matchedRecipe) {
        computedRevenue = round2(Math.max(0, actQty - waste) * matchedRecipe.defaultSellingPrice);
      }
    }
  }

  db.prepare(
    `INSERT INTO production_logs (user_id, plan_id, food_name, planned_qty, actual_qty, wastage_qty, actual_cost, actual_revenue, notes, logged_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    planId ? Number(planId) : null,
    cleanFood,
    planQty,
    actQty,
    waste,
    round2(computedActualCost),
    round2(computedRevenue),
    String(notes || '').trim(),
    cleanDate,
    now
  );

  if (planId) {
    db.prepare(
      `UPDATE production_plans SET status = 'completed' WHERE id = ? AND user_id = ?`
    ).run(Number(planId), userId);
  }

  res.status(201).json({
    logs: getLogsByUser(userId),
    plans: getPlansByUser(userId),
    ingredients: getIngredientsByUser(userId),
  });
});

// ---------------- RECEIPT OCR SCANNER ----------------

app.get('/api/receipts', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ receipts: getReceiptsByUser(req.userId!) });
});

app.post('/api/receipts/scan', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { imageBase64, mimeType, useSampleReceipt } = req.body ?? {};
    let cleanBase64 = '';
    let finalMime = String(mimeType || 'image/jpeg');

    if (useSampleReceipt) {
      const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
      const files = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
      const sampleFile = files.find((f) => f.startsWith('sample_grocery_receipt'));
      if (!sampleFile) {
        res.status(404).json({ error: 'Sample receipt asset not found.' });
        return;
      }
      const resolvedPath = path.resolve(assetsDir, sampleFile);
      if (!resolvedPath.startsWith(assetsDir + path.sep)) {
        res.status(403).json({ error: 'Invalid asset path.' });
        return;
      }
      const buf = fs.readFileSync(resolvedPath);
      cleanBase64 = buf.toString('base64');
      finalMime = 'image/jpeg';
    } else {
      const raw = String(imageBase64 || '');
      if (!raw) {
        res.status(400).json({ error: 'Receipt image data is required.' });
        return;
      }
      const commaIdx = raw.indexOf(',');
      cleanBase64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
    }

    const inventory = getIngredientsByUser(userId);
    const knownNames = inventory.map((i) => i.name);

    const ocr = await scanReceiptWithAI(cleanBase64, finalMime, knownNames);

    // Match extracted items against user's existing ingredients
    const matchedItems: ScannedReceiptItem[] = ocr.items.map((item) => {
      const targetLower = item.normalizedIngredientName.trim().toLowerCase();
      const rawLower = item.rawName.trim().toLowerCase();
      const match =
        inventory.find((i) => i.name.toLowerCase() === targetLower) ||
        inventory.find(
          (i) =>
            targetLower.includes(i.name.toLowerCase()) ||
            i.name.toLowerCase().includes(targetLower) ||
            rawLower.includes(i.name.toLowerCase().split(' ')[0])
        );

      return {
        rawName: item.rawName,
        matchedIngredientId: match ? match.id : null,
        ingredientName: match ? match.name : item.normalizedIngredientName,
        quantity: Number(item.quantity) || 1,
        unit: match ? match.unit : item.unit || 'g',
        unitPrice: round2(Number(item.unitPrice) || 0),
        lineTotal: round2(Number(item.lineTotal) || 0),
        addToInventory: true,
      };
    });

    res.json({
      ocr: {
        vendorName: ocr.vendorName,
        receiptDate: ocr.receiptDate,
        totalAmount: round2(ocr.totalAmount),
        items: matchedItems,
      },
    });
  } catch {
    res.status(502).json({
      error: 'Receipt scanning is temporarily unavailable. Please enter receipt details manually.',
    });
  }
});

app.post('/api/receipts/confirm', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const { vendorName, receiptDate, totalAmount, items } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'At least one receipt line item is required.' });
    return;
  }

  const now = new Date().toISOString();
  const cleanVendor = String(vendorName || 'Grocery Store').trim();
  const cleanDate = String(receiptDate || now.slice(0, 10));

  for (const item of items as ScannedReceiptItem[]) {
    if (!item.addToInventory || !(Number(item.quantity) > 0)) continue;
    const qty = Number(item.quantity);
    const lineTotal = Math.max(0, Number(item.lineTotal) || 0);
    const unitCost = qty > 0 ? Number((lineTotal / qty).toFixed(6)) : 0;

    if (item.matchedIngredientId) {
      const existing = db
        .prepare('SELECT * FROM ingredients WHERE id = ? AND user_id = ?')
        .get(item.matchedIngredientId, userId) as any;
      if (existing) {
        const nextStock = round2(existing.stock_qty + qty);
        db.prepare(
          `UPDATE ingredients
           SET stock_qty = ?, cost_per_unit = ?, pack_size = ?, pack_price = ?, supplier = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        ).run(
          nextStock,
          unitCost > 0 ? unitCost : existing.cost_per_unit,
          qty,
          lineTotal > 0 ? lineTotal : existing.pack_price,
          cleanVendor,
          now,
          existing.id,
          userId
        );

        db.prepare(
          `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
           VALUES (?, ?, ?, ?, ?, 'receipt_scan', ?, ?, ?, ?, ?)`
        ).run(
          userId,
          existing.id,
          existing.name,
          qty,
          existing.unit,
          unitCost,
          lineTotal,
          cleanVendor,
          `OCR Receipt: ${item.rawName}`,
          now
        );
        continue;
      }
    }

    // Create new ingredient if unmatched
    const ins = db
      .prepare(
        `INSERT INTO ingredients (user_id, name, category, unit, stock_qty, min_stock_qty, cost_per_unit, pack_size, pack_price, supplier, updated_at)
         VALUES (?, ?, 'Dry Goods', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        String(item.ingredientName || item.rawName).trim(),
        String(item.unit || 'g').trim(),
        qty,
        round2(qty * 0.25),
        unitCost,
        qty,
        lineTotal,
        cleanVendor,
        now
      );

    db.prepare(
      `INSERT INTO stock_movements (user_id, ingredient_id, ingredient_name, change_qty, unit, movement_type, unit_cost, total_cost, reference, notes, created_at)
       VALUES (?, ?, ?, ?, ?, 'receipt_scan', ?, ?, ?, ?, ?)`
    ).run(
      userId,
      Number(ins.lastInsertRowid),
      String(item.ingredientName || item.rawName).trim(),
      qty,
      String(item.unit || 'g').trim(),
      unitCost,
      lineTotal,
      cleanVendor,
      `New item from OCR Receipt: ${item.rawName}`,
      now
    );
  }

  db.prepare(
    `INSERT INTO receipts (user_id, vendor_name, receipt_date, total_amount, items_json, applied_to_stock, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`
  ).run(userId, cleanVendor, cleanDate, round2(Number(totalAmount) || 0), JSON.stringify(items), now);

  res.status(201).json({
    receipts: getReceiptsByUser(userId),
    ingredients: getIngredientsByUser(userId),
    movements: getStockMovementsByUser(userId),
  });
});

// ---------------- BUDGETS & COST ANALYTICS ----------------

app.get('/api/budgets', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ budgets: getBudgetsByUser(req.userId!) });
});

app.post('/api/budgets', requireAuth, (req: AuthedRequest, res: Response) => {
  const { name, period, amountLimit } = req.body ?? {};
  const cleanName = String(name || 'Production Budget').trim();
  const limit = Math.max(1, Number(amountLimit) || 0);
  const cleanPeriod = ['daily', 'weekly', 'monthly'].includes(period) ? period : 'weekly';
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO budgets (user_id, name, period, amount_limit, active, created_at) VALUES (?, ?, ?, ?, 1, ?)`
  ).run(req.userId, cleanName, cleanPeriod, limit, now);

  res.status(201).json({ budgets: getBudgetsByUser(req.userId!) });
});

app.delete('/api/budgets/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(
    Number(req.params.id),
    req.userId
  );
  res.json({ budgets: getBudgetsByUser(req.userId!) });
});

app.post('/api/analytics/cost-insights', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
    const plans = getPlansByUser(userId);

    const ingTotals = new Map<string, number>();
    let grandTotal = 0;
    for (const p of plans) {
      for (const s of p.ingredientsSnapshot) {
        ingTotals.set(s.ingredientName, (ingTotals.get(s.ingredientName) || 0) + s.totalCost);
        grandTotal += s.totalCost;
      }
    }

    const topIngredients = Array.from(ingTotals.entries())
      .map(([name, totalSpend]) => ({
        name,
        totalSpend: round2(totalSpend),
        sharePct: grandTotal > 0 ? round2((totalSpend / grandTotal) * 100) : 0,
      }))
      .sort((a, b) => b.totalSpend - a.totalSpend)
      .slice(0, 6);

    const plansSummary = plans.slice(0, 8).map((p) => {
      const marginPct =
        p.sellingPricePerUnit > 0
          ? round2(((p.sellingPricePerUnit - p.costPerUnit) / p.sellingPricePerUnit) * 100)
          : 0;
      return {
        foodName: p.foodName,
        costPerUnit: p.costPerUnit,
        sellingPrice: p.sellingPricePerUnit,
        marginPct,
        feasibilityStatus: p.feasibilityStatus,
      };
    });

    const aiAnalysis = await analyzeCostOpportunitiesWithAI({
      businessName: userRow?.business_name || 'Food Business',
      currency: userRow?.currency || 'RM',
      topIngredients,
      plansSummary,
    });

    res.json({ analysis: aiAnalysis });
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'Unable to generate AI cost insights right now. Please try again later.',
    });
  }
});

// ---------------- SVM COST PREDICTION & EFFICIENCY ----------------

app.get('/api/svm/overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  const overview = buildSvmResearchOverview({
    recipes: getRecipesByUser(userId),
    ingredients: getIngredientsByUser(userId),
    plans: getPlansByUser(userId),
    logs: getLogsByUser(userId),
    budgets: getBudgetsByUser(userId),
    defaultBudget: Number(userRow?.default_budget) || 550,
  });
  res.json(overview);
});

app.post('/api/svm/predict', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  const {
    recipeId,
    foodName,
    targetQty,
    overheadPerUnit,
    sellingPricePerUnit,
    budgetLimit,
    plannedDate,
    expectedWastagePct,
  } = req.body ?? {};

  const recipes = getRecipesByUser(userId);
  const ingredients = getIngredientsByUser(userId);
  const plans = getPlansByUser(userId);
  const logs = getLogsByUser(userId);

  const matchedRecipe =
    recipes.find((r) => r.id === Number(recipeId)) ||
    recipes.find((r) => r.name.toLowerCase() === String(foodName || '').trim().toLowerCase()) ||
    null;

  const finalFoodName = String(foodName || matchedRecipe?.name || 'Custom Batch').trim();
  const defaultBudget = Number(userRow?.default_budget) || 550;

  const result = predictWithSvm({
    recipe: matchedRecipe,
    foodName: finalFoodName,
    targetQty: Math.max(1, Number(targetQty) || 30),
    overheadPerUnit:
      overheadPerUnit !== undefined
        ? Math.max(0, Number(overheadPerUnit) || 0)
        : matchedRecipe?.overheadPerUnit ?? 0.75,
    sellingPricePerUnit:
      sellingPricePerUnit !== undefined
        ? Math.max(0, Number(sellingPricePerUnit) || 0)
        : matchedRecipe?.defaultSellingPrice ?? 15,
    budgetLimit: budgetLimit !== undefined ? Math.max(0, Number(budgetLimit) || 0) : defaultBudget,
    plannedDate: String(plannedDate || new Date().toISOString().slice(0, 10)),
    expectedWastagePct:
      expectedWastagePct !== undefined ? Number(expectedWastagePct) : undefined,
    ingredients,
    recipes,
    plans,
    logs,
    defaultBudget,
  });

  res.json(result);
});

// ---------------- SERVER STARTUP ----------------

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const isRemoteHosted =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.APP_URL && !process.env.APP_URL.includes('localhost'));
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: isRemoteHosted ? false : true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart FoodPlan server listening on http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const ifaceList of Object.values(nets)) {
      for (const net of ifaceList || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  Network / Mobile URL: http://${net.address}:${PORT}`);
        }
      }
    }
  });
}

startServer();
