/**
 * Sending email. Configured with environment variables; without them the site works as before and
 * simply sends nothing.
 *
 *   SMTP_URL      e.g. smtps://user%40gmail.com:app-password@smtp.gmail.com:465
 *   or SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_SECURE (true for port 465)
 *   MAIL_FROM     e.g. "Sevens League <league@example.com>" (defaults to SMTP_USER)
 *   SITE_URL      the site's address, used for links in emails, e.g. https://my-league.fly.dev
 */
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  attachments?: { filename: string; path: string }[];
}

export interface Mailer {
  /** Short description for the commissioner page, e.g. "smtp.gmail.com as league@example.com". */
  describe: string;
  send(mail: Mail): Promise<void>;
}

export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  const url = env.SMTP_URL?.trim();
  const host = env.SMTP_HOST?.trim();
  if (!url && !host) return null;
  const port = Number(env.SMTP_PORT ?? (env.SMTP_SECURE === 'true' ? 465 : 587));
  const transport = url
    ? nodemailer.createTransport(url)
    : nodemailer.createTransport({
      host, port, secure: env.SMTP_SECURE === 'true' || port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
    });
  const from = env.MAIL_FROM?.trim() || env.SMTP_USER?.trim() || (url ? decodeURIComponent(new URL(url).username) : '');
  const where = url ? new URL(url).hostname : host!;
  return {
    describe: `${where}${from ? ` as ${from}` : ''}`,
    async send(mail) {
      await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, attachments: mail.attachments });
    },
  };
}

/** Very loose check: something@something.something, no spaces, sensible length. */
export const validEmail = (s: unknown): s is string => typeof s === 'string' && s.length <= 120 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(s);
