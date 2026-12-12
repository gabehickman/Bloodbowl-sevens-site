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
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    // a malformed cookie from some other site on the same host must not break every request
    try { out[part.slice(0, i).trim()] = decodeURIComponent(raw); } catch { out[part.slice(0, i).trim()] = raw; }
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

/**
 * Brute-force protection for short PINs. Wrong PINs are counted per name *and* address, so a
 * stranger cannot lock a coach out from elsewhere, and per address across all names, so one
 * address cannot work through every coach. Counters expire, and only names of real coaches are
 * counted, so the maps stay small.
 */
const failures = new Map<string, { count: number; until: number; last: number }>();
const byAddress = new Map<string, { count: number; since: number }>();
const ADDRESS_WINDOW = 15 * 60_000;
const ADDRESS_LIMIT = 20;
const FORGET_AFTER = 24 * 3600_000;
const keyOf = (name: string, ip: string) => `${name.toLowerCase()}\n${ip}`;
function sweep(now: number) {
  if (failures.size + byAddress.size < 1000) return;
  for (const [k, f] of failures) if (now - f.last > FORGET_AFTER) failures.delete(k);
  for (const [k, a] of byAddress) if (now - a.since > ADDRESS_WINDOW) byAddress.delete(k);
}
/** Seconds until this name may try again from this address (0 = now). */
export function loginLocked(name: string, ip = ''): number {
  const now = Date.now();
  const a = byAddress.get(ip);
  if (a && now - a.since < ADDRESS_WINDOW && a.count >= ADDRESS_LIMIT) return Math.ceil((a.since + ADDRESS_WINDOW - now) / 1000);
  const f = failures.get(keyOf(name, ip));
  if (f && f.until > now) return Math.ceil((f.until - now) / 1000);
  return 0;
}
/** Counts a wrong PIN. `known` is false for a name no coach has: it counts against the address only. */
export function recordFailure(name: string, ip = '', known = true) {
  const now = Date.now();
  sweep(now);
  const a = byAddress.get(ip);
  if (!a || now - a.since >= ADDRESS_WINDOW) byAddress.set(ip, { count: 1, since: now });
  else a.count++;
  if (!known) return;
  const key = keyOf(name, ip);
  const f = failures.get(key) ?? { count: 0, until: 0, last: now };
  if (now - f.last > FORGET_AFTER) { f.count = 0; f.until = 0; }
  f.count++;
  f.last = now;
  if (f.count >= 5) f.until = now + 5 * 60_000 * Math.min(6, f.count - 4);
  failures.set(key, f);
}
/** Clears a name's lock everywhere (a successful log-in, or the commissioner resetting the PIN). */
export function clearFailures(name: string, ip?: string) {
  if (ip != null) { failures.delete(keyOf(name, ip)); return; }
  const prefix = `${name.toLowerCase()}\n`;
  for (const k of failures.keys()) if (k.startsWith(prefix)) failures.delete(k);
}
