/**
 * Fills a league with demo data through the real API, so every rule is applied exactly as in play:
 * 8 coaches, 16 teams, a league half-way through its season (play-offs to follow), a Sevens cup waiting for its final,
 * an open ladder, a league still taking sign-ups, and a friendly paused on the virtual pitch.
 * Used by scripts/demo.ts (npm run demo) and checked by test/demo.test.ts.
 */
import { getRoster } from '../src/shared/rules.ts';
import { injuryOptions, type InjuryCode } from '../src/shared/postgame.ts';
import type { Team } from '../src/shared/types.ts';
import { FORMAT_TEMPLATES } from '../src/shared/stages.ts';

export const DEMO_PIN = '1234';
export const DEMO_COACHES = ['Morgan', 'Alex', 'Jordan', 'Riley', 'Casey', 'Taylor', 'Sam', 'Jamie'] as const;
type CoachName = (typeof DEMO_COACHES)[number];

// The three rulesets every league starts with.
const OFFICIAL = 1;
const HYBRID = 2;
const CLASSIC = 3;

class Client {
  cookie = '';
  constructor(private base: string, readonly name: string) {}
  async call(method: string, url: string, body?: unknown) {
    const res = await fetch(`${this.base}/api${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }
  async ok(method: string, url: string, body?: unknown) {
    const r = await this.call(method, url, body);
    if (r.status !== 200) throw new Error(`${this.name}: ${method} ${url} failed (${r.status}): ${r.data?.error ?? ''} ${(r.data?.details ?? []).join('; ')}`);
    return r.data;
  }
}

/** Seeded random numbers, so the demo comes out the same every time. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export interface DemoSummary {
  coaches: string[];
  pin: string;
  competitions: { id: number; name: string; state: string }[];
  boardMatchId: number;
}

export async function seedDemo(base: string, log: (s: string) => void = () => {}): Promise<DemoSummary> {
  const rand = rng(7);
  const d = (n: number) => 1 + Math.floor(rand() * n);
  const pickOne = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  // ------------------------------------------------------------ coaches (the first one becomes the commissioner)
  const coach = {} as Record<CoachName, Client>;
  for (const name of DEMO_COACHES) {
    coach[name] = new Client(base, name);
    await coach[name].ok('POST', '/auth/register', { name, pin: DEMO_PIN });
  }
  const morgan = coach.Morgan;
  await morgan.ok('PUT', '/settings', { leagueName: 'Demo Sevens League' });
  log(`${DEMO_COACHES.length} coaches`);

  // ------------------------------------------------------------ teams
  const teamCoach = new Map<number, Client>();
  const makeTeam = async (who: CoachName, rulesetId: number, name: string, rosterId: string, squad: [string, number][], rerolls: number, extra: Record<string, unknown> = {}) => {
    const roster = getRoster(rosterId)!;
    const positions = squad.flatMap(([pos, n]) => {
      const slug = pos.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const p = roster.positions.find((x) => x.name === pos || x.id === `${rosterId}--${slug}`);
      if (!p) throw new Error(`${rosterId} has no ${pos}`);
      return Array.from({ length: n }, () => p.id);
    });
    const veteranIndex = positions.findIndex((id) => roster.positions.find((p) => p.id === id)!.keywords?.includes('Lineman'));
    const t = await coach[who].ok('POST', '/teams', {
      name, rosterId, rulesetId, veteranIndex, rerolls, apothecary: false, assistantCoaches: 0, cheerleaders: 0, dedicatedFans: 1,
      players: positions.map((positionId) => ({ positionId })), ...extra,
    });
    teamCoach.set(t.id, coach[who]);
    return t.id as number;
  };

  const winter = {
    griffins: await makeTeam('Morgan', HYBRID, 'Altdorf Griffins', 'human', [['Human Blitzer', 2], ['Human Thrower', 1], ['Human Catcher', 1], ['Human Lineman', 3]], 1),
    smashas: await makeTeam('Alex', HYBRID, 'Black Crag Smashas', 'orc', [['Orc Blitzer', 2], ['Big Un Blocker', 1], ['Orc Lineman', 4]], 1),
    hammerers: await makeTeam('Jordan', HYBRID, 'Karak Hammerers', 'dwarf', [['Dwarf Blitzer', 1], ['Dwarf Runner', 1], ['Dwarf Blocker Lineman', 5]], 0),
    sneaks: await makeTeam('Riley', HYBRID, 'Skurvy Sneaks', 'skaven', [['Gutter Runner', 1], ['Skaven Blitzer', 1], ['Skaven Thrower', 1], ['Skaven Clanrat', 4]], 1),
    reavers: await makeTeam('Casey', HYBRID, 'Bloodmoon Reavers', 'chaos-chosen', [['Chosen Blocker', 2], ['Beastman Runner Lineman', 5]], 1),
    leapers: await makeTeam('Taylor', HYBRID, 'Laurelorn Leapers', 'wood-elf', [['Wardancer', 1], ['Wood Elf Catcher', 1], ['Wood Elf Lineman', 5]], 0),
  };
  const cup = {
    raiders: await makeTeam('Sam', OFFICIAL, 'Frostfang Raiders', 'norse', [['Norse Berserker', 1], ['Valkyrie', 1], ['Norse Raider', 5]], 1),
    ghouls: await makeTeam('Jamie', OFFICIAL, 'Gravewood Ghouls', 'necromantic-horror', [['Werewolf', 1], ['Wraith', 1], ['Zombie Lineman', 5]], 1),
    fangs: await makeTeam('Morgan', OFFICIAL, "Sotek's Fangs", 'lizardmen', [['Saurus Blocker', 2], ['Chameleon Skink', 1], ['Skink Runner Lineman', 4]], 0),
    swords: await makeTeam('Alex', OFFICIAL, 'Ulthuan Swords', 'high-elf', [['Phoenix Warrior', 1], ['White Lion', 1], ['High Elf Lineman', 5]], 0),
  };
  const ladder = {
    wolves: await makeTeam('Riley', CLASSIC, 'Middenheim Wolves', 'human', [['Human Blitzer', 2], ['Human Catcher', 2], ['Human Thrower', 2], ['Human Lineman', 5]], 2),
    ironjaws: await makeTeam('Casey', CLASSIC, 'Ironjaw Boyz', 'orc', [['Orc Blitzer', 2], ['Big Un Blocker', 2], ['Orc Thrower', 2], ['Orc Lineman', 5]], 2),
    grudge: await makeTeam('Jordan', CLASSIC, 'Grudgebearers XI', 'dwarf', [['Dwarf Blitzer', 2], ['Dwarf Runner', 2], ['Troll Slayer', 2], ['Dwarf Blocker Lineman', 5]], 1),
  };
  const spring = {
    ironsides: await makeTeam('Sam', HYBRID, 'Nuln Ironsides', 'human', [['Human Blitzer', 2], ['Human Lineman', 5]], 1),
    gitz: await makeTeam('Jamie', HYBRID, 'Gutrot Gitz', 'orc', [['Orc Blitzer', 1], ['Orc Thrower', 1], ['Orc Lineman', 5]], 1),
    skalds: await makeTeam('Taylor', HYBRID, 'Skald Wolves', 'norse', [['Norse Berserker', 1], ['Valkyrie', 1], ['Norse Raider', 5]], 1),
  };
  log(`${teamCoach.size} teams`);

  const getTeam = async (id: number) => (await morgan.ok('GET', `/teams/${id}`)) as { team: Team; rules: { injuries: 'sevens' | 'core' } };

  // ------------------------------------------------------------ match reports
  /** A plausible game: a few touchdowns, passes and casualties, one MVP a side, injuries that match the casualties. */
  const makeReport = async (homeId: number, awayId: number, { noDraw = false } = {}) => {
    const [home, away] = [await getTeam(homeId), await getTeam(awayId)];
    const codes = injuryOptions(home.rules).map((o) => o.code).filter((c) => c !== 'none');
    const injury = (): InjuryCode => {
      const r = rand();
      if (r < 0.6) return 'bh';
      if (r < 0.85) return 'sh';
      if (r < 0.97) return pickOne(codes.filter((c) => c !== 'bh' && c !== 'sh' && c !== 'dead')) ?? 'sh';
      return 'dead';
    };
    const playing = (t: Team) => t.players.filter((p) => p.status === 'active' && !p.missNextGame);
    const side = (t: Team, tds: number, casCaused: number) => {
      const ps = playing(t);
      const lines: Record<string, Record<string, unknown>> = {};
      const line = (id: string) => (lines[id] ??= {});
      const add = (k: string, id: string) => { const l = line(id); l[k] = ((l[k] as number) ?? 0) + 1; };
      for (let i = 0; i < tds; i++) add('td', pickOne(ps).id);
      for (let i = 0; i < casCaused; i++) add('cas', pickOne(ps).id);
      for (let i = 0, n = d(3) - 1; i < n; i++) add('cmp', pickOne(ps).id);
      if (rand() < 0.15) add('int', pickOne(ps).id);
      line(pickOne(ps).id).mvp = true;
      return { lines, ps };
    };
    const goals = [0, 1, 1, 2, 2, 3, 3, 4];
    let [hs, as] = [goals[d(8) - 1], goals[d(8) - 1]];
    if (hs === as && (noDraw || rand() < 0.5)) hs++;
    const hits = [0, 0, 1, 1, 2, 3];
    const [hc, ac] = [hits[d(6) - 1], hits[d(6) - 1]];
    const h = side(home.team, hs, hc);
    const a = side(away.team, as, ac);
    // casualties caused by one side are injuries on the other
    const hurt = (victims: typeof h.ps, lines: Record<string, Record<string, unknown>>, n: number) => {
      const pool = [...victims];
      for (let i = 0; i < n && pool.length; i++) {
        const v = pool.splice(Math.floor(rand() * pool.length), 1)[0];
        (lines[v.id] ??= {}).injury = injury();
      }
    };
    hurt(a.ps, a.lines, hc);
    hurt(h.ps, h.lines, ac);
    return {
      fanAttendance: 4 + d(6) + d(6),
      home: { players: h.lines, fansRoll: d(6), mistakesRoll: d(6) },
      away: { players: a.lines, fansRoll: d(6), mistakesRoll: d(6) },
      ...(noDraw ? { knockoutWinner: hs > as ? 'home' : 'away' } : {}),
    };
  };

  /** The home coach enters the result; the away coach confirms it unless `leaveSubmitted`. */
  const play = async (m: { id: number; home: { id: number }; away: { id: number } }, opts: { noDraw?: boolean; leaveSubmitted?: boolean; submitter?: 'home' | 'away' } = {}) => {
    const report = await makeReport(m.home.id, m.away.id, opts);
    const by = opts.submitter === 'away' ? teamCoach.get(m.away.id)! : teamCoach.get(m.home.id)!;
    const other = opts.submitter === 'away' ? teamCoach.get(m.home.id)! : teamCoach.get(m.away.id)!;
    await by.ok('POST', `/matches/${m.id}/report`, { report });
    if (!opts.leaveSubmitted) await other.ok('POST', `/matches/${m.id}/confirm`);
  };

  /** Spend some SPP the way coaches do, but leave some level-ups waiting. Fill holes in the roster. */
  const manage = async (teamId: number, { levelUps = true } = {}) => {
    const c = teamCoach.get(teamId)!;
    const { team } = await getTeam(teamId);
    if (levelUps) {
      for (const p of team.players.filter((x) => x.status === 'active')) {
        const category = getRoster(team.rosterId)?.positions.find((x) => x.id === p.positionId)?.primary[0];
        if (rand() < 0.5) await c.call('POST', `/teams/${teamId}/action`, { type: 'advance_skill', playerId: p.id, source: 'primary', method: 'random', category });
      }
    }
    const lineman = getRoster(team.rosterId)!.positions.find((p) => p.keywords?.includes('Lineman'))!;
    const active = team.players.filter((p) => p.status === 'active').length;
    for (let i = active; i < 7; i++) await c.call('POST', `/teams/${teamId}/action`, { type: 'hire', positionId: lineman.id });
  };

  const compMatches = async (id: number) => (await morgan.ok('GET', `/competitions/${id}`)).matches as { id: number; round: number; status: string; home: { id: number; coachName: string }; away: { id: number; coachName: string } }[];
  const competitions: DemoSummary['competitions'] = [];

  // ------------------------------------------------------------ Winter League: round 4 of 5
  const w = (await morgan.ok('POST', '/competitions', {
    name: 'Winter League', rulesetId: HYBRID,
    settings: {
      description: 'Six teams, one round robin, then the top four play off. Round 4 is under way.',
      stages: FORMAT_TEMPLATES.find((t) => t.id === 'league-playoffs')!.stages,
    },
  })).id as number;
  for (const id of Object.values(winter)) await teamCoach.get(id)!.ok('POST', `/competitions/${w}/join`, { teamId: id });
  await morgan.ok('POST', `/competitions/${w}/start`);
  for (let round = 1; round <= 3; round++) {
    for (const m of (await compMatches(w)).filter((x) => x.round === round)) await play(m);
    for (const id of Object.values(winter)) await manage(id, { levelUps: round < 3 || id !== winter.griffins });
  }
  // round 4: Morgan has a result to confirm, one game is done, one is still to play
  const r4 = (await compMatches(w)).filter((x) => x.round === 4);
  const morgans = r4.find((m) => m.home.id === winter.griffins || m.away.id === winter.griffins)!;
  await play(morgans, { leaveSubmitted: true, submitter: morgans.home.id === winter.griffins ? 'away' : 'home' });
  const others = r4.filter((m) => m !== morgans);
  await play(others[0]);
  competitions.push({ id: w, name: 'Winter League', state: 'round 4 of 5: one result waiting for Morgan to confirm, one game still to play; top-four play-offs after' });
  log('Winter League: 3 rounds played');

  // ------------------------------------------------------------ Official Sevens Cup: semi-finals played
  const c = (await morgan.ok('POST', '/competitions', {
    name: 'Official Sevens Cup', format: 'knockout', rulesetId: OFFICIAL,
    settings: { description: 'Four-team knockout under the official Sevens rules. The final is next.' },
  })).id as number;
  for (const id of Object.values(cup)) await teamCoach.get(id)!.ok('POST', `/competitions/${c}/join`, { teamId: id });
  await morgan.ok('POST', `/competitions/${c}/start`);
  for (const m of await compMatches(c)) await play(m, { noDraw: true });
  competitions.push({ id: c, name: 'Official Sevens Cup', state: 'semi-finals played, final to play; every team has a Sevens advancement to spend' });
  log('Official Sevens Cup: semi-finals played');

  // ------------------------------------------------------------ Classic open ladder: two games in, one arranged
  const l = (await morgan.ok('POST', '/competitions', {
    name: 'Classic Ladder', format: 'open', rulesetId: CLASSIC,
    settings: { description: 'Eleven-a-side, play anyone in the ladder whenever you like.' },
  })).id as number;
  for (const id of Object.values(ladder)) await teamCoach.get(id)!.ok('POST', `/competitions/${l}/join`, { teamId: id });
  const arrange = async (homeId: number, awayId: number) => {
    const id = (await teamCoach.get(homeId)!.ok('POST', '/matches', { homeTeamId: homeId, awayTeamId: awayId, competitionId: l })).id as number;
    return { id, home: { id: homeId }, away: { id: awayId } };
  };
  await play(await arrange(ladder.wolves, ladder.ironjaws));
  await play(await arrange(ladder.ironjaws, ladder.grudge));
  await arrange(ladder.grudge, ladder.wolves);
  competitions.push({ id: l, name: 'Classic Ladder', state: 'two games played, one arranged' });

  // ------------------------------------------------------------ Spring League: sign-ups open
  const s = (await morgan.ok('POST', '/competitions', {
    name: 'Spring League', format: 'league', rulesetId: HYBRID,
    settings: { description: 'Sign-ups are open. The commissioner starts it when everyone is in.' },
  })).id as number;
  for (const id of Object.values(spring)) await teamCoach.get(id)!.ok('POST', `/competitions/${s}/join`, { teamId: id });
  competitions.push({ id: s, name: 'Spring League', state: 'sign-ups open, 3 teams in, ready to start' });

  // ------------------------------------------------------------ a friendly paused on the virtual pitch
  const f = (await morgan.ok('POST', '/matches', { homeTeamId: cup.fangs, awayTeamId: cup.swords })).id as number;
  const board = (who: Client, action: Record<string, unknown>) => who.ok('POST', `/boards/${f}/action`, { action });
  const alex = coach.Alex;
  await board(morgan, { type: 'auto_assign' });
  await board(alex, { type: 'auto_assign' });
  // both coaches press Start the match
  await board(morgan, { type: 'ready', ready: true });
  await board(alex, { type: 'ready', ready: true });
  const state = async () => (await morgan.ok('GET', `/boards/${f}`)).state as { pieces: { id: string; side: string; x: number; y: number; dugout: string | null }[]; length: number; width: number };
  const nudge = async (who: Client, side: 'home' | 'away', moves: number) => {
    const st = await state();
    const taken = new Set(st.pieces.filter((p) => p.dugout === null).map((p) => `${p.x},${p.y}`));
    for (const p of st.pieces.filter((x) => x.side === side && x.dugout === null).slice(0, moves)) {
      const x = Math.min(st.length - 2, Math.max(1, p.x + (side === 'home' ? 2 : -2)));
      if (taken.has(`${x},${p.y}`)) continue;
      taken.delete(`${p.x},${p.y}`);
      taken.add(`${x},${p.y}`);
      await board(who, { type: 'move', pieceId: p.id, x, y: p.y });
    }
  };
  for (let turn = 0; turn < 3; turn++) {
    await nudge(morgan, 'home', 3);
    await board(morgan, { type: 'roll', kind: 'block', count: 2 });
    await board(morgan, { type: 'end_turn' });
    await nudge(alex, 'away', 3);
    await board(alex, { type: 'roll', kind: 'd6' });
    if (turn === 2) {
      // Alex's last turn went badly: one player down, one knocked out
      const away = (await state()).pieces.filter((p) => p.side === 'away' && p.dugout === null);
      await board(alex, { type: 'status', pieceId: away[0].id, status: 'prone' });
      await board(alex, { type: 'dugout', pieceId: away[1].id, box: 'ko' });
    }
    await board(alex, { type: 'end_turn' });
  }
  const homePiece = (await state()).pieces.find((p) => p.side === 'home' && p.dugout === null)!;
  await board(morgan, { type: 'carry', pieceId: homePiece.id });
  await board(morgan, { type: 'score', side: 'home', delta: 1 });
  await board(morgan, { type: 'note', text: 'Touchdown Fangs! Your move, Alex.' });
  await board(morgan, { type: 'end_turn' });
  log('friendly paused on the pitch');

  return { coaches: [...DEMO_COACHES], pin: DEMO_PIN, competitions, boardMatchId: f };
}
