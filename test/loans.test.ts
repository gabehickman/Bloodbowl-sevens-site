/**
 * Lending a team for one match: when one coach has two teams that meet, they let another coach
 * play one of them. The borrower plays, reports and confirms for that side; the team stays the owner's.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Coach, HYBRID, lineman, refused, report, teamBody, TestServer, times } from './helpers.ts';

describe('lending a team for a match', () => {
  const srv = new TestServer();
  let ana: Coach; // commissioner
  let bob: Coach; // owns both teams
  let cat: Coach; // borrows one
  let dan: Coach; // not involved
  let orcs = 0;
  let humans = 0;
  let match = 0;

  beforeAll(async () => {
    await srv.start();
    ana = new Coach(srv, 'Ana', '1111');
    bob = new Coach(srv, 'Bob', '2222');
    cat = new Coach(srv, 'Cat', '3333');
    dan = new Coach(srv, 'Dan', '4444');
    for (const c of [ana, bob, cat, dan]) await c.register();
    orcs = (await bob.ok('POST', '/teams', teamBody('Bob Orcs', 'orc', HYBRID, times(7, lineman('orc'))))).id;
    humans = (await bob.ok('POST', '/teams', teamBody('Bob Humans', 'human', HYBRID, times(7, lineman('human'))))).id;
    match = (await bob.ok('POST', '/matches', { homeTeamId: orcs, awayTeamId: humans })).id;
  });
  afterAll(() => srv.dispose());

  const idOf = async (c: Coach) => (await c.ok('GET', '/auth/me')).coach.id as number;
  const catId = () => idOf(cat);
  const danId = () => idOf(dan);

  it('offers the owner of both teams the choice to lend one', async () => {
    const m = await bob.ok('GET', `/matches/${match}`);
    expect(m.mySides).toEqual({ home: true, away: true });
    expect(m.canLoan).toEqual({ home: true, away: true });
    expect(m.loanCandidates.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(['Cat', 'Dan']));
    const other = await cat.ok('GET', `/matches/${match}`);
    expect(other.canLoan).toEqual({ home: false, away: false });
    expect(other.loanCandidates ?? []).toEqual([]);
    expect(other.mySides).toEqual({ home: false, away: false });
  });

  it('refuses loans from coaches who do not own the team, and loans that make no sense', async () => {
    const cid = await catId();
    refused(await cat.post(`/matches/${match}/loan`, { side: 'away', coachId: cid }), 403, 'Only the coach');
    refused(await bob.post(`/matches/${match}/loan`, { side: 'sideline', coachId: cid }), 400, 'side');
    refused(await bob.post(`/matches/${match}/loan`, { side: 'away', coachId: 9999 }), 404, 'Coach not found');
    refused(await bob.post(`/matches/${match}/loan`, { side: 'away', coachId: null }), 400, 'not lent');
  });

  it('lends the away team: the borrower plays that side, the owner keeps the other', async () => {
    const cid = await catId();
    const r = await bob.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: cid });
    expect(r.loans.away).toMatchObject({ coachId: cid, coachName: 'Cat' });
    const forBob = await bob.ok('GET', `/matches/${match}`);
    expect(forBob.mySides).toEqual({ home: true, away: false });
    const forCat = await cat.ok('GET', `/matches/${match}`);
    expect(forCat.mySides).toEqual({ home: false, away: true });
    expect(forCat.canSubmit).toBe(true);
    expect((await dan.ok('GET', `/matches/${match}`)).canSubmit).toBe(false);
    // the lent game shows on the borrower's dashboard, marked as lent
    const dash = await cat.ok('GET', '/dashboard');
    expect(dash.myMatches.find((x: { id: number }) => x.id === match)?.loans?.away?.coachName).toBe('Cat');
    // both teams' logs say so
    expect((await bob.team(humans)).log.some((l) => l.kind === 'loan' && /lent to Cat/.test(l.text))).toBe(true);
  });

  it('will not lend the other side to the borrower too', async () => {
    refused(await bob.post(`/matches/${match}/loan`, { side: 'home', coachId: await catId() }), 400, 'plays the other side');
  });

  it('lets the owner hand it to someone else, and the borrower hand it back', async () => {
    const did = await danId();
    await bob.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: did });
    expect((await cat.ok('GET', `/matches/${match}`)).mySides.away).toBe(false);
    expect((await dan.ok('GET', `/matches/${match}`)).mySides.away).toBe(true);
    // Cat no longer has it, so cannot hand it back
    refused(await cat.post(`/matches/${match}/loan`, { side: 'away', coachId: null }), 403);
    // Dan hands it back; Bob has both sides again
    const back = await dan.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: null });
    expect(back.loans.away).toBeUndefined();
    expect((await bob.ok('GET', `/matches/${match}`)).mySides).toEqual({ home: true, away: true });
    // a borrower cannot pass the team on to someone else
    await bob.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: did });
    refused(await dan.post(`/matches/${match}/loan`, { side: 'away', coachId: await catId() }), 403);
    // the commissioner can lend any team
    await ana.ok('POST', `/matches/${match}/loan`, { side: 'away', coachId: await catId() });
    expect((await cat.ok('GET', `/matches/${match}`)).mySides.away).toBe(true);
  });

  it('needs the borrower to confirm the owner\'s result, then applies it to the owner\'s teams', async () => {
    const m = await bob.ok('GET', `/matches/${match}`);
    // with the away side lent, Bob's report is not applied straight away
    await bob.ok('POST', `/matches/${match}/report`, { report: report({ home: { players: { [m.homeTeam.players[0].id]: { td: 1 } } } }) });
    expect((await bob.ok('GET', `/matches/${match}`)).status).toBe('submitted');
    // no lending once a result is in
    refused(await bob.post(`/matches/${match}/loan`, { side: 'away', coachId: null }), 400, 'before the result');
    const forCat = await cat.ok('GET', `/matches/${match}`);
    expect(forCat.canConfirm).toBe(true);
    expect((await dan.ok('GET', `/matches/${match}`)).canConfirm).toBe(false);
    refused(await dan.post(`/matches/${match}/confirm`), 403);
    await cat.ok('POST', `/matches/${match}/confirm`);
    expect((await bob.ok('GET', `/matches/${match}`)).status).toBe('confirmed');
    // the result belongs to Bob's teams; the borrower gains nothing
    const t = await bob.team(orcs);
    expect(t.team.players[0].sppEarned).toBeGreaterThan(0);
    expect((await cat.ok('GET', '/dashboard')).myTeams).toEqual([]);
  });

  it('a borrower can enter the result and the owner confirms it', async () => {
    const second = (await bob.ok('POST', '/matches', { homeTeamId: orcs, awayTeamId: humans })).id;
    await bob.ok('POST', `/matches/${second}/loan`, { side: 'home', coachId: await catId() });
    await cat.ok('POST', `/matches/${second}/report`, { report: report({}) });
    expect((await bob.ok('GET', `/matches/${second}`)).canConfirm).toBe(true);
    await bob.ok('POST', `/matches/${second}/confirm`);
    expect((await bob.ok('GET', `/matches/${second}`)).status).toBe('confirmed');
  });
});
