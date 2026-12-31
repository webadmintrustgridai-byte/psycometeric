// A local copy with sample data: npm run demo. It never reads .env.local and contacts no other service.
// The sign-in here is a stand-in: any password works, on this computer only.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createBackend } from '../support/backend.mjs';
import { ADMIN, loadSampleData } from '../support/sample-data.mjs';

process.env.AI_PROVIDER = 'mock';
const own = { fetch: globalThis.fetch };

async function start() {
  const backend = await createBackend();
  await loadSampleData(backend);
  // The sample data was made with a pretend browser, which Vite must not mistake for a real one.
  globalThis.fetch = own.fetch;
  delete globalThis.window;
  delete globalThis.localStorage;
  const sessions = new Map();
  const publicUser = user => user && (user.role === 'admin'
    ? { role: 'super_admin', email: user.email, fullName: 'Sample Administrator' }
    : { role: 'candidate', email: user.email, fullName: user.fullName, candidateId: user.appRecordId, appRecordId: user.appRecordId });
  return async ({ action, payload, email, portal }, cookie) => {
    const user = sessions.get(cookie);
    if (action === 'session') return { body: { success: true, user: publicUser(user) ?? null } };
    if (action === 'logout') return { body: { success: true }, cookie: '' };
    if (action === 'login') {
      const row = backend.app.rows('DB_1_Candidates').find(r => r.Primary_Email === String(email).toLowerCase());
      const found = portal === 'admin' ? email === ADMIN.email && ADMIN : row && { role: 'candidate', email: row.Primary_Email, fullName: row.Full_Name, appRecordId: row.Candidate_ID };
      if (!found) return { status: 401, body: { success: false, message: 'This sample account does not exist.' } };
      const id = randomUUID();
      sessions.set(id, found);
      return { body: { success: true, user: publicUser(found), ...(row && { candidate: row }) }, cookie: id };
    }
    if (action !== 'sheet') return { status: 400, body: { success: false, message: 'Not available in the demo.' } };
    return backend.handle(user ?? null, payload);
  };
}

export default {
  root: fileURLToPath(new URL('../..', import.meta.url)),
  // This folder has no .env files.
  envDir: fileURLToPath(new URL('.', import.meta.url)),
  cacheDir: 'node_modules/.vite-demo',
  server: { port: 3200, strictPort: true, host: '127.0.0.1' },
  plugins: [react(), {
    name: 'demo-api',
    async configureServer(server) {
      const answer = await start();
      server.middlewares.use('/api/central', async (req, res) => {
        const parts = [];
        for await (const part of req) parts.push(part);
        const cookie = /demo=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
        const reply = await answer(JSON.parse(Buffer.concat(parts).toString() || '{}'), cookie);
        res.statusCode = reply.status || 200;
        res.setHeader('Content-Type', 'application/json');
        if (reply.cookie !== undefined) res.setHeader('Set-Cookie', `demo=${reply.cookie}; HttpOnly; SameSite=Strict; Path=/`);
        res.end(JSON.stringify(reply.body));
      });
    }
  }]
};
