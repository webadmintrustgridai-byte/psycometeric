// Run with: npm test. Runs the real AllInOneCode.gs against sheets in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Formula, loadScript } from './support/apps-script-emulator.mjs';

const SECRET = 'a-test-secret-that-is-32-characters-long';
const indiaDay = offset => new Date(Date.now() + 5.5 * 3600_000 + offset * 864e5).toISOString().slice(0, 10);
const APTITUDE = 'ASM_APTITUDE';

function setup(properties = {}) {
  const app = loadScript({ properties: { CENTRAL_SYNC_SECRET: SECRET, ...properties } });
  const ok = body => { const reply = app.post(body); assert.equal(reply.success, true, JSON.stringify(reply)); return reply.data; };
  const refused = (body, pattern) => { const reply = app.post(body); assert.equal(reply.success, false); assert.match(reply.message, pattern); assert.equal(reply.error, 'REFUSED'); };
  const read = params => { const reply = app.get(params); assert.equal(reply.success, true, JSON.stringify(reply)); return reply.data; };
  for (const id of ['C1', 'C2', 'C3', 'C4']) {
    ok({ action: 'registerCandidate', sendAlert: false, candidate: { Candidate_ID: id, Full_Name: `Person ${id}`, Primary_Email: `${id}@example.test`, Mobile_Number: '+91 90000 00000', Date_of_Birth: '2003-05-06' } });
  }
  const batch = (id, extra = {}) => ({ Batch_ID: id, Batch_Name: `Batch ${id}`, Laboratory_Name: 'Lab 1', Maximum_Capacity: 2, Set_Code: 'SET_B', Assessment_Date: indiaDay(0), Start_Time: '00:00', End_Time: '23:59', Status: 'ACTIVE', ...extra });
  const start = (candidate, attemptId, extra = {}) => ({
    action: 'startAssessment', enforceRules: true, serverReceivedAt: new Date().toISOString(),
    attempt: { Attempt_ID: attemptId, Candidate_ID: candidate, Assessment_ID: APTITUDE, Set_Code: 'SET_B', Start_Timestamp: new Date().toISOString(), Duration_Seconds: 1800, ...extra }
  });
  const submit = (candidate, attemptId, score, extra = {}) => ({
    action: 'submitAssessment', enforceRules: true, attemptId, candidateId: candidate, assessmentId: APTITUDE, setCode: 'SET_B',
    totalQuestions: 30, totalMarks: 30, answeredQuestions: 2, score, tabSwitchWarnings: 3,
    questionBreakdown: [{ questionId: 'Q1', selectedAnswer: 'B', marksAwarded: 1 }, { questionId: 'Q2', selectedAnswer: '-', marksAwarded: 0 }],
    sectionResults: [{ sectionName: 'Arithmetic', totalQuestions: 2, correctAnswers: 1, score: 1 }], ...extra
  });
  const portal = id => read({ action: 'getCandidatePortal', candidateId: id });
  return { app, ok, refused, read, batch, start, submit, portal };
}

test('an unsigned request is refused, for the new actions too', () => {
  const { app } = setup();
  for (const action of ['getAdminSnapshot', 'getCandidatePortal', 'createBatch', 'getItemStatistics']) {
    assert.equal(app.raw({ action, candidateId: 'C1' }).error, 'UNAUTHORIZED');
  }
});

test('a batch reaches the candidate with its date and times unchanged', () => {
  const { ok, batch, portal } = setup();
  ok({ action: 'createBatch', batch: batch('B1', { Start_Time: '09:00', End_Time: '12:30' }) });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1'], durations: { [APTITUDE]: 40 } });
  ok({ action: 'updateBatch', batch: batch('B1', { Start_Time: '09:00', End_Time: '12:45' }) });
  const mine = portal('C1');
  assert.deepEqual([mine.batch.Assessment_Date, mine.batch.Start_Time, mine.batch.End_Time], [indiaDay(0), '09:00', '12:45']);
  assert.equal(mine.assignments.length, 3);
  assert.equal(mine.assignments.find(a => a.Assessment_ID === APTITUDE).Duration_Minutes, 40);
  assert.equal(portal('C2').batch, null);
});

test('a time typed into the sheet by hand is still understood', () => {
  const { app, ok, batch, read } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  app.sheet('DB_18_Batches').getRange(2, 7).setValue('9:15');
  app.sheet('DB_18_Batches').getRange(2, 6).setValue('2026-12-30');
  const [row] = read({ action: 'getAdminSnapshot' }).batches;
  assert.deepEqual([row.Assessment_Date, row.Start_Time], ['2026-12-30', '09:15']);
});

test('assigning more candidates keeps the earlier ones, within capacity and one batch each', () => {
  const { app, ok, refused, batch } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'createBatch', batch: batch('B2') });
  const assign = (batchId, ...candidateIds) => ({ action: 'assignCandidatesToBatch', batchId, candidateIds });
  ok(assign('B1', 'C1'));
  ok(assign('B1', 'C2', 'C1'));
  assert.deepEqual(app.rows('DB_19_Batch_Candidates').map(r => r.Candidate_ID), ['C1', 'C2']);
  refused(assign('B1', 'C3'), /room for 0 more/);
  refused(assign('B2', 'C1'), /another batch: C1/);
  refused({ action: 'updateBatch', batch: batch('B1', { Maximum_Capacity: 1 }) }, /already has 2/);
  refused({ action: 'createBatch', batch: batch('B3', { Start_Time: '12:00', End_Time: '09:00' }) }, /end time/i);
  ok({ action: 'removeCandidateFromBatch', batchId: 'B1', candidateId: 'C1' });
  ok(assign('B2', 'C1'));
});

test('the server decides who may start, when and with which set', () => {
  const { app, ok, refused, batch, start } = setup();
  refused(start('C1', 'A1'), /not been assigned/);
  ok({ action: 'createBatch', batch: batch('B1', { Assessment_Date: indiaDay(2) }) });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1'] });
  refused(start('C1', 'A1'), /opens on/);
  ok({ action: 'updateBatch', batch: batch('B1', { Assessment_Date: indiaDay(-2) }) });
  refused(start('C1', 'A1'), /window has ended/);
  ok({ action: 'updateBatch', batch: batch('B1', { Status: 'INACTIVE' }) });
  refused(start('C1', 'A1'), /closed at the moment/);
  ok({ action: 'updateBatch', batch: batch('B1') });
  refused(start('C1', 'A1', { Set_Code: 'SET_A' }), /set has changed/);
  ok({ action: 'updateAssessmentLiveState', assessmentId: APTITUDE, isLive: false });
  refused(start('C1', 'A1'), /assessment is closed/);
  ok({ action: 'updateAssessmentLiveState', assessmentId: APTITUDE, isLive: true });
  assert.equal(ok(start('C1', 'A1')).status, 'ATTEMPT_STARTED');
  assert.equal(app.rows('DB_19_Batch_Candidates')[0].Attendance_Status, 'PRESENT');
  // A second computer gets the attempt that is already running.
  const second = ok(start('C1', 'A2'));
  assert.deepEqual([second.status, second.attempt.Attempt_ID], ['ATTEMPT_RESUMED', 'A1']);
  refused({ action: 'removeCandidateFromBatch', batchId: 'B1', candidateId: 'C1' }, /taking an assessment/);
});

test('answers are saved in one row, resume elsewhere, and are stored once on submission', () => {
  const { app, ok, batch, start, submit, portal, read, refused } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1', 'C2'] });
  ok(start('C1', 'A1'));
  const save = (answers, savedAt) => ok({ action: 'saveAssessmentResponses', attemptId: 'A1', candidateId: 'C1', assessmentId: APTITUDE, answers, savedAt });
  save({ Q1: 'B', Q2: 'C', Q3: 'nonsense' }, '2026-01-01T00:00:05.000Z');
  assert.equal(save({ Q1: 'A' }, '2026-01-01T00:00:01.000Z').status, 'NEWER_ANSWERS_KEPT');
  assert.equal(app.rows('DB_20_Answer_Drafts').length, 1);
  assert.deepEqual(portal('C1').drafts, { A1: { Q1: 'B', Q2: 'C' } });
  assert.deepEqual(portal('C2').attempts, []);
  assert.equal(read({ action: 'getAdminSnapshot' }).attempts[0].Answered_Questions, 2);

  ok(submit('C1', 'A1', 21));
  assert.equal(app.rows('DB_20_Answer_Drafts').length, 0);
  assert.deepEqual(app.rows('DB_9_Assessment_Responses').map(r => [r.Question_ID, r.Selected_Answer, r.Marks_Awarded]), [['Q1', 'B', 1], ['Q2', '', 0]]);
  const mine = portal('C1');
  assert.equal(mine.attempts[0].Attempt_Status, 'COMPLETED');
  assert.ok(!('Score' in mine.attempts[0]), 'candidates never receive scores');

  // A repeated submission or a late start cannot change the result.
  assert.equal(ok(submit('C1', 'A1', 30)).status, 'ALREADY_SUBMITTED');
  assert.equal(ok(start('C1', 'A1')).status, 'ATTEMPT_ALREADY_STARTED');
  assert.equal(save({ Q1: 'D' }).status, 'ATTEMPT_CLOSED');
  refused(submit('C1', 'A9', 30), /already been completed/);
  refused(start('C1', 'A3'), /already completed/);
  const [attempt] = read({ action: 'getAdminSnapshot' }).attempts;
  assert.deepEqual([attempt.Score, attempt.Attempt_Status, attempt.Tab_Switch_Warnings, attempt.Late_Seconds], [21, 'COMPLETED', 3, 0]);
});

test('a reset allows one new attempt and drops the old result from the dashboard', () => {
  const { app, ok, batch, start, submit, refused, read } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1'] });
  ok(start('C1', 'A1')); ok(submit('C1', 'A1', 21));
  ok({ action: 'adminOverrideAssessment', candidateId: 'C1', assessmentId: APTITUDE, options: { resetAttempt: true, unlockRetake: true, reason: 'Power cut' } });
  const person = () => read({ action: 'getDashboardData' }).users.find(u => u.candidateId === 'C1').aptitude;
  assert.equal(person().status, 'NOT_STARTED');
  assert.equal(ok(submit('C1', 'A1', 30)).status, 'ATTEMPT_WAS_RESET');
  ok(start('C1', 'A2'));
  assert.equal(person().status, 'IN_PROGRESS');
  ok(submit('C1', 'A2', 25));
  assert.equal(person().score, 25);
  refused(start('C1', 'A3'), /already completed/);
  assert.equal(app.rows('DB_7_Assessment_Assignments').length, 3);
});

test('extra time moves the deadline, and a late submission is measured by the server', () => {
  const { ok, batch, start, submit, portal, read } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1'], durations: { [APTITUDE]: 30 } });
  const { attempt } = ok(start('C1', 'A1'));
  ok({ action: 'adminOverrideAssessment', candidateId: 'C1', assessmentId: APTITUDE, options: { durationMinutes: 40 } });
  const extended = portal('C1').attempts[0];
  assert.equal(new Date(extended.End_Timestamp_Deadline) - new Date(attempt.End_Timestamp_Deadline), 10 * 60_000);
  ok(submit('C1', 'A1', 10, { serverReceivedAt: new Date(Date.now() + 45 * 60_000).toISOString() }));
  const late = read({ action: 'getAdminSnapshot' }).attempts[0].Late_Seconds;
  assert.ok(late >= 299 && late <= 301, String(late));
});

test('question edits keep their set and weights, the key stays on the server, and a deleted question is hidden', () => {
  const { app, ok, batch, portal, read } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1'] });
  const question = { Question_ID: 'Q1', Assessment_ID: APTITUDE, Set_Code: 'SET_B', Question_Text: '=2+2 is?', Option_A: '4', Option_B: '10:30', Option_C: '-1', Option_D: '=9', Correct_Answer: 'A', Option_Weights: { A: 5, B: 2, C: 1, D: 1 } };
  ok({ action: 'updateQuestion', question });
  ok({ action: 'updateQuestion', question: { ...question, Question_ID: 'Q9', Set_Code: 'SET_C' } });
  const [mine, ...others] = portal('C1').questions;
  assert.equal(others.length, 0);
  assert.deepEqual([mine.Question_Text, mine.Option_A, mine.Option_B, mine.Option_C, mine.Option_D], ['=2+2 is?', '4', '10:30', '-1', '=9']);
  assert.deepEqual([mine.Correct_Answer, mine.Option_Weights, mine.Explanation], [undefined, undefined, undefined]);
  const stored = read({ action: 'getAdminSnapshot' }).questions.find(q => q.Question_ID === 'Q1');
  assert.deepEqual([stored.Correct_Answer, stored.Option_Weights], ['A', question.Option_Weights]);
  ok({ action: 'deleteQuestion', questionId: 'APT_B05' });
  assert.ok(portal('C1').questions.some(q => q.Question_ID === 'APT_B05' && q.Question_Status === 'ARCHIVED'));
  assert.ok(!app.sheet('DB_6_Question_Bank').rows.flat().some(cell => cell instanceof Formula));
});

test('typed text never becomes a formula, and an update keeps fields that were not sent', () => {
  const { app, ok } = setup();
  const before = app.rows('DB_1_Candidates')[0];
  ok({ action: 'updateCandidateProfile', candidate: { Candidate_ID: 'C1', Full_Name: '=IMPORTXML("http://x.test")' } });
  ok({ action: 'adminUpdateCandidateMaster', candidateId: 'C1', updates: { candidate: { Primary_Email: 'c1@example.test', Department: 'Physics' } } });
  const after = app.rows('DB_1_Candidates')[0];
  assert.equal(after.Full_Name, '=IMPORTXML("http://x.test")');
  assert.equal(after.Department, 'Physics');
  assert.equal(after.Mobile_Number, '+91 90000 00000');
  assert.equal(after.Registration_Date, before.Registration_Date);
  assert.equal(new Date(after.Date_of_Birth).getTime(), new Date(before.Date_of_Birth).getTime());
  for (const name of ['DB_1_Candidates', 'DB_0_Admin_Dashboard']) {
    assert.ok(!app.sheet(name).rows.flat().some(cell => cell instanceof Formula), name);
  }
});

test('item statistics count the options chosen in submitted tests', () => {
  const { ok, batch, start, submit, read } = setup();
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1', 'C2'] });
  ok(start('C1', 'A1')); ok(submit('C1', 'A1', 25));
  ok(start('C2', 'A2')); ok(submit('C2', 'A2', 5, { questionBreakdown: [{ questionId: 'Q1', selectedAnswer: 'D', marksAwarded: 0 }] }));
  assert.deepEqual(read({ action: 'getItemStatistics' }).items.Q1, { all: { B: 1, D: 1 }, top: { B: 1 }, bottom: { D: 1 } });
});

test('the health check lists problems, and email settings are respected', () => {
  const { app, ok, batch, start, submit, read } = setup({ EMAIL_ALERT_MODE: 'RESULTS_ONLY' });
  ok({ action: 'createBatch', batch: batch('B1') });
  ok({ action: 'assignCandidatesToBatch', batchId: 'B1', candidateIds: ['C1', 'GHOST'] });
  ok(start('C1', 'A1'));
  const attempts = app.sheet('DB_8_Assessment_Attempts');
  attempts.getRange(2, attempts.rows[0].indexOf('End_Timestamp_Deadline') + 1).setValue(new Date(Date.now() - 3600_000).toISOString());
  assert.equal(app.emails.length, 0);
  const { issues } = read({ action: 'checkDatabaseHealth' });
  assert.ok(issues.some(i => /unknown candidate: GHOST/.test(i)));
  assert.ok(issues.some(i => /nothing was submitted: C1/.test(i)));
  ok(submit('C1', 'A1', 12));
  assert.equal(app.emails.length, 1);
});

test('an administrator can change marks alone, and an update never lands on another candidate', () => {
  const app = loadScript({ properties: { CENTRAL_SYNC_SECRET: 'x'.repeat(32), EMAIL_ALERT_MODE: 'OFF' } });
  const add = (id, email) => app.post({ action: 'createCandidate', candidate: { Candidate_ID: id, Full_Name: id, Primary_Email: email } });
  assert.ok(add('CAN_1', 'one@example.test').success);
  assert.ok(add('CAN_2', 'two@example.test').success);
  const update = updates => app.post({ action: 'adminUpdateCandidateMaster', candidateId: 'CAN_2', updates });
  assert.ok(update({ candidate: {}, academicProfile: { sslc10: { scienceMarks: 88 } } }).success);
  const record = app.get({ action: 'getCandidateRecord', candidateId: 'CAN_2' }).data.academic[0];
  assert.deepEqual([record.Science_Marks, record.Mathematics_Marks], [88, ''], 'a mark that is not known stays empty');
  assert.match(update({ candidate: { Primary_Email: 'one@example.test' } }).message, /already has this email/);
  assert.ok(update({ candidate: { Full_Name: 'Changed', Primary_Email: 'new@example.test' } }).success);
  const names = app.get({ action: 'getCandidates' }).data.map(c => [c.Candidate_ID, c.Full_Name, c.Primary_Email]);
  assert.deepEqual(names, [['CAN_1', 'CAN_1', 'one@example.test'], ['CAN_2', 'Changed', 'new@example.test']]);
});
