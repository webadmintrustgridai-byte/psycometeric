// Run with: npm test. Two browsers, the real server rules and the real Apps Script, all in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { createBackend } from './support/backend.mjs';

const bundle = join(tmpdir(), `psychometric-sync-${process.pid}.mjs`);
buildSync({ entryPoints: ['src/services/apiService.ts'], bundle: true, format: 'esm', platform: 'node', define: { 'import.meta.env': '{}' }, outfile: bundle, logLevel: 'error' });
console.warn = () => {};

const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const APTITUDE = 'ASM_APTITUDE';
let copies = 0;

/** A browser with its own storage. Only one is active at a time, chosen with use(). */
async function openBrowser(backend, user) {
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k),
    key: i => [...map.keys()][i] ?? null, get length() { return map.size; }
  };
  const events = [];
  const browser = { user, storage, events, isOnline: true };
  browser.use = () => {
    globalThis.localStorage = storage;
    globalThis.window = { localStorage: storage, location: { pathname: '/' }, dispatchEvent: e => events.push(e.detail) };
    globalThis.fetch = async (url, options) => {
      if (!browser.isOnline) throw new TypeError('offline');
      const { action, payload } = JSON.parse(options.body);
      const { status, body } = action === 'sheet' ? await backend.handle(browser.user, payload) : { status: 200, body: { success: true } };
      return { ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) };
    };
    return browser.api;
  };
  browser.use();
  const isAdmin = user.role === 'admin';
  storage.setItem('tg_active_session_v5', JSON.stringify({
    user: { User_ID: isAdmin ? 'USR_ADMIN_001' : user.appRecordId, Role: isAdmin ? 'SUPER_ADMIN' : 'CANDIDATE' },
    ...(isAdmin ? {} : { candidateId: user.appRecordId })
  }));
  browser.api = (await import(`${pathToFileURL(bundle).href}?sync=${copies++}`)).ApiService;
  return browser;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 30));
const newBatch = (extra = {}) => ({ Batch_Name: 'Morning', Laboratory_Name: 'Lab 2', Maximum_Capacity: 30, Set_Code: 'SET_B', Assessment_Date: today, Start_Time: '00:00', End_Time: '23:59', Status: 'ACTIVE', ...extra });

async function lab(options) {
  const backend = await createBackend(options);
  const admin = await openBrowser(backend, { role: 'admin' });
  const ids = [];
  for (const name of ['One', 'Two']) {
    ids.push(admin.api.createCandidate({ Full_Name: name, Primary_Email: `${name}@example.test`.toLowerCase() }).Candidate_ID);
  }
  await settle();
  const person = id => openBrowser(backend, { role: 'candidate', appRecordId: id, email: 'x@example.test' });
  return { backend, admin, ids, person };
}

test('a batch made by the administrator opens the test on the candidate\'s computer, and the result comes back', async () => {
  const { admin, ids, person, backend } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[1]]);
  assert.equal(admin.api.getBatchCandidates(batch.Batch_ID).length, 2, 'the second assignment keeps the first');
  await settle();

  const one = await person(ids[0]);
  assert.equal((await one.api.pullAllFromGas()).success, true);
  const dashboard = one.api.getCandidateDashboard(ids[0]);
  assert.deepEqual([dashboard.batch.name, dashboard.batch.laboratory, dashboard.setCode], ['Morning', 'Lab 2', 'SET_B']);
  assert.ok(dashboard.assessments.every(a => a.status === 'AVAILABLE'));

  const attempt = await one.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  const questions = one.api.getTestQuestions(APTITUDE, 'SET_B');
  questions.slice(0, 12).forEach(q => one.api.saveResponse({ attemptId: attempt.Attempt_ID, candidateId: ids[0], assessmentId: APTITUDE, questionId: q.Question_ID, selectedAnswer: q.Correct_Answer }));
  await one.api.sendAnswers(attempt.Attempt_ID);

  admin.use();
  await admin.api.pullAllFromGas();
  assert.deepEqual(admin.api.getAttempts().map(a => [a.Attempt_Status, a.Answered_Questions]), [['IN_PROGRESS', 12]]);
  assert.equal(admin.api.getBatchCandidates().find(r => r.Candidate_ID === ids[0]).Attendance_Status, 'PRESENT');

  one.use();
  one.api.submitAssessmentAttempt(attempt.Attempt_ID, 'MANUAL', { tabSwitchWarnings: 2 });
  assert.equal((await one.api.getSubmissionReply(attempt.Attempt_ID)).success, true);

  admin.use();
  await admin.api.pullAllFromGas();
  const [result] = admin.api.getAttempts();
  assert.deepEqual([result.Score, result.Attempt_Status, result.Tab_Switch_Warnings], [12, 'COMPLETED', 2]);
  assert.ok(admin.api.getAssessmentResults(ids[0]).length > 0);
  assert.equal(Object.keys(await admin.api.fetchItemStatistics()).length, 30);
  const started = backend.log.find(p => p.action === 'startAssessment');
  assert.equal(started.enforceRules, true);
});

test('a test continues on another computer with its answers, and cannot be started twice', async () => {
  const { admin, ids, person } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  await settle();
  const first = await person(ids[0]);
  await first.api.pullAllFromGas();
  const second = await person(ids[0]);
  await second.api.pullAllFromGas();

  first.use();
  const attempt = await first.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  first.api.saveResponse({ attemptId: attempt.Attempt_ID, candidateId: ids[0], assessmentId: APTITUDE, questionId: 'APT_B01', selectedAnswer: 'C' });
  await first.api.sendAnswers(attempt.Attempt_ID);

  second.use();
  const resumed = await second.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  assert.equal(resumed.Attempt_ID, attempt.Attempt_ID);
  assert.deepEqual(second.api.getResponsesForAttempt(attempt.Attempt_ID).map(r => [r.Question_ID, r.Selected_Answer]), [['APT_B01', 'C']]);
});

test('the server refuses a start that the browser would allow', async () => {
  const { admin, ids, person } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  await settle();
  const one = await person(ids[0]);
  await one.api.pullAllFromGas();
  admin.use();
  admin.api.updateBatch(batch.Batch_ID, { Status: 'INACTIVE' });
  await settle();
  one.use();
  await assert.rejects(one.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B'), /batch is closed/);
  assert.equal(one.api.getAttempts().length, 0);
});

test('a reset by the administrator reaches the candidate and allows one new attempt', async () => {
  const { admin, ids, person } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  await settle();
  const one = await person(ids[0]);
  await one.api.pullAllFromGas();
  const attempt = await one.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  one.api.submitAssessmentAttempt(attempt.Attempt_ID);
  await settle();
  const status = () => one.api.getCandidateDashboard(ids[0]).assessments.find(a => a.id === APTITUDE).status;
  assert.equal(status(), 'COMPLETED');
  admin.use();
  await admin.api.pullAllFromGas();
  admin.api.adminOverrideAssessment(ids[0], APTITUDE, 'ADM_001', { resetAttempt: true, unlockRetake: true, reason: 'Power cut' });
  await settle();
  one.use();
  await one.api.pullAllFromGas();
  assert.equal(status(), 'AVAILABLE');
  const again = await one.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  assert.notEqual(again.Attempt_ID, attempt.Attempt_ID);
});

test('nothing is lost when the connection or the sign-in ends during a test', async () => {
  const { admin, ids, person } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  await settle();
  const one = await person(ids[0]);
  await one.api.pullAllFromGas();
  const attempt = await one.api.openAssessment(ids[0], APTITUDE, 30, 'SET_B');
  one.api.saveResponse({ attemptId: attempt.Attempt_ID, candidateId: ids[0], assessmentId: APTITUDE, questionId: 'APT_B01', selectedAnswer: 'A' });
  one.isOnline = false;
  await one.api.sendAnswers(attempt.Attempt_ID);
  one.isOnline = true;
  const { user } = one;
  one.user = null;
  one.api.submitAssessmentAttempt(attempt.Attempt_ID);
  await one.api.getSubmissionReply(attempt.Attempt_ID);
  assert.ok(one.api.getWaitingCount() > 0);
  one.user = user;
  await one.api.flushSyncQueue();
  assert.equal(one.api.getWaitingCount(), 0);
  admin.use();
  await admin.api.pullAllFromGas();
  assert.deepEqual(admin.api.getAttempts().map(a => [a.Attempt_Status, a.Score]), [['COMPLETED', 1]]);
});

test('question edits and deletions reach other computers, and one deletion does not undo the rest', async () => {
  const { admin, ids, person } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[0]]);
  admin.api.updateQuestion('APT_B01', { Question_Text: 'A corrected question?', Option_A: '10:30' });
  admin.api.deleteQuestion('APT_B02');
  assert.equal(admin.api.getQuestionBank(APTITUDE, 'SET_B').length, 29);
  assert.equal(admin.api.getQuestionBank(APTITUDE, 'SET_B')[0].Question_Text, 'A corrected question?');
  await settle();
  const one = await person(ids[0]);
  await one.api.pullAllFromGas();
  const questions = one.api.getTestQuestions(APTITUDE, 'SET_B');
  assert.deepEqual([questions.length, questions[0].Question_Text, questions[0].Option_A], [29, 'A corrected question?', '10:30']);
});

test('batches made before the upgrade are sent to the sheet once', async () => {
  let isNew = false;
  const { admin, ids, backend } = await lab({ knows: action => isNew || ['registerCandidate', 'getCandidates', 'logAuditEvent'].includes(action) });
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, ids);
  admin.api.markAttendance(batch.Batch_ID, [ids[1]], 'ABSENT');
  admin.api.updateBatch(batch.Batch_ID, { Status: 'INACTIVE' });
  await settle();
  assert.equal((await admin.api.pullAllFromGas()).isOutdated, true);
  assert.equal(admin.events.length, 0, 'an outdated script does not raise an error for each change');
  isNew = true;
  await admin.api.pullAllFromGas();
  await settle();
  await admin.api.pullAllFromGas();
  assert.deepEqual(admin.api.getBatches().map(b => [b.Batch_Name, b.Status]), [['Morning', 'INACTIVE']]);
  assert.deepEqual(backend.app.rows('DB_19_Batch_Candidates').map(r => r.Attendance_Status), ['NOT_MARKED', 'ABSENT']);
  assert.equal(backend.log.filter(p => p.action === 'createBatch').length, 2);
});

test('a candidate can read only their own data and use no administrator action', async () => {
  const { admin, ids, backend } = await lab();
  const batch = admin.api.createBatch(newBatch());
  admin.api.assignCandidatesToBatch(batch.Batch_ID, [ids[1]]);
  await settle();
  const user = { role: 'candidate', appRecordId: ids[0], email: 'x@example.test' };
  const { body } = await backend.handle(user, { action: 'getCandidatePortal', candidateId: ids[1] });
  assert.equal(body.data.batch, null);
  for (const action of ['getAdminSnapshot', 'getCandidateRecord', 'getItemStatistics', 'checkDatabaseHealth', 'removeCandidateFromBatch', 'createBatch']) {
    assert.equal((await backend.handle(user, { action })).status, 403, action);
  }
  const other = await backend.handle(user, { action: 'startAssessment', attempt: { Attempt_ID: 'A1', Candidate_ID: ids[1], Assessment_ID: APTITUDE } });
  assert.equal(other.status, 403);
});
