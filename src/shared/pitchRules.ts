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
}

export interface PitchPiece { id: string; side: Side; x: number | null; y: number | null; status: string; dugout: string | null; playerId: string | null }

/** Profiles are keyed by side and player id: player ids are only unique within a team. */
export const profileKey = (p: { side: Side; playerId: string | null }) => `${p.side}:${p.playerId}`;

export const has = (p: PitchProfile | undefined, skill: string) => !!p?.skills.some((s) => s === skill || s.startsWith(`${skill} (`));

export type Weather = 'Sweltering Heat' | 'Very Sunny' | 'Perfect Conditions' | 'Pouring Rain' | 'Blizzard';

export const ADJ: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const standingOnPitch = (p: PitchPiece) => p.dugout === null && p.x != null && p.y != null && p.status === 'standing';
const adjacent = (a: Sq, b: Sq) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1;

/** Standing opponents of `side` marking (adjacent to) the square. */
export function markers(pieces: PitchPiece[], side: Side, at: Sq, except: string[] = []): PitchPiece[] {
  return pieces.filter((p) => p.side !== side && standingOnPitch(p) && !except.includes(p.id) && adjacent(p as Sq, at));
}

export type TestKind = 'dodge' | 'rush' | 'pickup' | 'secure' | 'catch' | 'pass' | 'standup' | 'jump';

export const TEST_LABEL: Record<TestKind, string> = {
  dodge: 'Dodge', rush: 'Rush', pickup: 'Pick up', secure: 'Secure the ball', catch: 'Catch', pass: 'Pass', standup: 'Stand up', jump: 'Jump',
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
  const disturbing = () => ctx.pieces.filter((p) => p.side !== ctx.side && p.dugout === null && p.x != null && p.y != null
    && Math.max(Math.abs(p.x - ctx.at.x), Math.abs(p.y - ctx.at.y)) <= 3 && has(theirs(p), 'Disturbing Presence')).length;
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
      add(-leavingWith('Prehensile Tail').length, plural(leavingWith('Prehensile Tail').length, 'opponent with Prehensile Tail marking the square left'));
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
    case 'jump': {
      base = profile.ag;
      const n = Math.max(marking(ctx.at).length, ctx.from ? marking(ctx.from).length : 0);
      let m = -n;
      const tails = ctx.from ? marking(ctx.from).filter((p) => has(theirs(p), 'Prehensile Tail')).length : 0;
      m -= tails;
      if (has(profile, 'Very Long Legs') && m <= -2) { m += 1; notes.push('Very Long Legs: 1 less'); }
      add(m, `${n} opponent${n === 1 ? '' : 's'} marking (the higher of the two squares)${tails ? `, ${tails} with Prehensile Tail` : ''}`);
      if (ctx.from) {
        const left = marking(ctx.from);
        if (left.some((p) => has(theirs(p), 'Diving Tackle'))) divingTackle = names(left.filter((p) => has(theirs(p), 'Diving Tackle')));
      }
      break;
    }
    case 'rush': base = 2; if (ctx.weather === 'Blizzard') add(-1, 'Blizzard'); break;
    case 'secure': base = 2; break;
    case 'standup': base = 4; break;
    case 'pickup':
      base = profile.ag;
      if (has(profile, 'Big Hand')) { if (marking(ctx.at).length || ctx.weather === 'Pouring Rain') notes.push('Big Hand: marking and rain ignored'); } else {
        add(-marking(ctx.at).length, plural(marking(ctx.at).length, 'opponent marking'));
        if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      }
      if (has(profile, 'Extra Arms')) add(1, 'Extra Arms');
      break;
    case 'catch':
      base = profile.ag;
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
  if (ctx.extra) add(ctx.extra, 'your modifier');
  const need = Math.min(6, Math.max(2, base - mod));
  return {
    kind, need, mods, mod, chance: Math.round(((7 - need) / 6) * 100), reroll, band: ctx.band?.label,
    notes, divingTackle, shadowing, armBar,
  };
}
const plural = (n: number, what: string) => `${n} ${n === 1 ? what : what.replace('opponent', 'opponents')}`;

/**
 * Outcome of a test roll. Natural 1s fail and natural 6s pass. Passes: a natural 1 (or a PA of –) is
 * Fumbled; a pass is Accurate if the test passes, Inaccurate if it fails, and Wildly Inaccurate if the
 * roll is 1 or less after modifiers. `labelOf` names the opponents whose skills are mentioned.
 */
export function testOutcome(plan: TestPlan, roll: number, profile?: PitchProfile, labelOf: (id: string) => string = (id) => id): { ok: boolean; text: string } {
  const who = (ids: string[]) => ids.map(labelOf).join(' or ');
  if (plan.kind === 'pass') {
    if (profile?.pa == null) return { ok: false, text: `Fumbled: this player has no Passing Ability.${has(profile, 'Safe Pass') ? ' Safe Pass: they keep the ball, no Turnover.' : ' Turnover.'}` };
    if (roll === 1) return { ok: false, text: `Fumbled: ${has(profile, 'Safe Pass') ? 'Safe Pass: they keep the ball, no Turnover.' : 'the ball bounces from the thrower. Turnover.'}` };
    if (roll === 6 || roll >= plan.need) return { ok: true, text: 'Accurate: the ball lands in the target square.' };
    return roll + plan.mod <= 1
      ? { ok: false, text: 'Wildly Inaccurate: the ball deviates from the thrower (D8 direction, D6 squares).' }
      : { ok: false, text: 'Inaccurate: the ball scatters three times from the target square.' };
  }
  const ok = roll !== 1 && (roll === 6 || roll >= plan.need);
  const extra: string[] = [];
  if (ok && plan.divingTackle && roll !== 6 && roll - 2 < plan.need) extra.push(`${who(plan.divingTackle)} may use Diving Tackle (placed Prone): −2 makes it ${roll - 2}, a fail`);
  if (ok && plan.shadowing) extra.push(`${who(plan.shadowing)} may use Shadowing: on a 4+ they move into the square left`);
  if (!ok && plan.armBar) extra.push(`Arm Bar (${who(plan.armBar)}): +1 to the Armour or Injury roll`);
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
  const raw = dice[0] + dice[1] + mod;
  const target = o.claws && !ihs ? Math.min(av, 8) : av;
  const plus = o.plusOne && !ihs ? 1 : 0;
  if (raw >= target) return { broken: true, total: raw, usedPlusOne: false, text: `${dice.join('+')}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''} = ${raw} against ${target}+: broken.` };
  if (plus && raw + plus >= target) return { broken: true, total: raw + plus, usedPlusOne: true, text: `${dice.join('+')}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''}+1 = ${raw + 1} against ${target}+: broken (the +1 went on armour).` };
  return { broken: false, total: raw, usedPlusOne: false, text: `${dice.join('+')}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''} = ${raw} against ${target}+: holds.${ihs && (o.plusOne || o.claws || o.mod) ? ' (Iron Hard Skin: no modifiers.)' : ''}` };
}

// ---------------------------------------------------------------- blocks and fouls

export interface BlockPlan {
  /** Strength after skills and modifiers, before assists (what Dauntless compares). */
  attackerBase: number; defenderBase: number;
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
function assistsFor(pieces: PitchPiece[], prof: (p: PitchPiece) => PitchProfile | undefined, helperSide: Side, target: PitchPiece, ignore: PitchPiece, defensiveApplies: boolean) {
  return pieces.filter((h) => {
    if (h.side !== helperSide || h.id === ignore.id || !standingOnPitch(h) || !adjacent(h as Sq, target as Sq)) return false;
    const others = markers(pieces, helperSide, h as Sq, [target.id]);
    if (!others.length) return true;
    if (!has(prof(h), 'Guard')) return false;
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
  let aBase = (prof(attacker)?.st ?? 3) + (extra.attacker ?? 0);
  const dBase = (prof(defender)?.st ?? 3) + (extra.defender ?? 0);
  if (extra.attacker) notes.push(`${extra.attacker > 0 ? '+' : ''}${extra.attacker} ST to the blocker`);
  if (extra.defender) notes.push(`${extra.defender > 0 ? '+' : ''}${extra.defender} ST to the target`);
  if (extra.blitz && has(prof(attacker), 'Horns')) { aBase += 1; notes.push('Horns: +1 ST on a Blitz'); }
  const off = assistsFor(pieces, prof, attacker.side, defender, attacker, true);
  const def = assistsFor(pieces, prof, defender.side, attacker, defender, false);
  const a = aBase + off.length;
  const d = dBase + def.length;
  const dauntless = has(prof(attacker), 'Dauntless') && aBase < dBase;
  const foulAppearance = has(prof(defender), 'Foul Appearance');
  if (dauntless) notes.push(`Dauntless: roll D6 + ${aBase}, more than ${dBase} makes the blocker ST ${dBase}`);
  if (foulAppearance) notes.push('Foul Appearance: roll 2+ first or the block is wasted');
  return { attackerBase: aBase, defenderBase: dBase, attackerSt: a, defenderSt: d, offensive: off.map((p) => p.id), defensive: def.map((p) => p.id), ...blockDice(a, d), dauntless, foulAppearance, notes };
}

export interface FoulPlan { offensive: string[]; defensive: string[]; mod: number; dirtyPlayer: boolean; sneakyGit: boolean }

/** A foul: +1 to the Armour roll per offensive assist, −1 per defensive assist; Dirty Player adds +1 to armour or injury. */
export function planFoul(pieces: PitchPiece[], fouler: PitchPiece, victim: PitchPiece, profiles: Record<string, PitchProfile | undefined>): FoulPlan {
  const prof = (p: PitchPiece) => (p.playerId ? profiles[profileKey(p)] : undefined);
  const off = assistsFor(pieces, prof, fouler.side, victim, fouler, true);
  const def = assistsFor(pieces, prof, victim.side, fouler, victim, false);
  return { offensive: off.map((p) => p.id), defensive: def.map((p) => p.id), mod: off.length - def.length, dirtyPlayer: has(prof(fouler), 'Dirty Player'), sneakyGit: has(prof(fouler), 'Sneaky Git') };
}

// ---------------------------------------------------------------- set-up

/** Problems with a team's set-up before a kick-off (the pitch does not stop you; it warns). */
export function setupProblems(pieces: PitchPiece[], side: Side, pitch: { length: number; width: number; wide: number }, playersOnPitch: number): string[] {
  const mine = pieces.filter((p) => p.side === side && p.dugout === null && p.x != null && p.y != null);
  const half = pitch.length / 2;
  const own = (p: PitchPiece) => (side === 'home' ? p.x! < half : p.x! >= half);
  const los = side === 'home' ? half - 1 : half;
  const out: string[] = [];
  if (mine.length > playersOnPitch) out.push(`${mine.length} players on the pitch (at most ${playersOnPitch}).`);
  const wrongHalf = mine.filter((p) => !own(p)).length;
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

export const turnsPerHalf = (length: number) => (length <= 20 ? 6 : 8);

/** Skills the pitch applies by itself, and how. Shown on the pitch so coaches know what is counted. */
export const SKILLS_APPLIED: { skill: string; how: string }[] = [
  { skill: 'Accurate / Cannoneer', how: '+1 to Quick and Short / Long and Long Bomb passes' },
  { skill: 'Arm Bar', how: 'pointed out when a dodge or jump away from the player fails' },
  { skill: 'Big Hand', how: 'pick-ups ignore marking and Pouring Rain' },
  { skill: 'Break Tackle', how: '+1/+2/+3 to a dodge by Strength, when you tick it (once per turn)' },
  { skill: 'Claws', how: 'armour breaks on 8+ (ticked for the player they just blocked)' },
  { skill: 'Dauntless', how: 'rolled before a block against a stronger player' },
  { skill: 'Decay', how: '+1 to Casualty rolls against the player' },
  { skill: 'Defensive', how: 'stops Guard on the blockers it marks' },
  { skill: 'Dirty Player / Sneaky Git', how: '+1 on a foul / not sent off for an armour double that does not break' },
  { skill: 'Disturbing Presence', how: '−1 to passes and catches within 3 squares' },
  { skill: 'Diving Tackle / Shadowing', how: 'pointed out after a dodge that left the player\'s square' },
  { skill: 'Dodge / Sure Feet / Sure Hands / Catch / Pass', how: 'pointed out as a re-roll after a fail' },
  { skill: 'Extra Arms', how: '+1 to pick-ups and catches' },
  { skill: 'Foul Appearance', how: 'the blocker rolls 2+ first' },
  { skill: 'Guard', how: 'assists while marked' },
  { skill: 'Horns', how: '+1 ST on a block when you tick Blitz' },
  { skill: 'Iron Hard Skin', how: 'no modifiers to Armour rolls (Mighty Blow can still go on injury)' },
  { skill: 'Mighty Blow', how: '+1 to armour, or injury if armour broke anyway (ticked for the player they just blocked)' },
  { skill: 'Nerves of Steel', how: 'passes and catches ignore marking' },
  { skill: 'Prehensile Tail', how: '−1 to dodges and jumps out of its tackle zone' },
  { skill: 'Regeneration', how: '4+ after a Casualty sends the player to Reserves' },
  { skill: 'Safe Pass', how: 'a fumble keeps the ball' },
  { skill: 'Stunty', how: 'dodges ignore marking; the Stunty injury table' },
  { skill: 'Tackle', how: 'no Dodge re-roll when leaving its tackle zone' },
  { skill: 'Thick Skull', how: 'the injury table' },
  { skill: 'Titchy', how: '+1 to dodges; does not mark players dodging into its tackle zone' },
  { skill: 'Two Heads', how: '+1 to dodges' },
  { skill: 'Very Long Legs', how: 'jumps: negative modifiers reduced by 1 (to −1 at best)' },
];
