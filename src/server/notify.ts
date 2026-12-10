/**
 * League emails: who gets told what, and when. Each coach chooses the kinds they want on their
 * Account page; nothing is sent to coaches without an email address or when email is not set up.
 */
import type { DB } from './db.ts';
import type { Mailer } from './mail.ts';
import { DEFAULT_EMAIL_PREFS, type EmailKind } from '../shared/config.ts';

interface CoachMail { id: number; name: string; email: string | null; email_prefs: string | null; is_admin: number }
interface TeamInfo { id: number; name: string; coach_id: number }
interface MatchInfo { id: number; competition_id: number | null; round: number | null; home_team_id: number; away_team_id: number; status: string; submitted_by: number | null; outcome: string | null }

export interface NotifierDeps {
  db: DB;
  mailer: Mailer | null;
  /** The site's address for links (SITE_URL, or the address the last visitor used). */
  siteUrl: () => string | null;
  /** How many level-ups / Sevens advancements a team has waiting. */
  pending: (teamId: number) => number;
  /** Play-by date of a competition round (YYYY-MM-DD), if one is set. */
  roundDeadline: (competitionId: number, round: number | null) => string | null;
  log?: (s: string) => void;
}

export function prefsOf(row: { email_prefs: string | null }): Record<EmailKind, boolean> {
  let saved: Partial<Record<EmailKind, boolean>> = {};
  try { saved = row.email_prefs ? JSON.parse(row.email_prefs) : {}; } catch { /* keep defaults */ }
  return { ...DEFAULT_EMAIL_PREFS, ...saved };
}

export function createNotifier(d: NotifierDeps) {
  const { db } = d;
  const log = d.log ?? ((s: string) => console.error(s));
  let lastError: { at: string; message: string } | null = null;
  let sent = 0;

  const coach = (id: number) => db.prepare('SELECT id, name, email, email_prefs, is_admin FROM coaches WHERE id = ?').get(id) as CoachMail | undefined;
  const team = (id: number) => db.prepare('SELECT id, name, coach_id FROM teams WHERE id = ?').get(id) as TeamInfo | undefined;
  const match = (id: number) => db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchInfo | undefined;
  const comp = (id: number) => db.prepare('SELECT id, name, format FROM competitions WHERE id = ?').get(id) as { id: number; name: string; format: string } | undefined;
  const link = (path: string) => { const base = d.siteUrl(); return base ? `${base.replace(/\/$/, '')}${path}` : null; };
  const footer = (path: string) => {
    const l = link(path);
    return `${l ? `\nOpen it: ${l}\n` : ''}\n—\nYou get this because of your email settings on the league site${link('/admin') ? ` (${link('/admin')})` : ''}.`;
  };
  const dateText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

  /** Sends now (the send itself finishes in the background). */
  function send(to: CoachMail | undefined, kind: EmailKind | 'always', subject: string, text: string, attachments?: { filename: string; path: string }[]) {
    if (!d.mailer || !to?.email) return false;
    if (kind !== 'always' && !prefsOf(to)[kind]) return false;
    if (kind === 'backups' && !to.is_admin) return false;
    d.mailer.send({ to: to.email, subject, text: `Hi ${to.name},\n\n${text}`, attachments })
      .then(() => { sent++; })
      .catch((e: Error) => { lastError = { at: new Date().toISOString(), message: e.message }; log(`Email to ${to.email} failed: ${e.message}`); });
    return true;
  }

  const scoreLine = (m: MatchInfo, score?: [number, number]) => {
    const h = team(m.home_team_id)!.name;
    const a = team(m.away_team_id)!.name;
    return score ? `${h} ${score[0]}–${score[1]} ${a}` : `${h} vs ${a}`;
  };
  const where = (m: MatchInfo) => {
    if (!m.competition_id) return 'friendly';
    const c = comp(m.competition_id);
    return c ? `${c.name}${m.round ? `, round ${m.round}` : ''}` : 'match';
  };
  const coachesOf = (m: MatchInfo) => [...new Set([team(m.home_team_id)!.coach_id, team(m.away_team_id)!.coach_id])];

  return {
    status: () => ({ enabled: !!d.mailer, describe: d.mailer?.describe ?? null, sent, lastError }),

    test(coachId: number) {
      const c = coach(coachId);
      if (!d.mailer) return 'Email is not set up on this server.';
      if (!c?.email) return 'Add your email address first.';
      send(c, 'always', 'Test email from the league site', `This is a test. If you can read it, email from the league site works.\n${footer('/')}`);
      return null;
    },

    resultSubmitted(matchId: number, byCoachId: number, score: [number, number]) {
      const m = match(matchId)!;
      for (const id of coachesOf(m).filter((x) => x !== byCoachId)) {
        send(coach(id), 'results', `Confirm the result: ${scoreLine(m, score)}`,
          `${coach(byCoachId)?.name ?? 'Your opponent'} entered the result of your ${where(m)} game:\n\n  ${scoreLine(m, score)}\n\n` +
          `Nothing changes on the rosters until you confirm it. If something is wrong, reject it and it can be entered again.\n${footer(`/matches/${m.id}`)}`);
      }
    },

    resultConfirmed(matchId: number, byCoachId: number) {
      const m = match(matchId)!;
      const o = JSON.parse(m.outcome!) as { score: [number, number]; summary: { home: string[]; away: string[] } };
      for (const side of ['home', 'away'] as const) {
        const t = team(side === 'home' ? m.home_team_id : m.away_team_id)!;
        if (t.coach_id === byCoachId) continue;
        const waiting = d.pending(t.id);
        send(coach(t.coach_id), 'results', `Result confirmed: ${scoreLine(m, o.score)}`,
          `The result of your ${where(m)} game is final:\n\n  ${scoreLine(m, o.score)}\n\nWhat it meant for ${t.name}:\n${o.summary[side].map((l) => `  • ${l}`).join('\n')}\n` +
          (waiting ? `\n${t.name} has ${waiting} level-up${waiting > 1 ? 's' : ''} waiting.\n` : '') + footer(`/teams/${t.id}`));
      }
    },

    resultRejected(matchId: number, byCoachId: number, submittedBy: number | null) {
      const m = match(matchId)!;
      if (!submittedBy || submittedBy === byCoachId) return;
      send(coach(submittedBy), 'results', `Result rejected: ${scoreLine(m)}`,
        `${coach(byCoachId)?.name ?? 'Your opponent'} rejected the result you entered for your ${where(m)} game. Talk it over and enter it again.\n${footer(`/matches/${m.id}`)}`);
    },

    resultReverted(matchId: number, byCoachId: number) {
      const m = match(matchId)!;
      for (const id of coachesOf(m).filter((x) => x !== byCoachId)) {
        send(coach(id), 'results', `Result reverted: ${scoreLine(m)}`,
          `The commissioner reverted the result of your ${where(m)} game. Both rosters are back to how they were before it, and the report is waiting to be confirmed or rejected again.\n${footer(`/matches/${m.id}`)}`);
      }
    },

    /** New fixtures in a competition (start, or the next knockout round). */
    fixtures(competitionId: number, matchIds: number[], heading: string) {
      const c = comp(competitionId);
      if (!c || !matchIds.length) return;
      const ms = matchIds.map(match).filter((m): m is MatchInfo => !!m);
      const byCoach = new Map<number, MatchInfo[]>();
      for (const m of ms) for (const id of coachesOf(m)) byCoach.set(id, [...(byCoach.get(id) ?? []), m]);
      for (const [id, mine] of byCoach) {
        const lines = mine.map((m) => {
          const due = d.roundDeadline(competitionId, m.round);
          return `  • ${m.round ? `Round ${m.round}: ` : ''}${scoreLine(m)}${due ? ` (play by ${dateText(due)})` : ''}`;
        });
        send(coach(id), 'fixtures', `${c.name}: ${heading.toLowerCase()}`, `${heading} in ${c.name}. Your games:\n\n${lines.join('\n')}\n${footer(`/competitions/${c.id}`)}`);
      }
    },

    matchArranged(matchId: number, byCoachId: number) {
      const m = match(matchId)!;
      for (const id of coachesOf(m).filter((x) => x !== byCoachId)) {
        send(coach(id), 'fixtures', `New match: ${scoreLine(m)}`,
          `${coach(byCoachId)?.name ?? 'A coach'} set up a ${where(m)} game with you:\n\n  ${scoreLine(m)}\n\nYou can play it on the online pitch or at the table, then enter the result.\n${footer(`/matches/${m.id}`)}`);
      }
    },

    competitionFinished(competitionId: number, champion: string | null) {
      const c = comp(competitionId);
      if (!c) return;
      const coaches = db.prepare(`SELECT DISTINCT t.coach_id AS id FROM competition_teams ct JOIN teams t ON t.id = ct.team_id WHERE ct.competition_id = ?`).all(c.id) as { id: number }[];
      for (const { id } of coaches) {
        send(coach(id), 'fixtures', `${c.name} is over${champion ? `: ${champion} are the champions` : ''}`,
          `${c.name} has finished.${champion ? ` Congratulations to ${champion}!` : ''}\n${footer(`/competitions/${c.id}`)}`);
      }
    },

    /** Reminder that a round's play-by date is near; returns how many were sent. */
    deadlineReminder(competitionId: number, round: number, due: string, matchIds: number[]) {
      const c = comp(competitionId);
      if (!c) return 0;
      let n = 0;
      for (const m of matchIds.map(match)) {
        if (!m || m.status !== 'scheduled') continue;
        for (const id of coachesOf(m)) {
          if (send(coach(id), 'reminders', `Reminder: play ${scoreLine(m)} by ${dateText(due)}`,
            `Round ${round} of ${c.name} should be played by ${dateText(due)}, and this game hasn't been reported yet:\n\n  ${scoreLine(m)}\n\nIf you can't make it, let your opponent and the commissioner know.\n${footer(`/matches/${m.id}`)}`)) n++;
        }
      }
      return n;
    },

    weeklyBackup(file: string, name: string) {
      const admins = db.prepare('SELECT id, name, email, email_prefs, is_admin FROM coaches WHERE is_admin = 1').all() as unknown as CoachMail[];
      let n = 0;
      for (const a of admins) {
        if (send(a, 'backups', 'Weekly backup of the league', `Attached is a full copy of the league as it is today (${name}). Keep it somewhere safe. If the site ever loses its data, restore it from the Commissioner page with "Restore from a file".\n${footer('/admin')}`, [{ filename: name, path: file }])) n++;
      }
      return n;
    },

    pinReset(coachId: number, token: string) {
      const c = coach(coachId);
      const l = link(`/reset-pin?token=${token}`);
      if (!l) return false;
      return send(c, 'always', 'Reset your PIN', `Someone (hopefully you) asked to reset your PIN on the league site. Choose a new one here within the next hour:\n\n  ${l}\n\nIf it wasn't you, ignore this email: your PIN stays as it is.`);
    },
  };
}

export type Notifier = ReturnType<typeof createNotifier>;
