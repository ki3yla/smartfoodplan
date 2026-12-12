import crypto from 'crypto';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const RESET_CODE_TTL_MS = 1000 * 60 * 15; // 15 minutes

// Read signing secret from environment with ephemeral runtime fallback
const TOKEN_PEPPER = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateSessionToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  return { rawToken, tokenHash, expiresAt };
}

export function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', TOKEN_PEPPER).update(rawToken).digest('hex');
}

export function generateResetCode(): { code: string; codeHash: string; expiresAt: string } {
  const numeric = crypto.randomInt(100000, 999999).toString();
  const codeHash = hashToken(numeric);
  const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS).toISOString();
  return { code: numeric, codeHash, expiresAt };
}
