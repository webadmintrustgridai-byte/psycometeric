// A browser with its own storage, connected to a backend in memory. Holds the services of the administrator screens.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const bundle = join(tmpdir(), `psychometric-services-${process.pid}.mjs`);
buildSync({
  stdin: {
    contents: ['apiService', 'automationService', 'agentTasks'].map(n => `export * from './src/services/${n}';`).join('\n')
      + ['candidateImport', 'xlsx', 'progress', 'evaluation', 'questionReview', 'setBuilder', 'setConfig', 'invitations', 'csv'].map(n => `export * from './src/utils/${n}';`).join('\n'),
    resolveDir: process.cwd(), loader: 'ts'
  },
  bundle: true, format: 'esm', platform: 'node', define: { 'import.meta.env': '{}' }, outfile: bundle, logLevel: 'error',
  alias: { jspdf: './tests/support/pdf-stub.mjs' }
});
export const app = await import(pathToFileURL(bundle).href);

let copies = 0;
export async function openBrowser(backend, user) {
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k),
    key: i => [...map.keys()][i] ?? null, get length() { return map.size; }
  };
  const events = [];
  globalThis.localStorage = storage;
  globalThis.window = { localStorage: storage, location: { pathname: '/', origin: 'https://test.example' }, dispatchEvent: e => events.push(e.detail) };
  globalThis.fetch = async (url, options) => {
    const { action, payload } = JSON.parse(options.body);
    const { status, body } = action === 'sheet' ? await backend.handle(user, payload) : { status: 200, body: { success: true } };
    return { ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  const isAdmin = user.role === 'admin';
  storage.setItem('tg_active_session_v5', JSON.stringify({
    user: { User_ID: isAdmin ? 'USR_ADMIN_001' : user.appRecordId, Role: isAdmin ? 'SUPER_ADMIN' : 'CANDIDATE' },
    ...(isAdmin ? {} : { candidateId: user.appRecordId })
  }));
  const services = await import(`${pathToFileURL(bundle).href}?copy=${copies++}`);
  return { ...services, events, user };
}
export const settle = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));
