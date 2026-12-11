/**
 * Discord: the commissioner connects the league channel with a webhook, coaches add their Discord
 * user ID to be @mentioned, and results, fixtures and reminders are posted there. The test server
 * "posts" into a list instead of Discord.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discordPayload, fetchTransport, maskWebhook, validDiscordId, validWebhook } from '../src/server/discord.ts';
import { Coach, HYBRID, TestServer, lineman, refused, report, teamBody, times } from './helpers.ts';

const SITE = 'https://league.example';
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABCDEFG-123';
const ID = { Ana: '100000000000000001', Bob: '100000000000000002' };

describe('Discord helpers', () => {
  it('checks webhooks and user IDs, and hides the webhook token', () => {
    expect(validWebhook(HOOK)).toBe(true);
    expect(validWebhook(HOOK.replace('discord.com', 'discordapp.com'))).toBe(true);
    expect(validWebhook(HOOK.replace('discord.com', 'ptb.discord.com'))).toBe(true);
    expect(validWebhook('https://evil.example/api/webhooks/1234567/abcdefghijklmnopqrstuvwxyz')).toBe(false);
    expect(validWebhook('http://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz')).toBe(false);
    expect(validWebhook(42)).toBe(false);
    expect(validDiscordId('123456789012345678')).toBe(true);
    expect(validDiscordId('bob#1234')).toBe(false);
    expect(validDiscordId('1234')).toBe(false);
    expect(maskWebhook(HOOK)).toBe('https://discord.com/api/webhooks/123456789012345678/••••••');
  });

  it('builds a webhook body: embeds cut to Discord\'s limits, and only the coaches meant are pinged', () => {
    const body = discordPayload({
      title: 'x'.repeat(300), description: 'y'.repeat(5000), url: `${SITE}/m/1`,
      fields: Array.from({ length: 12 }, (_, i) => ({ name: `f${i}`, value: i === 0 ? '' : 'z'.repeat(2000) })),
      mention: [ID.Ana, ID.Ana, 'not-an-id'],
    }, 'Sevens League', new Date('2027-01-01T00:00:00Z'));
    expect(body.content).toBe(`<@${ID.Ana}>`);
    expect(body.allowed_mentions).toEqual({ parse: [], users: [ID.Ana] });
    const e = body.embeds[0];
    expect(e.title).toHaveLength(256);
    expect(e.description.length).toBeLessThanOrEqual(4000);
    expect(e.fields).toHaveLength(10);
    expect(e.fields![0].value).toBe('—');
    expect(e.fields![1].value).toHaveLength(1024);
    expect(e.timestamp).toBe('2027-01-01T00:00:00.000Z');
    const plain = discordPayload({ title: 't', description: 'd' }, 'L');
    expect(plain.content).toBeUndefined();
    expect(plain.embeds[0].url).toBeUndefined();
    expect(plain.embeds[0].fields).toBeUndefined();
  });

  it('posts with fetch, waits and retries once when rate limited, and reports refusals', async () => {
    const calls: unknown[] = [];
    const waits: number[] = [];
    const answers = [new Response(JSON.stringify({ retry_after: 0.5 }), { status: 429 }), new Response(null, { status: 204 })];
    const ok = fetchTransport((async (url: string, init: RequestInit) => { calls.push([url, JSON.parse(String(init.body))]); return answers.shift()!; }) as typeof fetch, async (ms) => { waits.push(ms); });
    await ok(HOOK, { content: 'hi' });
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([500]);
    const limited = fetchTransport((async () => new Response('{}', { status: 429 })) as unknown as typeof fetch, async () => {});
    await expect(limited(HOOK, {})).rejects.toThrow('Discord answered 429: {}');
    const gone = fetchTransport((async () => new Response('', { status: 404 })) as unknown as typeof fetch);
    await expect(gone(HOOK, {})).rejects.toThrow(/^Discord answered 404$/);
    const garbled = fetchTransport((async () => new Response('not json', { status: 429 })) as unknown as typeof fetch, async (ms) => { waits.push(ms); });
    await expect(garbled(HOOK, {})).rejects.toThrow(/429/);
    expect(waits.at(-1)).toBe(1000);
  });
});

describe('the league Discord channel', () => {
  const srv = new TestServer({ discord: true, siteUrl: SITE });
  const ana = new Coach(srv, 'Ana', '1234'); // commissioner
  const bob = new Coach(srv, 'Bob', '5678');
  const cat = new Coach(srv, 'Cat', '9012');
  const team: Record<string, number> = {};
  let league = 0;
  const posts = () => srv.discordPosts();
  const last = async () => (await posts()).at(-1);
  beforeAll(async () => {
    await srv.start();
    for (const c of [ana, bob, cat]) {
      await c.register();
      team[c.name] = (await c.ok('POST', '/teams', teamBody(`${c.name} Orcs`, 'orc', HYBRID, times(7, lineman('orc'))))).id;
    }
  });
  afterAll(() => srv.dispose());

  it('is connected by the commissioner with a webhook, which stays private', async () => {
    const start = await ana.ok('GET', '/admin/discord');
    expect(start).toMatchObject({ available: true, connected: false, fromServer: false, webhook: null, events: { results: true, fixtures: true, reminders: true }, sent: 0 });
    refused(await bob.get('/admin/discord'), 403);
    refused(await bob.put('/admin/discord', { url: HOOK }), 403);
    refused(await ana.post('/admin/discord/test'), 400, 'No Discord webhook');
    refused(await ana.put('/admin/discord', { url: 'https://example.com/hook' }), 400, "isn't a Discord webhook");
    const on = await ana.ok('PUT', '/admin/discord', { url: HOOK });
    expect(on).toMatchObject({ connected: true, webhook: maskWebhook(HOOK) });
    expect(JSON.stringify(await ana.ok('GET', '/settings'))).not.toContain('webhooks'); // not in the public settings
    // nothing is posted before it is connected; the test message is
    expect(await posts()).toEqual([]);
    await ana.ok('POST', '/admin/discord/test');
    const test = (await posts())[0];
    expect(test.embeds[0].title).toBe('The league site is connected');
    expect(test.username).toBe('Sevens League');
    expect(srv.posts[0].url).toBe(HOOK);
  });

  it('lets coaches add a Discord user ID to be @mentioned', async () => {
    expect(await bob.ok('GET', '/account')).toMatchObject({ discordId: '', discordEnabled: true });
    refused(await bob.put('/account', { discordId: 'Bob#1234' }), 400, '17 to 20 digits');
    await bob.ok('PUT', '/account', { email: 'bob@example.com' });
    expect((await bob.ok('PUT', '/account', { discordId: ID.Bob })).discordId).toBe(ID.Bob);
    expect((await bob.ok('GET', '/account')).email).toBe('bob@example.com'); // left out: kept
    await ana.ok('PUT', '/account', { discordId: ID.Ana });
    expect((await ana.ok('GET', '/admin/discord')).coachesWithId).toBe(2);
    // and clear it again
    await ana.ok('PUT', '/account', { discordId: '' });
    expect((await ana.ok('GET', '/account')).discordId).toBe('');
    await ana.ok('PUT', '/account', { discordId: ID.Ana });
  });

  it('posts the fixtures when a competition starts, pinging the coaches in it', async () => {
    league = (await ana.ok('POST', '/competitions', { name: 'Winter League', format: 'league', rulesetId: HYBRID, settings: { deadlines: { 1: '2027-01-10' } } })).id;
    for (const c of [ana, bob, cat]) await c.ok('POST', `/competitions/${league}/join`, { teamId: team[c.name] });
    await ana.ok('POST', `/competitions/${league}/start`);
    const p = (await last())!;
    expect(p.embeds[0].title).toBe('Winter League: the fixtures are out');
    expect(p.embeds[0].url).toBe(`${SITE}/competitions/${league}`);
    expect(p.embeds[0].description).toMatch(/Round 1: .* \(<@100000000000000002>\)|Round 1: .*\(<@100000000000000001>\)/);
    expect(p.embeds[0].description).toContain('**Cat**'); // no Discord ID: named, not pinged
    expect(p.embeds[0].description).toContain('play by Sunday, January 10');
    expect(p.allowed_mentions.users.sort()).toEqual([ID.Ana, ID.Bob]);
  });

  it('pings the opponent to confirm a result, then posts full time', async () => {
    const matches = (await ana.ok('GET', `/competitions/${league}`)).matches as any[];
    const m = matches.find((g) => [g.home.id, g.away.id].includes(team.Ana) && [g.home.id, g.away.id].includes(team.Bob));
    const side = m.home.id === team.Bob ? 'home' : 'away';
    const scorer = (await bob.team(team.Bob)).team.players[0].id;
    const r = report({ [side]: { players: { [scorer]: { td: 2, mvp: true } } } });
    await bob.ok('POST', `/matches/${m.id}/report`, { report: r });
    let p = (await last())!;
    expect(p.embeds[0].title).toMatch(/^Result entered: /);
    expect(p.embeds[0].description).toBe(`<@${ID.Bob}> entered the result of this Winter League, round ${m.round} game. <@${ID.Ana}>, please confirm it (or reject it if something is wrong).`);
    expect(p.allowed_mentions.users).toEqual([ID.Ana]);
    expect(p.embeds[0].url).toBe(`${SITE}/matches/${m.id}`);

    await ana.ok('POST', `/matches/${m.id}/reject`);
    p = (await last())!;
    expect(p.embeds[0].title).toMatch(/^Result rejected/);
    expect(p.allowed_mentions.users).toEqual([ID.Bob]);

    await bob.ok('POST', `/matches/${m.id}/report`, { report: r });
    await ana.ok('POST', `/matches/${m.id}/confirm`);
    p = (await last())!;
    expect(p.embeds[0].title).toMatch(/^Full time: /);
    expect(p.embeds[0].fields.map((f: any) => f.name).sort()).toEqual(['Ana Orcs', 'Bob Orcs']);
    expect(p.embeds[0].description).toContain(`<@${ID.Bob}>: Bob Orcs have a level-up waiting.`);
    expect(p.allowed_mentions.users).toEqual([ID.Bob]);

    await ana.ok('POST', `/matches/${m.id}/revert`);
    p = (await last())!;
    expect(p.embeds[0].title).toMatch(/^Result reverted/);
    expect(p.allowed_mentions.users).toEqual([ID.Bob]); // Ana did it herself
    await ana.ok('POST', `/matches/${m.id}/confirm`);
  });

  it('posts each play-by reminder once, pinging those who still have to play', async () => {
    // Fixtures are shuffled, so give the play-by date to a round that still has a game to play.
    const open = ((await ana.ok('GET', `/competitions/${league}`)).matches as any[]).find((g) => g.status === 'scheduled');
    const settings = (await ana.ok('GET', `/competitions/${league}`)).settings;
    await ana.ok('PUT', `/competitions/${league}`, { settings: { ...settings, deadlines: { [open.round]: '2027-01-10' } } });
    const n = (await posts()).length;
    srv.jobs.reminders(new Date('2027-01-08T12:00:00Z'));
    const p = (await posts()).slice(n);
    expect(p).toHaveLength(1);
    expect(p[0].embeds[0].title).toBe(`Winter League, round ${open.round}: play by Sunday, January 10`);
    srv.jobs.reminders(new Date('2027-01-09T12:00:00Z'));
    expect(await posts()).toHaveLength(n + 1);
  });

  it('posts friendlies and finished competitions, and only the kinds chosen', async () => {
    await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Ana });
    let p = (await last())!;
    expect(p.embeds[0].title).toBe('New friendly: Bob Orcs vs Ana Orcs');
    expect(p.allowed_mentions.users).toEqual([ID.Ana]);
    // a coach's own two teams
    const bob2 = (await bob.ok('POST', '/teams', teamBody('Bob Reserves', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: bob2 });
    expect((await last())!.embeds[0].description).toContain('between their own teams');

    await ana.ok('POST', `/competitions/${league}/finish`);
    p = (await last())!;
    expect(p.embeds[0].title).toBe('🏆 Winter League is over');

    // the commissioner turns fixtures off: friendlies are no longer posted
    const off = await ana.ok('PUT', '/admin/discord', { events: { fixtures: false, nonsense: true } });
    expect(off.events).toEqual({ results: true, fixtures: false, reminders: true });
    const n = (await posts()).length;
    await cat.ok('POST', '/matches', { homeTeamId: team.Cat, awayTeamId: team.Bob });
    expect(await posts()).toHaveLength(n);
    await ana.ok('PUT', '/admin/discord', { events: { fixtures: true } });
  });

  it('records a failed post, and can be disconnected', async () => {
    srv.failDiscord = true;
    await ana.ok('POST', '/admin/discord/test');
    await posts();
    const s = await ana.ok('GET', '/admin/discord');
    expect(s.lastError.message).toMatch(/Unknown Webhook/);
    srv.failDiscord = false;
    const off = await ana.ok('PUT', '/admin/discord', { url: '' });
    expect(off).toMatchObject({ connected: false, webhook: null });
    expect((await bob.ok('GET', '/account')).discordEnabled).toBe(false);
    const n = (await posts()).length;
    await bob.ok('POST', '/matches', { homeTeamId: team.Bob, awayTeamId: team.Cat });
    expect(await posts()).toHaveLength(n);
  });
});

describe('a webhook fixed on the server, and a server without Discord', () => {
  const fixed = new TestServer({ discord: true, discordWebhook: HOOK });
  const none = new TestServer();
  const ana = new Coach(fixed, 'Ana', '1234');
  const zed = new Coach(none, 'Zed', '1234');
  beforeAll(async () => { await fixed.start(); await none.start(); await ana.register(); await zed.register(); });
  afterAll(async () => { await fixed.dispose(); await none.dispose(); });

  it('uses DISCORD_WEBHOOK_URL over the saved one', async () => {
    expect(await ana.ok('GET', '/admin/discord')).toMatchObject({ connected: true, fromServer: true });
    await ana.ok('PUT', '/admin/discord', { url: HOOK.replace('123456789012345678', '999999999999999999') });
    await ana.ok('POST', '/admin/discord/test');
    await fixed.discordPosts();
    expect(fixed.posts.at(-1)!.url).toBe(HOOK);
  });

  it('says Discord is off when the server cannot post', async () => {
    expect(await zed.ok('GET', '/admin/discord')).toMatchObject({ available: false, connected: false });
    refused(await zed.post('/admin/discord/test'), 400, 'turned off');
    await zed.ok('PUT', '/admin/discord', { url: HOOK });
    expect((await zed.ok('GET', '/account')).discordEnabled).toBe(false);
  });
});
