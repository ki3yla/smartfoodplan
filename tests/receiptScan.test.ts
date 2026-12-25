import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DB_PATH = path.join(os.tmpdir(), `sf_receipt_scan_test_${Date.now()}.db`);
const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const EXPECTED_ERROR =
  'Receipt scanning is temporarily unavailable. Please enter receipt details manually.';

function cleanupDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const filePath = `${DB_PATH}${suffix}`;
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
}

async function waitForServer(timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE_URL}/api/auth/me`);
      if (response.status === 401 || response.status === 200) return;
    } catch {
      // Server still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Test server failed to start within timeout.');
}

async function run(): Promise<void> {
  cleanupDb();

  const proc = spawn('./node_modules/.bin/tsx', ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      DB_PATH,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      CLOUDFLARE_ACCOUNT_ID: '',
      CLOUDFLARE_API_TOKEN: '',
      SESSION_SECRET: 'synthetic-test-session-secret-receipt-scan',
    },
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  proc.stdout?.on('data', (chunk) => {
    stdoutBuf += chunk.toString();
  });
  proc.stderr?.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  let failed = false;
  try {
    await waitForServer();

    const registerRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Synthetic Receipt Tester',
        email: 'synthetic_receipt_scan@example.test',
        password: 'TestPassword!2026',
        businessName: 'Dapur Ujian Resit',
        businessType: 'Home Bakery',
        includeSampleData: false,
      }),
    });
    assert.ok(
      registerRes.status === 200 || registerRes.status === 201,
      `Expected register 200/201, got ${registerRes.status}`
    );
    const regData = (await registerRes.json()) as { token?: string };
    const cookieHeader = registerRes.headers.get('set-cookie')?.split(';')[0] || '';
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(regData.token ? { Authorization: `Bearer ${regData.token}` } : {}),
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    };

    // 1. Missing GEMINI_API_KEY returns the exact neutral HTTP 502 response
    const scanRes = await fetch(`${BASE_URL}/api/receipts/scan`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ imageBase64: 'ZmFrZQ==', mimeType: 'image/png' }),
    });
    assert.equal(scanRes.status, 502, `Expected 502, got ${scanRes.status}`);
    const scanBody = (await scanRes.json()) as Record<string, unknown>;
    assert.deepEqual(scanBody, { error: EXPECTED_ERROR });
    assert.equal(JSON.stringify(scanBody).includes('GEMINI_API_KEY'), false);
    assert.equal(JSON.stringify(scanBody).toLowerCase().includes('gemini'), false);
    console.log('PASS [1]: Missing GEMINI_API_KEY returns exact neutral HTTP 502 response');

    // 2. Manual receipt confirmation still works when Gemini is unavailable
    const confirmRes = await fetch(`${BASE_URL}/api/receipts/confirm`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        vendorName: 'Kedai Manual Sintetik',
        receiptDate: '2026-12-23',
        totalAmount: 15.0,
        items: [
          {
            rawName: 'BUTTER 250G',
            matchedIngredientId: null,
            ingredientName: 'Butter Synthetic',
            quantity: 250,
            unit: 'g',
            unitPrice: 0.06,
            lineTotal: 15.0,
            addToInventory: true,
          },
        ],
      }),
    });
    assert.ok(
      confirmRes.status === 200 || confirmRes.status === 201,
      `Expected confirm 200/201, got ${confirmRes.status}`
    );
    console.log('PASS [2]: POST /api/receipts/confirm succeeds without Gemini');

    // 3. No sensitive env variable names or secrets in server logs
    const combinedLogs = stdoutBuf + stderrBuf;
    assert.equal(combinedLogs.includes('GEMINI_API_KEY'), false);
    console.log('PASS [3]: Server logs do not expose GEMINI_API_KEY');

    console.log('ALL_RECEIPT_SCAN_TESTS_PASSED');
  } catch (err) {
    failed = true;
    console.error('TEST_FAILED:', err);
    if (stderrBuf) console.error('SERVER_STDERR:', stderrBuf.slice(0, 1000));
  } finally {
    try {
      if (proc.pid) process.kill(-proc.pid, 'SIGKILL');
    } catch {
      // Already stopped
    }
    cleanupDb();
  }

  process.exit(failed ? 1 : 0);
}

run();
