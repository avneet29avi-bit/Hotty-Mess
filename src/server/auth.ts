import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { DbManager, isProduction } from './db';
import { OperatorUserDTO } from '../types';

export const OPERATOR_COOKIE_NAME = 'hm_op_session';
export const GUEST_COOKIE_NAME = 'hm_guest_session';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const OPERATOR_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function shouldUseSecureCookie(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return isProduction();
}

export function setAuthCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number
): void {
  const secure = shouldUseSecureCookie(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAuthCookie(req: Request, res: Response, name: string): void {
  const secure = shouldUseSecureCookie(req);
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function verifyCsrfForMutation(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  // Webhook endpoint verifies Razorpay HMAC signature instead of browser CSRF
  if (req.path === '/api/webhooks/razorpay') {
    next();
    return;
  }
  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith === 'XMLHttpRequest') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
  }
  res.status(403).json({ error: 'Invalid request origin or missing security header.' });
}

export async function getOrCreateGuestSessionId(
  db: DbManager,
  req: Request,
  res: Response,
  createIfMissing = true
): Promise<string | null> {
  const headerToken = req.headers['x-guest-session'];
  const rawTokenInput =
    typeof req.cookies?.[GUEST_COOKIE_NAME] === 'string' &&
    req.cookies[GUEST_COOKIE_NAME].length >= 32
      ? req.cookies[GUEST_COOKIE_NAME]
      : typeof headerToken === 'string' && headerToken.length >= 32
        ? headerToken
        : null;

  if (rawTokenInput) {
    const tokenHash = hashToken(rawTokenInput);
    const existing = await db.queryOne<{ id: string; expires_at: string | Date }>(
      `SELECT id, expires_at FROM sessions WHERE token_hash = $1 AND role = 'guest'`,
      [tokenHash]
    );
    if (existing) {
      const expiresAt = new Date(existing.expires_at).getTime();
      if (expiresAt > Date.now()) {
        res.setHeader('X-Guest-Session', rawTokenInput);
        return existing.id;
      }
    }
  }

  if (!createIfMissing) return null;

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await db.execute(
    `INSERT INTO sessions (id, user_id, role, token_hash, expires_at) VALUES ($1, NULL, 'guest', $2, $3)`,
    [sessionId, tokenHash, expiresAt]
  );

  setAuthCookie(req, res, GUEST_COOKIE_NAME, rawToken, SESSION_TTL_MS);
  res.setHeader('X-Guest-Session', rawToken);
  return sessionId;
}

function extractOperatorToken(req: Request): string | null {
  const rawCookie = req.cookies?.[OPERATOR_COOKIE_NAME];
  if (typeof rawCookie === 'string' && rawCookie.length >= 32) {
    return rawCookie;
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 32) return token;
  }
  return null;
}

export async function getOperatorFromRequest(
  db: DbManager,
  req: Request
): Promise<OperatorUserDTO | null> {
  const rawToken = extractOperatorToken(req);
  if (!rawToken) {
    return null;
  }
  const tokenHash = hashToken(rawToken);
  const row = await db.queryOne<{
    id: number;
    email: string;
    name: string;
    role: string;
    expires_at: string | Date;
  }>(
    `SELECT u.id, u.email, u.name, u.role, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.role = 'operator'`,
    [tokenHash]
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return null;
  }
  return {
    id: Number(row.id),
    email: row.email,
    name: row.name,
    role: 'operator',
  };
}

export async function createOperatorSession(
  db: DbManager,
  req: Request,
  res: Response,
  userId: number
): Promise<string> {
  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + OPERATOR_TTL_MS).toISOString();

  await db.execute(
    `INSERT INTO sessions (id, user_id, role, token_hash, expires_at) VALUES ($1, $2, 'operator', $3, $4)`,
    [sessionId, userId, tokenHash, expiresAt]
  );
  setAuthCookie(req, res, OPERATOR_COOKIE_NAME, rawToken, OPERATOR_TTL_MS);
  return rawToken;
}

export async function revokeOperatorSession(
  db: DbManager,
  req: Request,
  res: Response
): Promise<void> {
  const rawToken = extractOperatorToken(req);
  if (rawToken) {
    await db.execute(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(rawToken)]);
  }
  clearAuthCookie(req, res, OPERATOR_COOKIE_NAME);
}

export function hasEnvOperatorConfig(): boolean {
  const email = process.env.OPERATOR_EMAIL?.trim();
  const password = process.env.OPERATOR_PASSWORD;
  return Boolean(email && password && password.length > 0);
}
