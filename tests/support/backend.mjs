// The real server rules of api/central.js in front of the real Apps Script, both in memory.
// Only the sign-in and Supabase are left out.
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { loadScript } from './apps-script-emulator.mjs';

const SECRET = 'a-test-secret-that-is-32-characters-long';

async function loadRules() {
  const outfile = join(tmpdir(), `psychometric-rules-${process.pid}.mjs`);
  await build({
    entryPoints: ['api/central.js'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
    plugins: [{
      name: 'without-sign-in',
      setup(b) {
        b.onResolve({ filter: /_central\/core\.js$/ }, () => ({ path: 'core', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: `export class CentralAuthError extends Error { constructor(message, status) { super(message); this.status = status; } }
            export const createCentralAuth = options => { globalThis.__centralOptions = options; return { handleRequest() {} }; };`
        }));
      }
    }]
  });
  await import(pathToFileURL(outfile).href);
  return globalThis.__centralOptions.actions;
}

export async function createBackend({ knows = () => true, openAccount = async () => ({ candidateId: 'account', status: 'created' }) } = {}) {
  const app = loadScript({ properties: { CENTRAL_SYNC_SECRET: SECRET, EMAIL_ALERT_MODE: 'OFF' } });
  const rules = await loadRules();
  const log = [];
  /** user: null, { role: 'admin' } or { role: 'candidate', appRecordId, email } */
  async function handle(user, payload) {
    const rule = Object.hasOwn(rules, payload.action) ? rules[payload.action] : null;
    if (!rule) return { status: 400, body: { success: false, message: 'This action is not supported.' } };
    if (!user) return { status: 401, body: { success: false, message: 'Authentication required.' } };
    const admin = user.role === 'admin' ? user : null;
    const candidate = admin ? null : user;
    if (rule.access === 'admin' && !admin) return { status: 403, body: { success: false, message: 'Administrator access is required.' } };
    try {
      const helpers = { openAccount };
      const prepared = (await rule.prepare?.(payload, { candidate, admin, helpers })) ?? {};
      const final = prepared.payload ?? payload;
      log.push(final);
      const answer = rule.read && (await rule.answer?.(final, { candidate, admin, helpers }));
      if (answer) return { status: 200, body: answer };
      if (!knows(final.action)) return { status: 200, body: { success: false, error: 'INVALID_ACTION', message: 'Unsupported API action' } };
      if (!rule.read) return { status: 200, body: app.post(final) };
      const reply = app.get(final);
      return { status: 200, body: rule.filter && !admin ? rule.filter(reply, { candidate, admin }) : reply };
    } catch (error) {
      return { status: error.status || 500, body: { success: false, message: error.message } };
    }
  }
  return { app, handle, log };
}
