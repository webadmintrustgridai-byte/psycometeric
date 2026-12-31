// Loads the connected sample data and checks that the records fit together.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackend } from './support/backend.mjs';
import { openBrowser } from './support/browser.mjs';
import { ADMIN, loadSampleData } from './support/sample-data.mjs';

process.env.AI_PROVIDER = 'mock';
console.warn = () => {};

test('sample data: every record exists, is connected, and gives the right figures', async () => {
  const backend = await createBackend();
  await loadSampleData(backend);
  const rows = name => backend.app.rows(name);
  assert.deepEqual([rows('DB_1_Candidates').length, rows('DB_18_Batches').length, rows('DB_17_Assessment_Sets').length, rows('DB_19_Batch_Candidates').length], [10, 10, 10, 10]);
  const approved = rows('DB_22_AI_Question_Drafts').filter(r => r.Status === 'APPROVED');
  for (const id of ['ASM_COMPREHENSION', 'ASM_APTITUDE', 'ASM_EI_SITUATIONAL']) assert.equal(approved.filter(r => r.Assessment_ID === id).length, 10);
  const bank = new Set(rows('DB_6_Question_Bank').map(r => r.Question_ID));
  assert.ok(approved.every(r => bank.has(r.Question_ID)));

  const people = new Set(rows('DB_1_Candidates').map(r => r.Candidate_ID));
  const batches = new Map(rows('DB_18_Batches').map(r => [r.Batch_ID, r.Set_Code]));
  const sets = new Set(rows('DB_17_Assessment_Sets').map(r => r.Set_Code));
  const attempts = new Set(rows('DB_8_Assessment_Attempts').map(r => r.Attempt_ID));
  assert.ok([...batches.values()].every(code => sets.has(code)));
  assert.ok(rows('DB_19_Batch_Candidates').every(r => people.has(r.Candidate_ID) && batches.has(r.Batch_ID)));
  assert.ok(rows('DB_8_Assessment_Attempts').every(r => people.has(r.Candidate_ID)));
  assert.ok(rows('DB_9_Assessment_Responses').every(r => attempts.has(r.Attempt_ID)));
  assert.ok(rows('DB_25_Communications').every(r => people.has(r.Candidate_ID) && batches.has(r.Batch_ID)));
  assert.equal(rows('DB_25_Communications').length, 12);
  assert.ok(new Set(rows('DB_24_AI_Agent_Runs').map(r => r.Agent_ID)).size === 7, 'every agent has run');
  assert.ok(rows('DB_24_AI_Agent_Runs').some(r => r.Status === 'FAILED'));
  assert.equal(backend.app.emails.length, 0, 'no email was sent');

  // A computer that has never seen these records shows the same.
  const other = await openBrowser(backend, ADMIN);
  assert.equal((await other.ApiService.pullAllFromGas()).success, true);
  await other.AutomationService.load();
  const api = other.ApiService;
  const s = other.summarise(other.progressRows({ candidates: api.getCandidates(), batches: api.getBatches(), members: api.getBatchCandidates(), attempts: api.getAttempts(), logins: api.getLogins() }));
  assert.deepEqual(
    [s.total, s.shortlisted, s.loggedIn, s.notStarted, s.inProgress, s.one, s.two, s.all, s.expired],
    [10, 8, 6, 5, 3, 2, 1, 2, 3]);
  assert.deepEqual(await other.AgentTasks.checkScores(), []);
  assert.match(globalThis.savedPdf.text, /Anika Sample/);
  const health = await api.checkData();
  assert.deepEqual(health.issues, []);
});
