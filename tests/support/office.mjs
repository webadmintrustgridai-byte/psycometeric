// What the workflow tests share.
import { createBackend } from './backend.mjs';
import { openBrowser, settle } from './browser.mjs';

process.env.AI_PROVIDER = 'mock';
console.warn = () => {};
export const APT = 'ASM_APTITUDE', COM = 'ASM_COMPREHENSION', PSY = 'ASM_EI_SITUATIONAL';
export const day = offset => new Date(Date.now() + 5.5 * 3600_000 + offset * 864e5).toISOString().slice(0, 10);
export const ADMIN = { role: 'admin', email: 'admin@example.test' };
export const people = n => Array.from({ length: n }, (_, i) => ({ Full_Name: `Person ${i + 1}`, Primary_Email: `person${i + 1}@example.test`, Mobile_Number: `90000000${String(i).padStart(2, '0')}`, Date_of_Birth: '2004-08-15' }));
export const newBatch = (extra = {}) => ({ Batch_Name: 'Morning', Laboratory_Name: 'Lab 1', Maximum_Capacity: 30, Set_Code: 'SET_B', Assessment_Date: day(0), Start_Time: '00:00', End_Date: day(1), End_Time: '23:59', Status: 'ACTIVE', ...extra });

export async function office(options) {
  const backend = await createBackend(options);
  const admin = await openBrowser(backend, ADMIN);
  const api = admin.ApiService, auto = admin.AutomationService;
  await api.pullAllFromGas();
  await auto.load();
  const add = async n => (await auto.importCandidates(people(n), true, () => {})).map(r => r.Candidate_ID);
  const send = async payload => (await backend.handle(ADMIN, payload)).body;
  return { backend, admin, api, auto, add, send, rows: name => backend.app.rows(name) };
}
/** Answers through the same calls as the test screen, then submits. */
export const answerAndSubmit = (person, attempt, answers) => {
  for (const [questionId, selectedAnswer] of Object.entries(answers)) {
    person.ApiService.saveResponse({ attemptId: attempt.Attempt_ID, candidateId: attempt.Candidate_ID, assessmentId: attempt.Assessment_ID, questionId, selectedAnswer });
  }
  person.ApiService.submitAssessmentAttempt(attempt.Attempt_ID, 'MANUAL');
};
export const signIn = (backend, id) => openBrowser(backend, { role: 'candidate', appRecordId: id, email: 'x@example.test' });
