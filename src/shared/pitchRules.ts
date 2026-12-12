/**
 * Rules-aware rolls for the virtual pitch: target numbers for Agility, Passing and Rush tests,
 * the Armour, Injury and Casualty sequence, Block dice with assists and the set-up check.
 *
 * Sources: BB2025 rulebook (Move Actions, Block Actions, Armour and Injuries, Apothecaries) and
 * Spike! Journal 22 for the Sevens injury table. Skills are only counted where the pitch can know
 * them from the roster (re-roll skills are pointed out; Mighty Blow, Claws, Thick Skull, Stunty,
 * Iron Hard Skin, Nerves of Steel, Accurate and Guard are applied). Everything else is left to the coaches.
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
}

/**
 * Target number for a test. `extra` is a free modifier from the coach (e.g. +1 for a skill the
 * pitch does not know, −1 for a deflected ball). `band` is the pass band's modifier and label.
 */
export function planTest(kind: TestKind, profile: PitchProfile, ctx: {
  pieces: PitchPiece[]; side: Side; at: Sq; weather?: Weather | null; extra?: number; band?: { label: string; modifier: number }; from?: Sq;
}): TestPlan {
  const mods: string[] = [];
  let mod = 0;
  const add = (n: number, why: string) => { if (n) { mod += n; mods.push(`${n > 0 ? '+' : '−'}${Math.abs(n)}: ${why}`); } };
  const marking = (sq: Sq) => markers(ctx.pieces, ctx.side, sq).length;
  let base: number;
  switch (kind) {
    case 'dodge': base = profile.ag; add(-marking(ctx.at), plural(marking(ctx.at), 'opponent marking the square')); break;
    case 'jump': {
      base = profile.ag;
      const n = Math.max(marking(ctx.at), ctx.from ? marking(ctx.from) : 0);
      add(-n, `${n} opponent${n === 1 ? '' : 's'} marking (the higher of the two squares)`);
      break;
    }
    case 'rush': base = 2; if (ctx.weather === 'Blizzard') add(-1, 'Blizzard'); break;
    case 'secure': base = 2; break;
    case 'standup': base = 4; break;
    case 'pickup':
      base = profile.ag;
      add(-marking(ctx.at), plural(marking(ctx.at), 'opponent marking'));
      if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      break;
    case 'catch':
      base = profile.ag;
      if (!has(profile, 'Nerves of Steel')) add(-marking(ctx.at), plural(marking(ctx.at), 'opponent marking'));
      if (ctx.weather === 'Pouring Rain') add(-1, 'Pouring Rain');
      break;
    case 'pass':
      base = profile.pa ?? 7;
      if (ctx.band) {
        add(ctx.band.modifier, ctx.band.label);
        if (has(profile, 'Accurate') && ctx.band.modifier >= -1) add(1, 'Accurate');
      }
      if (!has(profile, 'Nerves of Steel')) add(-marking(ctx.at), plural(marking(ctx.at), 'opponent marking'));
      if (ctx.weather === 'Very Sunny') add(-1, 'Very Sunny');
      break;
  }
  if (ctx.extra) add(ctx.extra, 'your modifier');
  const need = Math.min(6, Math.max(2, base - mod));
  const skill = REROLL_SKILL[kind];
  return {
    kind, need, mods, mod, chance: Math.round(((7 - need) / 6) * 100), reroll: skill && has(profile, skill) ? skill : undefined,
    band: ctx.band?.label,
  };
}
const plural = (n: number, what: string) => `${n} ${n === 1 ? what : what.replace('opponent', 'opponents')}`;

/**
 * Outcome of a test roll. Natural 1s fail and natural 6s pass. Passes: a natural 1 (or a PA of –) is
 * Fumbled; a pass is Accurate if the test passes, Inaccurate if it fails, and Wildly Inaccurate if the
 * roll is 1 or less after modifiers.
 */
export function testOutcome(plan: TestPlan, roll: number, profile?: PitchProfile): { ok: boolean; text: string } {
  if (plan.kind === 'pass') {
    if (profile?.pa == null) return { ok: false, text: 'Fumbled: this player has no Passing Ability. Turnover.' };
    if (roll === 1) return { ok: false, text: 'Fumbled: the ball bounces from the thrower. Turnover.' };
    if (roll === 6 || roll >= plan.need) return { ok: true, text: 'Accurate: the ball lands in the target square.' };
    return roll + plan.mod <= 1
      ? { ok: false, text: 'Wildly Inaccurate: the ball deviates from the thrower (D8 direction, D6 squares).' }
      : { ok: false, text: 'Inaccurate: the ball scatters three times from the target square.' };
  }
  const ok = roll !== 1 && (roll === 6 || roll >= plan.need);
  return { ok, text: ok ? 'success.' : `failed${plan.reroll ? ` (${plan.reroll} gives a re-roll)` : ''}.` };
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

// ---------------------------------------------------------------- blocks

export interface BlockPlan {
  attackerSt: number; defenderSt: number;
  offensive: string[]; defensive: string[];
  dice: 1 | 2 | 3;
  chooser: 'attacker' | 'defender';
}

/**
 * Block dice: Strength plus assists. An assist is a team-mate marking the other player who is not
 * marked by any other opponent (Guard ignores that). Skills like Dauntless or Horns are not counted.
 */
export function planBlock(pieces: PitchPiece[], attacker: PitchPiece, defender: PitchPiece, profiles: Record<string, PitchProfile | undefined>, extra: { attacker?: number; defender?: number } = {}): BlockPlan {
  const prof = (p: PitchPiece) => (p.playerId ? profiles[profileKey(p)] : undefined);
  const assists = (helperSide: Side, target: PitchPiece, ignore: PitchPiece) =>
    pieces.filter((h) => h.side === helperSide && h.id !== ignore.id && standingOnPitch(h) && adjacent(h as Sq, target as Sq)
      && (has(prof(h), 'Guard') || markers(pieces, helperSide, h as Sq, [target.id]).length === 0));
  const off = assists(attacker.side, defender, attacker);
  const def = assists(defender.side, attacker, defender);
  const a = (prof(attacker)?.st ?? 3) + off.length + (extra.attacker ?? 0);
  const d = (prof(defender)?.st ?? 3) + def.length + (extra.defender ?? 0);
  const dice: 1 | 2 | 3 = a === d ? 1 : (a > 2 * d || d > 2 * a) ? 3 : 2;
  return { attackerSt: a, defenderSt: d, offensive: off.map((p) => p.id), defensive: def.map((p) => p.id), dice, chooser: d > a ? 'defender' : 'attacker' };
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
