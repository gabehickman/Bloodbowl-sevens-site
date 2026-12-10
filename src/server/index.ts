import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { openDb } from './db.ts';
import { createApp } from './app.ts';

const db = openDb();
const app = createApp(db);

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
