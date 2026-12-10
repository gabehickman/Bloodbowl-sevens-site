import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { openDb } from './db.ts';
import { createApp, type Jobs } from './app.ts';
import { startBackupSchedule } from './backup.ts';
import { mailerFromEnv } from './mail.ts';

const dbFile = process.env.DB_PATH ?? path.resolve('data/league.db');
const db = openDb(dbFile);
// Daily backups next to the database (on the same disk/volume), unless BACKUP_DIR says otherwise.
const backupDir = process.env.BACKUP_DIR ?? path.join(path.dirname(path.resolve(dbFile)), 'backups');
// Email is optional: set SMTP_URL (or SMTP_HOST etc.) and MAIL_FROM to turn it on. See the README.
const mailer = mailerFromEnv(process.env);
const app = createApp(db, { backupDir, mailer, siteUrl: process.env.SITE_URL || undefined });
startBackupSchedule(db, backupDir);
console.log(mailer ? `Email: on (${mailer.describe})` : 'Email: off (no SMTP settings)');
// Play-by reminders and the weekly backup email: a few minutes after start, then hourly.
const jobs = app.locals.jobs as Jobs;
setTimeout(() => jobs.run(), 5 * 60_000).unref();
setInterval(() => jobs.run(), 60 * 60_000).unref();

const devMode = process.env.NODE_ENV !== 'production';
const clientDir = path.resolve('dist/client');
if (!devMode && fs.existsSync(clientDir)) {
  app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
}

// In development the pages come from the Vite dev server, not this one.
const devClientPort = Number(process.env.DEV_CLIENT_PORT ?? 5173);
if (devMode) {
  app.get(/^(?!\/api).*/, (req, res) => res.redirect(`http://${req.hostname}:${devClientPort}${req.originalUrl}`));
}

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  if (devMode) console.log(`API on port ${port}. Open the site at http://localhost:${devClientPort}`);
  else console.log(`Sevens League running on http://localhost:${port}`);
});
