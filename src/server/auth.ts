import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DB } from './db.ts';

export interface Coach { id: number; name: string; is_admin: number }

const SESSION_DAYS = 60;
export const COOKIE = 'bb7_session';

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pin, salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

export function validPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

export function createSession(db: DB, coachId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token, coach_id, expires_at) VALUES (?, ?, ?)').run(token, coachId, expires);
  return token;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== '1',
    maxAge: SESSION_DAYS * 864e5,
  });
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { coach?: Coach; sessionToken?: string }
  }
}

export function sessionMiddleware(db: DB) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) {
      const row = db
        .prepare(
          `SELECT c.id, c.name, c.is_admin FROM sessions s JOIN coaches c ON c.id = s.coach_id
           WHERE s.token = ? AND s.expires_at > ?`,
        )
        .get(token, new Date().toISOString()) as Coach | undefined;
      if (row) {
        req.coach = { id: row.id, name: row.name, is_admin: row.is_admin };
        req.sessionToken = token;
      }
    }
    next();
  };
}

export function requireCoach(req: Request, res: Response, next: NextFunction) {
  if (!req.coach) return res.status(401).json({ error: 'Please log in.' });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.coach) return res.status(401).json({ error: 'Please log in.' });
  if (!req.coach.is_admin) return res.status(403).json({ error: 'Commissioner only.' });
  next();
}

/** Simple brute-force protection for 4-digit PINs: lock a name after repeated failures. */
const failures = new Map<string, { count: number; until: number }>();
export function loginLocked(name: string): number {
  const f = failures.get(name.toLowerCase());
  if (f && f.until > Date.now()) return Math.ceil((f.until - Date.now()) / 1000);
  return 0;
}
export function recordFailure(name: string) {
  const key = name.toLowerCase();
  const f = failures.get(key) ?? { count: 0, until: 0 };
  f.count++;
  if (f.count >= 5) {
    f.until = Date.now() + 5 * 60_000 * Math.min(6, f.count - 4);
  }
  failures.set(key, f);
}
export function clearFailures(name: string) {
  failures.delete(name.toLowerCase());
}
