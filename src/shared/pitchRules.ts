/**
 * Rules-aware rolls for the virtual pitch: target numbers for Agility, Passing and Rush tests,
 * the Armour, Injury and Casualty sequence, Block dice with assists and the set-up check.
 *
 * Sources: BB2025 rulebook (Move Actions, Block Actions, Armour and Injuries, Apothecaries) and
 * Spike! Journal 22 for the Sevens injury table, with skills as the site's skill list words them.
 * Skills are counted where the pitch can know them from the rosters: see SKILLS_APPLIED. Everything
 * else is left to the coaches, who can add a modifier to any roll.
 */
import type { InjuryCode } from './postgame.ts';

export type Side = 'home' | 'away';
export interface Sq { x: number; y: number }

/** What the pitch needs to know about a player to roll for them. */
export interface PitchProfile {
  ma: number; st: number; ag: number; pa: number | null; av: number;
  skills: string[];
  /** Niggling Injuries: +1 each to Casualty rolls against the player. */
  niggles: number;
  /** The team's Sevens Veteran: one re-roll per game on a failed pick-up, catch, pass or own block. */
  veteran?: boolean;
}

export interface PitchPiece {
  id: string; side: Side; x: number | null; y: number | null; status: string; dugout: string | null; playerId: string | null;
  /** Distracted players have lost their tackle zone: they do not mark, assist or use Active skills. */
  distracted?: boolean;
}

/** Profiles are keyed by side and player id: player ids are only unique within a team. */
export const profileKey = (p: { side: Side; playerId: string | null }) => `${p.side}:${p.playerId}`;

export const has = (p: PitchProfile | undefined, skill: string) => !!p?.skills.some((s) => s === skill || s.startsWith(`${skill} (`));

export type Weather = 'Sweltering Heat' | 'Very Sunny' | 'Perfect Conditions' | 'Pouring Rain' | 'Blizzard';

export const ADJ: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const standingOnPitch = (p: PitchPiece) => p.dugout === null && p.x != null && p.y != null && p.status === 'standing';
/** Standing and not Distracted: the player has a tackle zone. */
export const hasZone = (p: PitchPiece) => standingOnPitch(p) && !p.distracted;
const adjacent = (a: Sq, b: Sq) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1;

/** Standing, non-Distracted opponents of `side` marking (adjacent to) the square. */
export function markers(pieces: PitchPiece[], side: Side, at: Sq, except: string[] = []): PitchPiece[] {
  return pieces.filter((p) => p.side !== side && hasZone(p) && !except.includes(p.id) && adjacent(p as Sq, at));
}

export type TestKind = 'dodge' | 'rush' | 'pickup' | 'secure' | 'catch' | 'pass' | 'standup' | 'jump' | 'leap' | 'intercept';

export const TEST_LABEL: Record<TestKind, string> = {
  dodge: 'Dodge', rush: 'Rush', pickup: 'Pick up', secure: 'Secure the ball', catch: 'Catch', pass: 'Pass', standup: 'Stand up', jump: 'Jump',
  leap: 'Leap', intercept: 'Interception',
};
/** Where the ball came from, for a catch: a bounce or throw-in is −1; Diving Catch is +1 in a pass's target square. */
export type CatchSource = 'pass' | 'handoff' | 'kick' | 'bounce' | 'throwin';
export const CATCH_SOURCE_LABEL: Record<CatchSource, string> = {
  pass: 'a pass (target square)', handoff: 'a hand-off', kick: 'the kick-off', bounce: 'a bounce', throwin: 'a throw-in',
};
/** Skills that give a re-roll for each test (pointed out after a failed roll). */
const REROLL_SKILL: Partial<Record<TestKind, string>> = { dodge: 'Dodge', rush: 'Sure Feet', pickup: 'Sure Hands', catch: 'Catch', pass: 'Pass' };

export interface TestPlan {
  kind: TestKind;
  /** The D6 roll needed (2–6), after modifiers; natural 1s always fail and natural 6s always pass. */
  need: number;
  /** Plain-English modifiers, e.g. "−1: 1 opponent marking". */
  mods: string[];
  /** Chance of success with one die, as a whole percent. */
  chance: number;
  /** Skill re-roll the player has for this test, if any. */
  reroll?: string;
  /** For passes: the band used. */
  band?: string;
  /** Sum of the modifiers (negative makes it harder). */
  mod: number;
  /** The characteristic or fixed target before modifiers (`need` is it minus `mod`, kept within 2–6). */
  base?: number;
  /** Things the pitch took into account or could not, e.g. "Stunty: marking ignored". */
  notes?: string[];
  /** Opponents marking the square left who may use Diving Tackle, Shadowing or Arm Bar. */
  divingTackle?: string[];
  shadowing?: string[];
  armBar?: string[];
}

/**
 * Target number for a test. `extra` is a free modifier from the coach (e.g. +1 for a skill the
 * pitch does not know, −1 for a deflected ball). `band` is the pass band's modifier and label.
 * `from` is the square the player has just left (one step away), for skills of the opponents
 * marking that square (Tackle, Prehensile Tail, Diving Tackle, Shadowing, Arm Bar) and for jumps.
 * `profiles` lets the pitch see the opponents' skills; without it only the player's own count.
 */
export function planTest(kind: TestKind, profile: PitchProfile, ctx: {
  pieces: PitchPiece[]; side: Side; at: Sq; weather?: Weather | null; extra?: number; band?: { label: string; modifier: number }; from?: Sq;
  profiles?: Record<string, PitchProfile | undefined>;
  /** Use Break Tackle on this dodge (once per turn). */
  breakTackle?: boolean;
  /** Catch: where the ball came from. */
  source?: CatchSource;
  /** Interception: the pass is Accurate (−3) or Inaccurate (−2). */
  accurate?: boolean;
}): TestPlan {
  const mods: string[] = [];
  const notes: string[] = [];
  let mod = 0;
  const add = (n: number, why: string) => { if (n) { mod += n; mods.push(`${n > 0 ? '+' : '−'}${Math.abs(n)}: ${why}`); } };
  const theirs = (p: PitchPiece) => ctx.profiles?.[profileKey(p)];
  const marking = (sq: Sq) => markers(ctx.pieces, ctx.side, sq);
  const step = ctx.from && adjacent(ctx.from, ctx.at) ? ctx.from : undefined;
  const leaving = step ? marking(step) : [];
  const leavingWith = (skill: string) => leaving.filter((p) => has(theirs(p), skill));
  const names = (ps: PitchPiece[]) => ps.map((p) => p.id);
  // opponents within three squares with Disturbing Presence (passing and catching)
  // (a passive skill: it counts whatever the player's status, Prone, Stunned or Distracted included)
  const disturbing = () => ctx.pieces.filter((p) => p.side !== ctx.side && p.x != null && p.y != null && !p.dugout
    && Math.max(Math.abs(p.x! - ctx.at.x), Math.abs(p.y! - ctx.at.y)) <= 3 && has(theirs(p), 'Disturbing Presence')).length;
  let base: number;
  let reroll = REROLL_SKILL[kind] && has(profile, REROLL_SKILL[kind]!) ? REROLL_SKILL[kind] : undefined;
  let divingTackle: string[] | undefined;
  let shadowing: string[] | undefined;
  let armBar: string[] | undefined;
  switch (kind) {
    case 'dodge': {
      base = profile.ag;
      // Titchy opponents do not count as marking a player who dodges into their tackle zone
      const into = marking(ctx.at).filter((p) => !has(theirs(p), 'Titchy'));
      if (has(profile, 'Stunty')) { if (into.length) notes.push('Stunty: marking ignored'); } else add(-into.length, plural(into.length, 'opponent marking the square moved into'));
      // only one Prehensile Tail counts, however many mark the square left
      if (leavingWith('Prehensile Tail').length) add(-1, 'Prehensile Tail on the square left');
      if (has(profile, 'Two Heads')) add(1, 'Two Heads');
      if (has(profile, 'Titchy')) add(1, 'Titchy');
      if (ctx.breakTackle && has(profile, 'Break Tackle')) add(profile.st >= 5 ? 3 : profile.st === 4 ? 2 : 1, 'Break Tackle (once per turn)');
      if (reroll && leavingWith('Tackle').length) { notes.push('Tackle: no Dodge re-roll'); reroll = undefined; }
      if (leavingWith('Diving Tackle').length) divingTackle = names(leavingWith('Diving Tackle'));
      if (leavingWith('Shadowing').length) shadowing = names(leavingWith('Shadowing'));
      if (leavingWith('Arm Bar').length) armBar = names(leavingWith('Arm Bar'));
      if (!step) notes.push('move the player one square first: the dodge counts the square moved into');
      break;
    }
    case 'jump': case 'leap': {
      // Jump (over a Prone or Stunned player) or Leap (over any square): −1 per opponent marking the square left or
      // the square landed in, whichever is more; Leap reduces the negatives by 1, to −1 at best
      base = profile.ag;
      const left = ctx.from ? marking(ctx.from) : [];
      const n = Math.max(marking(ctx.at).length, left.length);
      const tail = left.some((p) => has(theirs(p), 'Prehensile Tail'));
      let m = -n - (tail ? 1 : 0);
      if (kind === 'leap' && m < -1) { m += 1; notes.push('Leap: 1 less'); }
      add(m, `${n} opponent${n === 1 ? '' : 's'} marking (the higher of the two squares)${tail ? ', Prehensile Tail' : ''}`);
      if (has(profile, 'Very Long Legs')) add(1, 'Very Long Legs');
      if (left.some((p) => has(theirs(p), 'Diving Tackle'))) divingTackle = names(left.filter((p) => has(theirs(p), 'Diving Tackle')));
      if (left.some((p) => has(theirs(p), 'Arm Bar'))) armBar = names(left.filter((p) => has(theirs(p), 'Arm Bar')));
      break;
    }
    case 'intercept':
      base = profile.ag;
      add(ctx.accurate === false ? -2 : -3, ctx.accurate === false ? 'Inaccurate pass' : 'Accurate pass');
      add(-marking(ctx.at).length, plural(marking(ctx.at).length, 'opponent marking'));
      if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      add(-disturbing(), plural(disturbing(), 'opponent with Disturbing Presence within 3 squares'));
      if (has(profile, 'Extra Arms')) add(1, 'Extra Arms');
      if (has(profile, 'Very Long Legs')) add(2, 'Very Long Legs');
      if (has(profile, 'Stunty')) add(-1, 'Stunty');
      break;
    case 'rush': base = 2; if (ctx.weather === 'Blizzard') add(-1, 'Blizzard'); break;
    case 'secure':
      // the FAQ: Secure the Ball is a pick-up roll, so Pouring Rain's −1 applies (and Big Hand ignores it)
      base = 2;
      if (ctx.weather === 'Pouring Rain') { if (has(profile, 'Big Hand')) notes.push('Big Hand: negative modifiers ignored'); else add(-1, 'Pouring Rain'); }
      break;
    case 'standup': base = 4; break;
    case 'pickup':
      base = profile.ag;
      if (has(profile, 'Big Hand')) { if (marking(ctx.at).length || ctx.weather === 'Pouring Rain') notes.push('Big Hand: negative modifiers ignored'); } else {
        add(-marking(ctx.at).length, plural(marking(ctx.at).length, 'opponent marking'));
        if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      }
      if (has(profile, 'Extra Arms')) add(1, 'Extra Arms');
      break;
    case 'catch':
      base = profile.ag;
      if (ctx.source === 'bounce' || ctx.source === 'throwin') add(-1, ctx.source === 'bounce' ? 'the ball bounced' : 'a throw-in');
      if (ctx.source === 'pass' && has(profile, 'Diving Catch')) add(1, 'Diving Catch (target square)');
      if (!has(profile, 'Nerves of Steel')) add(-marking(ctx.at).length, plural(marking(ctx.at).length, 'opponent marking'));
      if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      add(-disturbing(), plural(disturbing(), 'opponent with Disturbing Presence within 3 squares'));
      if (has(profile, 'Extra Arms')) add(1, 'Extra Arms');
      break;
    case 'pass':
      base = profile.pa ?? 7;
      if (ctx.band) {
        add(ctx.band.modifier, ctx.band.label);
        if (has(profile, 'Accurate') && ctx.band.modifier >= -1) add(1, 'Accurate');
        if (has(profile, 'Cannoneer') && ctx.band.modifier <= -2) add(1, 'Cannoneer');
      }
      if (!has(profile, 'Nerves of Steel')) add(-marking(ctx.at).length, plural(marking(ctx.at).length, 'opponent marking'));
      if (ctx.weather === 'Very Sunny') add(-1, 'Very Sunny');
      add(-disturbing(), plural(disturbing(), 'opponent with Disturbing Presence within 3 squares'));
      break;
  }
  // Big Hand ignores all negative modifiers on a pick-up, the coach's included
  if (ctx.extra && !((kind === 'pickup' || kind === 'secure') && has(profile, 'Big Hand') && ctx.extra < 0)) add(ctx.extra, 'your modifier');
  const need = Math.min(6, Math.max(2, base - mod));
  return {
    kind, need, base, mods, mod, chance: Math.round(((7 - need) / 6) * 100), reroll, band: ctx.band?.label,
    notes, divingTackle, shadowing, armBar,
  };
}
const plural = (n: number, what: string) => `${n} ${n === 1 ? what : what.replace('opponent', 'opponents')}`;

/**
 * Outcome of a test roll. Natural 1s fail and natural 6s pass. Passes (BB2025 with the FAQ): Fumbled on a
 * natural 1, a result below 1 after modifiers, or a PA of –; Accurate if the test passes; otherwise
 * Inaccurate (the ball scatters three times from the target). `labelOf` names opponents whose skills count.
 */
export function testOutcome(plan: TestPlan, roll: number, profile?: PitchProfile, labelOf: (id: string) => string = (id) => id): { ok: boolean; text: string } {
  const who = (ids: string[]) => ids.map(labelOf).join(' or ');
  if (plan.kind === 'pass') {
    if (profile?.pa == null) return { ok: false, text: 'Fumbled: this player has no Passing Ability. Turnover.' };
    if (roll === 1) return { ok: false, text: `Fumbled: ${has(profile, 'Safe Pass') ? 'Safe Pass: they keep the ball, no Turnover.' : 'the ball bounces from the thrower. Turnover.'}` };
    if (roll === 6 || roll >= plan.need) return { ok: true, text: 'Accurate: the ball lands in the target square.' };
    // Safe Pass only saves a natural 1
    if (roll + plan.mod < 1) return { ok: false, text: 'Fumbled (below 1 after modifiers): the ball bounces from the thrower. Turnover.' };
    return { ok: false, text: `Inaccurate: the ball scatters three times from the target square.${plan.reroll ? ` (${plan.reroll} gives a re-roll)` : ''}` };
  }
  if (plan.kind === 'intercept') {
    const ok = roll !== 1 && (roll === 6 || roll >= plan.need);
    return { ok, text: ok ? 'intercepted! They have the ball. Turnover.' : 'missed: the pass carries on.' };
  }
  const ok = roll !== 1 && (roll === 6 || roll >= plan.need);
  const extra: string[] = [];
  // judged on the real total: the target shown is kept within 2–6, the modified roll is not
  const fails = (by: number) => (plan.base != null ? roll + plan.mod - by < plan.base : roll - by < plan.need);
  if (ok && plan.divingTackle && roll !== 6 && fails(2)) {
    extra.push(`${who(plan.divingTackle)} may use Diving Tackle (placed Prone): −2 makes it ${plan.base != null ? `${roll + plan.mod - 2} against ${plan.base}` : roll - 2}, a fail`);
  }
  if (ok && plan.shadowing) extra.push(`${who(plan.shadowing)} may use Shadowing: on a 4+ they move into the square left`);
  if (!ok && plan.armBar) extra.push(`Arm Bar (${who(plan.armBar)}): +1 to the Armour or Injury roll`);
  if (!ok && roll === 1 && (plan.kind === 'jump' || plan.kind === 'leap')) extra.push('a natural 1: they fall over in the square they jumped from');
  const tail = extra.length ? ` ${extra.join('. ')}.` : '';
  return { ok, text: ok ? `success.${tail}` : `failed${plan.reroll ? ` (${plan.reroll} gives a re-roll)` : ''}.${tail}` };
}

// ---------------------------------------------------------------- armour, injury, casualty

export type InjuryTable = 'core' | 'sevens';
export type InjuryStep = 'stunned' | 'ko' | 'cas' | 'bh';

/** Injury roll result for the table the player uses. */
export function injuryResult(total: number, table: InjuryTable, victim: PitchProfile | undefined): { step: InjuryStep; label: string; sevens?: InjuryCode } {
  const stunty = has(victim, 'Stunty');
  const thick = has(victim, 'Thick Skull');
  if (table === 'sevens') {
    // Spike! Journal 22: 2–7 Stunned, 8–9 KO, 10 Badly Hurt, 11 Seriously Hurt, 12 Dead (Stunty: 9–10 Badly Hurt)
    if (total <= (stunty ? 6 : 7)) return { step: 'stunned', label: 'Stunned' };
    if (thick && total === (stunty ? 7 : 8)) return { step: 'stunned', label: 'Stunned (Thick Skull)' };
    if (total <= (stunty ? 8 : 9)) return { step: 'ko', label: 'Knocked-out' };
    if (total <= 10) return { step: 'cas', label: 'Badly Hurt', sevens: 'bh' };
    if (total === 11) return { step: 'cas', label: 'Seriously Hurt (misses the next game)', sevens: 'sh' };
    return { step: 'cas', label: 'Dead', sevens: 'dead' };
  }
  if (total <= (stunty ? 6 : 7)) return { step: 'stunned', label: 'Stunned' };
  if (thick && total === (stunty ? 7 : 8)) return { step: 'stunned', label: 'Stunned (Thick Skull)' };
  if (total <= (stunty ? 8 : 9)) return { step: 'ko', label: 'Knocked-out' };
  if (stunty && total === 9) return { step: 'bh', label: 'Badly Hurt (Stunty: no Casualty roll)' };
  return { step: 'cas', label: 'Casualty' };
}

/** BB2025 Casualty table (D16, +1 per Niggling Injury). A Lasting Injury also rolls a D6. */
export function casualtyResult(total: number, lastingD6?: number): { code: InjuryCode; label: string } {
  if (total <= 8) return { code: 'bh', label: 'Badly Hurt' };
  if (total <= 10) return { code: 'sh', label: 'Seriously Hurt (misses the next game)' };
  if (total <= 12) return { code: 'si', label: 'Serious Injury (Niggling Injury, misses the next game)' };
  if (total <= 14) {
    const d = lastingD6 ?? 1;
    const [code, label] = d <= 2 ? ['AV', 'Head Injury (−1 AV)'] : d === 3 ? ['MA', 'Smashed Knee (−1 MA)'] : d === 4 ? ['PA', 'Broken Arm (−1 PA)'] : d === 5 ? ['AG', 'Dislocated Hip (−1 AG)'] : ['ST', 'Broken Shoulder (−1 ST)'];
    return { code: `li-${code}` as InjuryCode, label: `Lasting Injury: ${label}, misses the next game` };
  }
  return { code: 'dead', label: 'Dead' };
}

export interface ArmourOptions {
  /** Attacker has Mighty Blow (block) or Dirty Player (foul): +1 to armour or injury, used where it helps. */
  plusOne?: boolean;
  /** Attacker has Claws: armour breaks on 8+ whatever the AV. */
  claws?: boolean;
  /** Foul assists or any other modifier to the armour roll. */
  mod?: number;
}

/** Whether the armour breaks, using Mighty Blow on armour only when that is what breaks it. */
export function armourCheck(dice: [number, number], av: number, victim: PitchProfile | undefined, o: ArmourOptions): { broken: boolean; total: number; usedPlusOne: boolean; text: string } {
  const ihs = has(victim, 'Iron Hard Skin');
  const mod = ihs ? 0 : o.mod ?? 0;
  const natural = dice[0] + dice[1];
  const raw = natural + mod;
  const plus = o.plusOne && !ihs ? 1 : 0;
  const expr = `${dice.join('+')}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''}`;
  if (raw >= av) return { broken: true, total: raw, usedPlusOne: false, text: `${expr} = ${raw} against ${av}+: broken.` };
  // Claws: a natural 8+ breaks armour whatever the Armour Value (modifiers do not count towards the 8)
  if (o.claws && !ihs && natural >= 8) return { broken: true, total: raw, usedPlusOne: false, text: `${expr} = ${raw} against ${av}+: a natural ${natural}, Claws break the armour.` };
  if (plus && raw + plus >= av) return { broken: true, total: raw + plus, usedPlusOne: true, text: `${expr}+1 = ${raw + 1} against ${av}+: broken (the +1 went on armour).` };
  return { broken: false, total: raw, usedPlusOne: false, text: `${expr} = ${raw} against ${av}+: holds.${ihs && (o.plusOne || o.claws || o.mod) ? ' (Iron Hard Skin: no modifiers.)' : ''}` };
}

// ---------------------------------------------------------------- blocks and fouls

export interface BlockPlan {
  /** Unmodified Strength (what Dauntless compares and raises). */
  attackerBase: number; defenderBase: number;
  /** The blocker's Strength modifiers (Horns, the ST box), applied after Dauntless. */
  attackerMods: number;
  attackerSt: number; defenderSt: number;
  offensive: string[]; defensive: string[];
  dice: 1 | 2 | 3;
  chooser: 'attacker' | 'defender';
  /** The attacker has Dauntless and is weaker: roll D6 + ST before the block. */
  dauntless: boolean;
  /** The defender has Foul Appearance: the attacker must roll 2+ first. */
  foulAppearance: boolean;
  /** Skills and modifiers counted, in plain English. */
  notes: string[];
}

export const blockDice = (a: number, d: number): { dice: 1 | 2 | 3; chooser: 'attacker' | 'defender' } =>
  ({ dice: a === d ? 1 : (a > 2 * d || d > 2 * a) ? 3 : 2, chooser: d > a ? 'defender' : 'attacker' });

/**
 * Assists for a block or a foul: a team-mate of `helperSide` marking `target`, standing, and not marked
 * by any opponent other than `target` (Guard ignores that, unless an opponent with Defensive marks the
 * helper during the other team's turn: `defensiveApplies`).
 */
function assistsFor(pieces: PitchPiece[], prof: (p: PitchPiece) => PitchProfile | undefined, helperSide: Side, target: PitchPiece, ignore: PitchPiece, defensiveApplies: boolean, foul = false) {
  return pieces.filter((h) => {
    if (h.side !== helperSide || h.id === ignore.id || !hasZone(h) || !adjacent(h as Sq, target as Sq)) return false;
    const others = markers(pieces, helperSide, h as Sq, [target.id]);
    if (!others.length) return true;
    // Guard works for Block Actions only, not fouls
    if (foul || !has(prof(h), 'Guard')) return false;
    return !(defensiveApplies && markers(pieces, helperSide, h as Sq).some((m) => has(prof(m), 'Defensive')));
  });
}

/**
 * Block dice: Strength plus assists. Horns adds +1 on a Blitz; Multiple Block and other effects go in
 * `extra`. Dauntless and Foul Appearance need a roll, which the pitch makes when the block is rolled.
 */
export function planBlock(pieces: PitchPiece[], attacker: PitchPiece, defender: PitchPiece, profiles: Record<string, PitchProfile | undefined>,
  extra: { attacker?: number; defender?: number; blitz?: boolean } = {}): BlockPlan {
  const prof = (p: PitchPiece) => (p.playerId ? profiles[profileKey(p)] : undefined);
  const notes: string[] = [];
  // Dauntless compares and raises the unmodified Strength; modifiers then apply as normal
  const aRaw = prof(attacker)?.st ?? 3;
  const dRaw = prof(defender)?.st ?? 3;
  let aMods = extra.attacker ?? 0;
  const dBase = dRaw + (extra.defender ?? 0);
  if (extra.attacker) notes.push(`${extra.attacker > 0 ? '+' : ''}${extra.attacker} ST to the blocker`);
  if (extra.defender) notes.push(`${extra.defender > 0 ? '+' : ''}${extra.defender} ST to the target`);
  if (extra.blitz && has(prof(attacker), 'Horns')) { aMods += 1; notes.push('Horns: +1 ST on a Blitz'); }
  const aBase = aRaw + aMods;
  const off = assistsFor(pieces, prof, attacker.side, defender, attacker, true);
  const def = assistsFor(pieces, prof, defender.side, attacker, defender, false);
  const a = aBase + off.length;
  const d = dBase + def.length;
  const dauntless = has(prof(attacker), 'Dauntless') && aRaw < dRaw;
  const foulAppearance = has(prof(defender), 'Foul Appearance');
  if (dauntless) notes.push(`Dauntless: roll D6 + ${aRaw}, more than ${dRaw} makes the blocker ST ${dRaw}${aMods ? ` (${dRaw + aMods} with modifiers)` : ''}`);
  if (extra.blitz && has(prof(attacker), 'Juggernaut')) notes.push('Juggernaut: Both Down counts as Push; the target cannot use Fend, Stand Firm or Wrestle');
  if (!extra.blitz && has(prof(attacker), 'Brawler')) notes.push('Brawler: may re-roll one Both Down');
  if (foulAppearance) notes.push('Foul Appearance: roll 2+ first or the block is wasted');
  return { attackerBase: aRaw, defenderBase: dRaw, attackerMods: aMods, attackerSt: a, defenderSt: d, offensive: off.map((p) => p.id), defensive: def.map((p) => p.id), ...blockDice(a, d), dauntless, foulAppearance, notes };
}

export interface FoulPlan { offensive: string[]; defensive: string[]; mod: number; dirtyPlayer: boolean; sneakyGit: boolean }

/** A foul: +1 to the Armour roll per offensive assist, −1 per defensive assist; Dirty Player adds +1 to armour or injury. */
export function planFoul(pieces: PitchPiece[], fouler: PitchPiece, victim: PitchPiece, profiles: Record<string, PitchProfile | undefined>): FoulPlan {
  const prof = (p: PitchPiece) => (p.playerId ? profiles[profileKey(p)] : undefined);
  const off = assistsFor(pieces, prof, fouler.side, victim, fouler, true, true);
  const def = assistsFor(pieces, prof, victim.side, fouler, victim, false, true);
  return { offensive: off.map((p) => p.id), defensive: def.map((p) => p.id), mod: off.length - def.length, dirtyPlayer: has(prof(fouler), 'Dirty Player'), sneakyGit: has(prof(fouler), 'Sneaky Git') };
}

/**
 * Each team's Line of Scrimmage: the column of squares at the front of the area it sets up in.
 * Sevens: the pitch is three six-square zones between one-square End Zones, so each line is six squares in
 * from its End Zone and No Man's Land, the six squares between them, belongs to neither team (NAF Sevens rules;
 * Spike! Journal 22). Eleven-a-side: the two lines meet at halfway.
 */
export function scrimmage(length: number): Record<Side, number> {
  if (length === 20) return { home: 6, away: 13 };
  return { home: length / 2 - 1, away: length / 2 };
}

/** Is this column in No Man's Land (Sevens only: between the two Lines of Scrimmage)? */
export const inNoMansLand = (length: number, x: number) => { const l = scrimmage(length); return x > l.home && x < l.away; };

// ---------------------------------------------------------------- pushes

export interface PushSquare { x: number; y: number; off: boolean }

/**
 * The three squares a player can be Pushed Back into: one square away from the player pushing them,
 * not adjacent to that player (BB2025 "Pushed Players"). Squares off the pitch are marked `off`.
 */
export function pushSquares(from: { x: number; y: number }, target: { x: number; y: number }, length: number, width: number): PushSquare[] {
  const dx = Math.sign(target.x - from.x), dy = Math.sign(target.y - from.y);
  const raw = dx && dy
    ? [[target.x + dx, target.y + dy], [target.x + dx, target.y], [target.x, target.y + dy]]
    : dx
      ? [[target.x + dx, target.y - 1], [target.x + dx, target.y], [target.x + dx, target.y + 1]]
      : [[target.x - 1, target.y + dy], [target.x, target.y + dy], [target.x + 1, target.y + dy]];
  return raw.map(([x, y]) => ({ x, y, off: x < 0 || y < 0 || x >= length || y >= width }));
}

export type PushChoice = { kind: 'squares'; squares: { x: number; y: number }[] } | { kind: 'crowd' } | { kind: 'chain'; squares: { x: number; y: number }[] } | { kind: 'none' };

/**
 * Where a pushed player can go: an unoccupied square if there is one; otherwise into the crowd if a push
 * square is off the pitch; otherwise into an occupied square, which pushes that player on (a Chain Push).
 * `blocked` squares hold a player who will not move (Stand Firm) and cannot be chain-pushed.
 */
export function pushChoice(squares: PushSquare[], occupied: (x: number, y: number) => boolean, blocked: (x: number, y: number) => boolean = () => false): PushChoice {
  const on = squares.filter((q) => !q.off);
  const free = on.filter((q) => !occupied(q.x, q.y)).map(({ x, y }) => ({ x, y }));
  if (free.length) return { kind: 'squares', squares: free };
  if (squares.some((q) => q.off)) return { kind: 'crowd' };
  const chain = on.filter((q) => !blocked(q.x, q.y)).map(({ x, y }) => ({ x, y }));
  return chain.length ? { kind: 'chain', squares: chain } : { kind: 'none' };
}

/** Unoccupied squares next to a player, on the pitch (Sidestep and Grab). */
export function freeAround(at: { x: number; y: number }, length: number, width: number, occupied: (x: number, y: number) => boolean) {
  const out: { x: number; y: number }[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const x = at.x + dx, y = at.y + dy;
    if ((dx || dy) && x >= 0 && y >= 0 && x < length && y < width && !occupied(x, y)) out.push({ x, y });
  }
  return out;
}

// ---------------------------------------------------------------- set-up

/** Problems with a team's set-up before a kick-off (the pitch does not stop you; it warns). */
export function setupProblems(pieces: PitchPiece[], side: Side, pitch: { length: number; width: number; wide: number }, playersOnPitch: number): string[] {
  const mine = pieces.filter((p) => p.side === side && p.dugout === null && p.x != null && p.y != null);
  const lines = scrimmage(pitch.length);
  const los = lines[side];
  const own = (p: PitchPiece) => (side === 'home' ? p.x! <= los : p.x! >= los);
  const out: string[] = [];
  if (mine.length > playersOnPitch) out.push(`${mine.length} players on the pitch (at most ${playersOnPitch}).`);
  const noMans = mine.filter((p) => p.x! > lines.home && p.x! < lines.away).length;
  if (noMans) out.push(`${noMans} in No Man's Land (nobody may set up there).`);
  const wrongHalf = mine.filter((p) => !own(p)).length - noMans;
  if (wrongHalf) out.push(`${wrongHalf} in the opponent's half.`);
  const onLos = mine.filter((p) => p.x === los && p.y! >= pitch.wide && p.y! < pitch.width - pitch.wide).length;
  const canField = Math.min(playersOnPitch, mine.length);
  if (onLos < Math.min(3, canField)) out.push(`only ${onLos} on the Line of Scrimmage (at least 3).`);
  const wideMax = playersOnPitch <= 7 ? 1 : 2;
  for (const [name, inZone] of [['top', (y: number) => y < pitch.wide], ['bottom', (y: number) => y >= pitch.width - pitch.wide]] as const) {
    const n = mine.filter((p) => inZone(p.y!)).length;
    if (n > wideMax) out.push(`${n} in the ${name} wide zone (at most ${wideMax}).`);
  }
  return out;
}

/** Turns per half: six in Sevens (Spike! Journal 22), eight otherwise. */
export const turnsPerHalf = (playersOnPitch: number) => (playersOnPitch <= 7 ? 6 : 8);

// ---------------------------------------------------------------- activation rolls and special actions

/** Traits that make a player roll when activated. Each returns the target and the modifier the roll gets. */
export type ActivationTrait = 'Bone Head' | 'Really Stupid' | 'Unchannelled Fury' | 'Animal Savagery' | 'Take Root';
export const ACTIVATION_TRAITS: ActivationTrait[] = ['Bone Head', 'Really Stupid', 'Unchannelled Fury', 'Animal Savagery', 'Take Root'];

export function activationTraits(p: PitchProfile | undefined): ActivationTrait[] {
  return ACTIVATION_TRAITS.filter((t) => has(p, t));
}

/**
 * The activation roll for one trait (BB2025): Bone Head and Take Root need 2+; Really Stupid 4+ (+2 with an
 * adjacent Standing, non-Distracted team-mate without Really Stupid); Unchannelled Fury and Animal Savagery
 * 4+ (+2 when a Block or Blitz was declared).
 */
export function activationPlan(trait: ActivationTrait, pieces: PitchPiece[], who: PitchPiece, profiles: Record<string, PitchProfile | undefined>, blockDeclared: boolean): { need: number; bonus: number; why: string } {
  if (trait === 'Bone Head' || trait === 'Take Root') return { need: 2, bonus: 0, why: '' };
  if (trait === 'Really Stupid') {
    const helper = pieces.some((p) => p.side === who.side && p.id !== who.id && hasZone(p) && adjacent(p as Sq, who as Sq) && !has(p.playerId ? profiles[profileKey(p)] : undefined, 'Really Stupid'));
    return { need: 4, bonus: helper ? 2 : 0, why: helper ? '+2: a clear-headed team-mate next to them' : '' };
  }
  return { need: 4, bonus: blockDeclared ? 2 : 0, why: blockDeclared ? '+2: Block or Blitz declared' : '' };
}

/** Special actions from skills that the pitch rolls. */
export type SpecialKind = 'stab' | 'chainsaw' | 'vomit' | 'fire' | 'gaze';
export const SPECIAL_SKILL: Record<SpecialKind, string> = { stab: 'Stab', chainsaw: 'Chainsaw', vomit: 'Projectile Vomit', fire: 'Breathe Fire', gaze: 'Hypnotic Gaze' };
export const SPECIAL_LABEL: Record<SpecialKind, string> = { stab: 'Stab', chainsaw: 'Chainsaw Attack', vomit: 'Projectile Vomit', fire: 'Breathe Fire', gaze: 'Hypnotic Gaze' };

export function specialsFor(p: PitchProfile | undefined): SpecialKind[] {
  return (Object.keys(SPECIAL_SKILL) as SpecialKind[]).filter((k) => has(p, SPECIAL_SKILL[k]));
}

/** Loner (X+): the roll needed to use a team re-roll, or null. */
export function lonerTarget(p: PitchProfile | undefined): number | null {
  const s = p?.skills.find((x) => x === 'Loner' || x.startsWith('Loner ('));
  if (!s) return null;
  const m = /(\d)\+?/.exec(s);
  return m ? Number(m[1]) : 4;
}

/** Skills the pitch applies by itself, and how. Shown on the pitch so coaches know what is counted. */
export const SKILLS_APPLIED: { skill: string; how: string }[] = [
  { skill: 'Accurate / Cannoneer', how: '+1 to Quick and Short / Long and Long Bomb passes' },
  { skill: 'Animal Savagery / Unchannelled Fury', how: 'activation roll 4+ (+2 when you tick Block or Blitz); Animal Savagery lashes out at a team-mate on a fail' },
  { skill: 'Arm Bar', how: 'pointed out when a dodge, jump or leap away from the player fails' },
  { skill: 'Big Hand', how: 'pick-ups ignore every negative modifier' },
  { skill: 'Bone Head / Really Stupid / Take Root', how: 'activation roll; a fail makes the player Distracted (Take Root: Rooted)' },
  { skill: 'Block / Wrestle', how: 'on a Both Down, a player with Block stays up; Wrestle (a separate button) puts both players Prone with no Armour rolls' },
  { skill: 'Brawler', how: 're-roll one Both Down on a block (not a Blitz)' },
  { skill: 'Break Tackle', how: '+1/+2/+3 to a dodge by Strength, when you tick it (once per turn)' },
  { skill: 'Breathe Fire / Projectile Vomit / Stab', how: 'special actions, rolled for you' },
  { skill: 'Chainsaw', how: 'Chainsaw Attack (kick-back on a 1), +3 on a foul when ticked, and +3 to armour whenever the chainsaw player goes down' },
  { skill: 'Claws', how: 'a natural 8+ breaks armour (ticked for the player they just blocked, or knocked down on a Player Down or Both Down)' },
  { skill: 'Dauntless', how: 'rolled before a block against a stronger player' },
  { skill: 'Decay', how: '+1 to Casualty rolls against the player' },
  { skill: 'Defensive', how: 'stops Guard on the blockers it marks' },
  { skill: 'Dirty Player / Sneaky Git', how: '+1 on a foul / not sent off for an armour double that does not break' },
  { skill: 'Disturbing Presence', how: '−1 to passes, catches and interceptions within 3 squares' },
  { skill: 'Diving Catch', how: '+1 to catch a pass in the target square' },
  { skill: 'Diving Tackle / Shadowing', how: 'pointed out after a dodge, jump or leap that left the player\'s square (only one may be used)' },
  { skill: 'Dodge / Sure Feet / Sure Hands / Catch / Pass', how: 'the re-roll button after a fail (Dodge and Sure Feet once per turn); Dodge turns a Stumble into a Push' },
  { skill: 'Extra Arms', how: '+1 to pick-ups, catches and interceptions' },
  { skill: 'Fend', how: 'the blocker cannot follow up' },
  { skill: 'Foul Appearance', how: 'the blocker rolls 2+ first' },
  { skill: 'Frenzy', how: 'follows up by itself, and is told to block again if the target is still standing' },
  { skill: 'Grab', how: 'on a Block (not a Blitz), push the target to any free square next to them; stops Sidestep' },
  { skill: 'Guard', how: 'assists on blocks while marked (not on fouls)' },
  { skill: 'Horns', how: '+1 ST on a block when you tick Blitz' },
  { skill: 'Hypnotic Gaze', how: '3+ makes an adjacent opponent Distracted' },
  { skill: 'Iron Hard Skin', how: 'no modifiers to Armour rolls (Mighty Blow can still go on injury)' },
  { skill: 'Juggernaut', how: 'on a Blitz: Both Down can be a Push, and the target cannot use Fend, Stand Firm or Wrestle' },
  { skill: 'Leap', how: 'a jump over any square, its negative modifiers 1 less (to −1 at best)' },
  { skill: 'Loner', how: 'rolled when the player uses a team re-roll; a fail loses the re-roll' },
  { skill: 'Mighty Blow', how: '+1 to armour, or injury if armour broke anyway (ticked for the player they just blocked)' },
  { skill: 'Nerves of Steel', how: 'passes and catches ignore marking' },
  { skill: 'Prehensile Tail', how: '−1 to dodges, jumps and leaps out of its tackle zone (only one counts)' },
  { skill: 'Pro', how: '3+ to re-roll one die (once per turn); no other re-roll after' },
  { skill: 'Regeneration', how: 'rolled before the Casualty roll: 4+ sends the player to Reserves' },
  { skill: 'Safe Pass', how: 'a natural 1 keeps the ball' },
  { skill: 'Sidestep', how: 'when pushed, its coach picks any free square next to it' },
  { skill: 'Stand Firm', how: 'not pushed, including in a chain push (a POW still knocks the player down)' },
  { skill: 'Stunty', how: 'dodges ignore marking; −1 to interceptions; the Stunty injury table' },
  { skill: 'Tackle', how: 'no Dodge re-roll when leaving its tackle zone' },
  { skill: 'Thick Skull', how: 'the injury table' },
  { skill: 'Titchy', how: '+1 to dodges; does not mark players dodging into its tackle zone' },
  { skill: 'Two Heads', how: '+1 to dodges' },
  { skill: 'Veteran (Sevens)', how: 'one re-roll per game on a failed pick-up, catch, pass or own block' },
  { skill: 'Very Long Legs', how: '+1 to jumps and leaps, +2 to interceptions' },
];
