/** Shared helpers for the API tests: a real server on a SQLite file, and coaches that talk to it over HTTP. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { expect } from 'vitest';
import { openDb, type DB } from '../src/server/db.ts';
import { createApp, type Jobs } from '../src/server/app.ts';
import type { Mail, Mailer } from '../src/server/mail.ts';
import { getRoster } from '../src/shared/rules.ts';
import type { Team } from '../src/shared/types.ts';
import type { Ruleset } from '../src/shared/ruleset.ts';

/** The server on a database file in a temporary folder, so it can be restarted on the same data. */
export class TestServer {
  base = '';
  db!: DB;
  private server!: Server;
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb7-test-'));
  readonly file = path.join(this.dir, 'league.db');
  readonly backupDir = path.join(this.dir, 'backups');
  /** Emails the site "sent" (only with { mail: true }). */
  readonly sent: Mail[] = [];
  /** Make the next sends fail, as if the mail server were down. */
  failMail = false;
  /** Discord posts the site "made" (only with { discord: true }). */
  readonly posts: { url: string; body: any }[] = [];
  /** Make the next posts fail, as if Discord were down. */
  failDiscord = false;
  jobs!: Jobs;
  constructor(private opts: { mail?: boolean; siteUrl?: string; discord?: boolean; discordWebhook?: string } = {}) {}
  async start() {
    this.db = openDb(this.file);
    const mailer: Mailer | null = this.opts.mail ? {
      describe: 'test mailbox',
      send: async (m) => { if (this.failMail) throw new Error('Mail server unavailable'); this.sent.push(m); },
    } : null;
    const discordTransport = this.opts.discord ? async (url: string, body: unknown) => {
      if (this.failDiscord) throw new Error('Discord answered 404: Unknown Webhook');
      this.posts.push({ url, body });
    } : null;
    const app = createApp(this.db, { backupDir: this.backupDir, mailer, siteUrl: this.opts.siteUrl, discordTransport, discordWebhook: this.opts.discordWebhook });
    this.jobs = app.locals.jobs as Jobs;
    this.server = app.listen(0);
    await new Promise((r) => this.server.once('listening', r));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop() {
    this.server.closeAllConnections();
    await new Promise((r) => this.server.close(r));
    this.db.close();
  }
  /** Discord posts so far, after letting pending sends finish. */
  async discordPosts() { await new Promise((r) => setTimeout(r, 5)); return this.posts.map((p) => p.body); }
  /** Emails to one address, after letting pending sends finish. */
  async mailTo(to: string) { await new Promise((r) => setTimeout(r, 5)); return this.sent.filter((m) => m.to === to); }
  async dispose() {
    await this.stop();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

export type Res = { status: number; data: any; headers: Headers; raw?: Buffer };

export class Coach {
  cookie = '';
  constructor(public srv: TestServer, public name: string, public pin: string) {}
  async call(method: string, url: string, body?: unknown, rawBody?: string): Promise<Res> {
    const res = await fetch(this.srv.base + '/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) return { status: res.status, data: null, headers: res.headers, raw: Buffer.from(await res.arrayBuffer()) };
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null, headers: res.headers };
  }
  get = (url: string) => this.call('GET', url);
  post = (url: string, body: unknown = {}) => this.call('POST', url, body);
  put = (url: string, body: unknown = {}) => this.call('PUT', url, body);
  del = (url: string) => this.call('DELETE', url);
  /** Call and insist on success; a failure shows the server's message. */
  async ok(method: string, url: string, body?: unknown) {
    const r = await this.call(method, url, body);
    if (r.status !== 200) throw new Error(`${this.name}: ${method} ${url} → ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  }
  register = () => this.ok('POST', '/auth/register', { name: this.name, pin: this.pin });
  act = (teamId: number, action: Record<string, unknown>) => this.post(`/teams/${teamId}/action`, action);
  team = async (id: number) => (await this.ok('GET', `/teams/${id}`)) as {
    team: Team; summary: any; value: any; log: { kind: string; text: string }[]; matches: any[]; rules: Ruleset; canEdit: boolean;
  };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The request must be refused with this status, and the message (or its details) must mention `fragment`. */
export function refused(r: Res, status: number, fragment?: string) {
  const text = [r.data?.error, ...(r.data?.details ?? [])].filter(Boolean).join(' | ');
  expect(r.status, `expected ${status}, got ${r.status}: ${text}`).toBe(status);
  if (fragment) expect(text, `message should mention "${fragment}"`).toMatch(new RegExp(escape(fragment), 'i'));
}

// Seeded rulesets
export const OFFICIAL = 1;
export const HYBRID = 2;
export const CLASSIC = 3;

export const position = (rosterId: string, name: string) => {
  const p = getRoster(rosterId)!.positions.find((x) => x.name.toLowerCase().includes(name.toLowerCase()));
  if (!p) throw new Error(`No ${name} in ${rosterId}`);
  return p.id;
};
export const lineman = (rosterId: string) => getRoster(rosterId)!.positions.find((p) => p.keywords?.includes('Lineman'))!.id;
const isLineman = (rosterId: string, positionId: string) => !!getRoster(rosterId)!.positions.find((p) => p.id === positionId)?.keywords?.includes('Lineman');

export function teamBody(name: string, rosterId: string, rulesetId: number, positions: string[], extra: Record<string, unknown> = {}) {
  return {
    name, rosterId, rulesetId,
    players: positions.map((positionId) => ({ positionId })),
    veteranIndex: positions.findIndex((p) => isLineman(rosterId, p)),
    rerolls: 1, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
    ...extra,
  };
}
export const times = (n: number, v: string) => Array.from({ length: n }, () => v);

type Lines = Record<string, Record<string, unknown>>;
/** A match report with sensible defaults (fan attendance 8, everyone else played without incident). */
export function report(sides: Partial<Record<'home' | 'away', { players?: Lines } & Record<string, unknown>>>, extra: Record<string, unknown> = {}) {
  return { fanAttendance: 8, home: { players: {}, ...sides.home }, away: { players: {}, ...sides.away }, ...extra };
}

export const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Both coaches press Start the match on a fixture's pitch (needed before anything but set-up when two coaches play). */
export async function startMatch(home: Coach, away: Coach, matchId: number) {
  await home.ok('POST', `/boards/${matchId}/action`, { action: { type: 'ready', ready: true }, as: 'home' });
  await away.ok('POST', `/boards/${matchId}/action`, { action: { type: 'ready', ready: true }, as: 'away' });
}
