// AI questions, agents, messages and the figures of the dashboard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, openBrowser, settle } from './support/browser.mjs';
import { ADMIN, answerAndSubmit, APT, COM, newBatch, office, people, PSY, signIn } from './support/office.mjs';

const form = (extra = {}) => ({ assessmentId: APT, setCode: 'SET_A', topic: 'Percentages', difficulty: 'EASY', count: 12, format: 'MCQ', marks: 1, language: 'English', secondsPerQuestion: 60, instructions: '', ...extra });

test('AI questions stay drafts until a person approves them, and the key never reaches a candidate', async () => {
  const { backend, admin, api, auto, add, rows } = await office();
  const drafts = await admin.AgentTasks.generateDrafts(form(), () => {});
  assert.equal(drafts.length, 12);
  assert.equal(new Set(drafts.map(d => d.Question.Question_Text)).size, 12);
  assert.ok(drafts.every(d => d.Check.problems.length === 0), JSON.stringify(drafts.map(d => d.Check.problems)));
  assert.equal(rows('DB_6_Question_Bank').length, 0, 'nothing is published');
  assert.equal(await admin.AgentTasks.validateDrafts(auto.getState().drafts), 0);
  const [ok, no, edited] = auto.getState().drafts.map(d => d.Draft_ID);

  const target = auto.getState().drafts.find(d => d.Draft_ID === edited);
  await auto.saveDrafts([{ ...target, Question: { ...target.Question, Option_A: target.Question.Option_B } }]);
  const results = await auto.reviewDrafts([ok, edited], 'APPROVED', {});
  assert.equal(results.find(r => r.draftId === ok).status, 'APPROVED');
  assert.match(results.find(r => r.draftId === edited).message, /same/);
  await auto.reviewDrafts([no], 'REJECTED', {});
  const [question, ...more] = rows('DB_6_Question_Bank');
  assert.equal(more.length, 0);
  assert.match(question.Source, /admin@example.test/);
  assert.equal(question.Topic_Tags, 'Percentages');
  assert.match((await auto.reviewDrafts([ok], 'APPROVED', {}))[0].message, /already/);
  assert.equal(api.getQuestionBank(APT, 'SET_A').length, 31);

  const again = await admin.AgentTasks.generateDrafts(form({ count: 1 }), () => {}, auto.getState().drafts.find(d => d.Draft_ID === edited));
  assert.equal(again[0].Draft_ID, edited);
  assert.equal(rows('DB_22_AI_Question_Drafts').length, 12);

  const [one] = await add(1);
  const batch = api.createBatch(newBatch({ Set_Code: 'SET_A' }));
  api.assignCandidatesToBatch(batch.Batch_ID, [one]);
  await settle();
  const reply = (await backend.handle({ role: 'candidate', appRecordId: one }, { action: 'getCandidatePortal' })).body;
  const mine = reply.data.questions.find(q => q.Question_ID === question.Question_ID);
  assert.ok(mine.Question_Text);
  assert.ok(!('Correct_Answer' in mine) && !('Explanation' in mine) && !('Source' in mine));

  const person = await signIn(backend, one);
  await person.ApiService.pullAllFromGas();
  const attempt = person.ApiService.startAssessmentAttempt(one, APT);
  await settle();
  answerAndSubmit(person, attempt, { [question.Question_ID]: question.Correct_Answer });
  await settle();
  assert.equal(rows('DB_8_Assessment_Attempts')[0].Score, 1, 'the server marks it');
});

test('a changed browser cannot raise the marks of a question whose key is in the sheet', async () => {
  const { backend, api, add, send, rows } = await office();
  const [one] = await add(1);
  await send({ action: 'createQuestion', question: { Question_ID: 'Q1', Assessment_ID: APT, Set_Code: 'SET_B', Section_Name: 'S', Question_Text: 'x', Option_A: '1', Option_B: '2', Option_C: '3', Option_D: '4', Correct_Answer: 'C', Marks: 1, Question_Status: 'PUBLISHED' } });
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one]);
  await settle();
  const user = { role: 'candidate', appRecordId: one };
  await backend.handle(user, { action: 'startAssessment', attempt: { Attempt_ID: 'T1', Candidate_ID: one, Assessment_ID: APT, Set_Code: 'SET_B', Start_Timestamp: new Date().toISOString(), Duration_Seconds: 1800 } });
  const item = { questionId: 'Q1', selectedAnswer: 'A', correctAnswer: 'A', isCorrect: true, marksAwarded: 50 };
  await backend.handle(user, { action: 'submitAssessment', attemptId: 'T1', candidateId: one, assessmentId: APT, setCode: 'SET_B', score: 999, totalMarks: 1, totalQuestions: 1, answeredQuestions: 1, questionBreakdown: [item, item], sectionResults: [] });
  assert.equal(rows('DB_8_Assessment_Attempts')[0].Score, 0);
});

test('psychometric drafts need a named professional', async () => {
  const { admin, auto, rows } = await office();
  await admin.AgentTasks.generateDrafts(form({ assessmentId: PSY, topic: 'Teamwork', count: 2 }), () => {});
  const ids = auto.getState().drafts.map(d => d.Draft_ID);
  assert.match((await auto.reviewDrafts(ids, 'APPROVED', {}))[0].message, /professional/);
  assert.equal(rows('DB_6_Question_Bank').length, 0);
  assert.ok((await auto.reviewDrafts(ids, 'APPROVED', { expertReviewer: 'Dr Sample' })).every(r => r.status === 'APPROVED'));
  assert.equal(rows('DB_22_AI_Question_Drafts')[0].Expert_Reviewer, 'Dr Sample');
});

test('rules find repeated and unusable questions', () => {
  const good = { Assessment_ID: APT, Question_Text: 'What is 5% of Rs 200?', Option_A: '10', Option_B: '20', Option_C: '30', Option_D: '40', Correct_Answer: 'A', Explanation: 'x', Topic_Tags: 't' };
  assert.deepEqual(app.reviewQuestion(good, []), { problems: [], warnings: [] });
  assert.match(app.reviewQuestion(good, [{ id: 'Q7', text: 'what is 5% of  Rs. 200' }]).problems[0], /Q7/);
  assert.match(app.reviewQuestion(good, [{ id: 'Q8', text: 'What is 15% of Rs 900?' }]).warnings[0], /Q8/);
  assert.match(app.reviewQuestion({ ...good, Option_B: '10' }, []).problems[0], /same/);
  assert.match(app.reviewQuestion({ ...good, Option_D: 'All of the above' }, []).warnings[0], /other options/);
  assert.match(app.reviewQuestion({ ...good, Assessment_ID: PSY, Option_Weights: { A: 2, B: 5, C: 1, D: 1 } }, []).problems[0], /highest/);
});

test('agents can be switched off and limited, and every run is kept, failed ones too', async () => {
  const { admin, auto, send, rows, backend } = await office();
  const agent = id => auto.getState().agents.find(a => a.Agent_ID === id);
  assert.equal(auto.getState().agents.length, 7);
  await auto.saveAgent({ ...agent('QUESTION_GENERATION'), Status: 'INACTIVE' });
  await assert.rejects(admin.AgentTasks.generateDrafts(form(), () => {}), /switched off/);
  assert.match((await send({ action: 'saveQuestionDrafts', drafts: [{ Draft_ID: 'D1', Question: { Assessment_ID: APT } }] })).message, /switched off/, 'the sheet checks it too');
  await auto.saveAgent({ ...agent('QUESTION_GENERATION'), Status: 'ACTIVE', Settings: { monthlyTokenLimit: 1000 } });
  await send({ action: 'saveAgentRun', run: { Run_ID: 'R1', Agent_ID: 'QUESTION_GENERATION', Started_At: new Date().toISOString(), Status: 'SUCCESS', Input_Tokens: 900, Output_Tokens: 200, Approval_Status: 'APPROVED' } });
  assert.equal(rows('DB_24_AI_Agent_Runs')[0].Approval_Status, 'NOT_NEEDED', 'a run cannot approve itself');
  await auto.load();
  await assert.rejects(admin.AgentTasks.generateDrafts(form(), () => {}), /monthly limit/);
  await auto.saveAgent({ ...agent('QUESTION_GENERATION'), Settings: {} });
  await assert.rejects(admin.AgentTasks.generateDrafts(form({ topic: '' }), () => {}), /topic/);
  assert.deepEqual([auto.getState().runs[0].Status, auto.getState().runs[0].Error], ['FAILED', 'Enter a topic.']);
  assert.match((await send({ action: 'saveAgent', agentId: 'REPORTING', settings: { apiKey: 'x' } })).message, /server/);
  process.env.AI_PROVIDER = '';
  assert.match((await send({ action: 'generateQuestions', assessmentId: APT, topic: 'x' })).message, /not set up/);
  process.env.AI_PROVIDER = 'mock';
  assert.equal((await backend.handle({ role: 'candidate', appRecordId: 'x' }, { action: 'generateQuestions' })).status, 403);
});

test('a new set is put together from the bank and created only after approval', async () => {
  const { admin, api, auto, rows } = await office();
  const counts = { [COM]: 10, [APT]: 12, [PSY]: 8 };
  const proposal = await admin.AgentTasks.proposeSet('Set D', 'SET_D', counts);
  assert.deepEqual(proposal.papers.map(p => [p.found, p.wanted]), proposal.papers.map(p => [counts[p.assessmentId], counts[p.assessmentId]]));
  assert.equal(new Set(proposal.questions.map(q => q.Question_ID)).size, 30);
  assert.ok(proposal.questions.filter(q => q.Passage_ID).every(q => q.Passage_Text));
  assert.equal(auto.getState().runs[0].Approval_Status, 'PENDING');
  assert.ok(!rows('DB_17_Assessment_Sets').some(r => r.Set_Code === 'SET_D'));
  await admin.AgentTasks.approveSet('Set D', 'SET_D', proposal);
  await settle(80);
  await api.pullAllFromGas();
  assert.equal(rows('DB_6_Question_Bank').filter(r => r.Set_Code === 'SET_D').length, 30);
  assert.equal(api.getTestQuestions(APT, 'SET_D').length, 12);
  // Placeholder text is never copied, and a question that two sets share comes only once.
  const next = await admin.AgentTasks.proposeSet('Set E', 'SET_E', { [COM]: 60, [APT]: 60, [PSY]: 60 });
  assert.ok(next.questions.length > 60);
  assert.ok(!next.questions.some(q => /^\[Set C Question/.test(q.Question_Text)));
  for (const id of [COM, APT, PSY]) {
    const texts = next.questions.filter(q => q.Assessment_ID === id).map(q => q.Question_Text);
    assert.equal(new Set(texts).size, texts.length, id);
  }
  assert.equal(auto.getState().runs.find(r => r.Run_ID === proposal.runId).Approved_By, ADMIN.email);
});

test('invitations: prepared, approved, processed in test mode, and nobody receives an email', async () => {
  const { backend, admin, api, auto, add, rows, send } = await office();
  const [one, two, three] = await add(3);
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one, two]);
  await settle();
  const settings = admin.withDefaults({ supportEmail: 'help@example.test' });
  const result = await admin.AgentTasks.prepareMessages('INVITATION', batch.Batch_ID, [one, two, three], settings);
  assert.deepEqual(result.map(r => r.status), ['PREPARED', 'PREPARED', 'SKIPPED']);
  const [message] = rows('DB_25_Communications');
  for (const part of ['Person 1', 'Morning', 'https://test.example/assessment/set-b', '30 minutes', 'help@example.test', '23:59', 'do not know your password, ask us']) assert.ok(message.Body.includes(part), part);
  assert.ok(!message.Body.includes('{{'));
  const ids = rows('DB_25_Communications').map(r => r.Message_ID);
  assert.deepEqual((await send({ action: 'sendMessages', messageIds: ids })).data.counts.TEST_NOT_SENT, 0, 'approval comes first');
  await auto.reviewMessages(ids, 'APPROVED');
  assert.deepEqual((await auto.sendMessages(ids)).counts.TEST_NOT_SENT, 2);
  assert.ok(rows('DB_25_Communications').every(r => r.Status === 'TEST_NOT_SENT' && !r.Sent_At));
  await admin.AgentTasks.prepareMessages('INVITATION', batch.Batch_ID, [one], settings);
  assert.equal(rows('DB_25_Communications').length, 2, 'a waiting message is replaced');
  assert.equal(backend.app.emails.length, 0);
  assert.match((await send({ action: 'saveMessageSettings', settings: { reminderHours: 0 } })).message, /between/);
});

test('live mode sends approved messages once, and reminders skip people who are done', async () => {
  const { backend, admin, api, auto, add, rows } = await office();
  const [one, two] = await add(2);
  backend.app.context.PropertiesService.getScriptProperties().setProperty('CANDIDATE_EMAIL_MODE', 'LIVE');
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one, two]);
  await settle();
  const settings = admin.withDefaults({ reminderHours: 100 });
  await admin.AgentTasks.prepareMessages('INVITATION', batch.Batch_ID, [one], settings);
  const ids = () => rows('DB_25_Communications').map(r => r.Message_ID);
  await auto.reviewMessages(ids(), 'APPROVED');
  assert.equal((await auto.sendMessages(ids())).counts.SENT, 1);
  assert.equal((await auto.sendMessages(ids())).counts.SENT, 0);
  assert.equal(backend.app.emails.length, 1);
  assert.match((await admin.AgentTasks.prepareMessages('INVITATION', batch.Batch_ID, [one], settings))[0].message, /already been sent/);

  await admin.AgentTasks.prepareMessages('REMINDER', batch.Batch_ID, [one, two], settings);
  const sheet = backend.app.sheet('DB_8_Assessment_Attempts');
  for (const id of [APT, COM, PSY]) {
    const row = { Attempt_ID: `X_${id}`, Candidate_ID: one, Assessment_ID: id, Attempt_Status: 'COMPLETED' };
    sheet.appendRow(sheet.rows[0].map(name => row[name] ?? ''));
  }
  await auto.reviewMessages(ids(), 'APPROVED');
  backend.app.context.sendDueMessages();
  const reminders = rows('DB_25_Communications').filter(r => r.Message_Type === 'REMINDER');
  assert.deepEqual(reminders.map(r => r.Status).sort(), ['NOT_NEEDED', 'SENT']);
  assert.equal(backend.app.emails.length, 2);
});

test('the figures of the dashboard follow the stored records and the filters', () => {
  const now = Date.parse('2026-12-31T06:00:00Z');
  const batch = (id, extra) => ({ Batch_ID: id, Batch_Name: id, Set_Code: 'SET_A', Assessment_Date: '2026-12-31', End_Date: '2026-12-31', Start_Time: '09:00', End_Time: '18:00', ...extra });
  const attempt = (c, a, status, minutes = 30) => ({ Attempt_ID: `${c}${a}`, Candidate_ID: c, Assessment_ID: a, Attempt_Status: status, Start_Timestamp: '2026-12-31T05:50:00Z', End_Timestamp_Deadline: new Date(now + minutes * 60_000).toISOString() });
  const rows = app.progressRows({
    candidates: ['A', 'B', 'C', 'D', 'E'].map(id => ({ Candidate_ID: id, Full_Name: id, Registration_Status: 'APPROVED', Application_Status: id < 'D' ? 'SHORTLISTED' : '' })),
    batches: [batch('B1'), batch('B2', { Assessment_Date: '2026-12-29', End_Date: '2026-12-30', Set_Code: 'SET_B' })],
    members: [['A', 'B1'], ['B', 'B1'], ['C', 'B1'], ['D', 'B2']].map(([Candidate_ID, Batch_ID]) => ({ Candidate_ID, Batch_ID })),
    attempts: [attempt('A', APT, 'COMPLETED'), attempt('A', COM, 'TIME_EXPIRED'), attempt('A', PSY, 'COMPLETED'), attempt('B', APT, 'IN_PROGRESS'), attempt('C', APT, 'IN_PROGRESS', -30), attempt('D', APT, 'COMPLETED')],
    logins: { A: { first: 'x', last: 'x', count: 1 } }
  }, now);
  const s = app.summarise(rows);
  assert.deepEqual([s.total, s.shortlisted, s.withBatch, s.loggedIn, s.notLoggedIn, s.notStarted, s.inProgress, s.one, s.two, s.all], [5, 3, 4, 1, 4, 1, 3, 1, 0, 1]);
  assert.deepEqual([s.expired, s.pending], [3, 8], 'one ran out of time, two were missed in the closed batch');
  assert.equal(s.byAssessment.find(a => a.id === APT).percent, 50);
  assert.deepEqual(s.byBatch.map(b => [b.batch.Batch_ID, b.percent]), [['B2', 33], ['B1', 33]]);
  const count = filter => app.filterRows(rows, filter).length;
  assert.deepEqual([count({ batchId: 'B1' }), count({ setCode: 'SET_B' }), count({ date: '2026-12-30' }), count({ completion: '3' }), count({ completion: 'EXPIRED' }), count({ assessmentId: APT, completion: '1' })], [3, 1, 1, 1, 2, 2]);
});

test('score and record checks report problems and change nothing', async () => {
  const { backend, admin, api, add, rows } = await office();
  const [one] = await add(2);
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one]);
  await settle();
  const person = await signIn(backend, one);
  await person.ApiService.pullAllFromGas();
  const attempt = person.ApiService.startAssessmentAttempt(one, APT);
  const questions = person.ApiService.getTestQuestions(APT, 'SET_B', attempt.Attempt_ID);
  await settle();
  answerAndSubmit(person, attempt, Object.fromEntries(questions.map(q => [q.Question_ID, q.Correct_Answer])));
  await settle();
  const boss = await openBrowser(backend, ADMIN);
  await boss.ApiService.pullAllFromGas();
  await boss.AutomationService.load();
  assert.deepEqual(await boss.AgentTasks.checkScores(), []);
  const sheet = backend.app.sheet('DB_8_Assessment_Attempts');
  sheet.getRange(2, sheet.rows[0].indexOf('Score') + 1).setValue(7);
  await boss.ApiService.pullAllFromGas();
  assert.match((await boss.AgentTasks.checkScores())[0], /score is 7.*give 30/);
  assert.equal(rows('DB_8_Assessment_Attempts')[0].Score, 7);
  assert.ok((await boss.AgentTasks.checkCandidates()).some(text => text.startsWith('Shortlisted, but not in a batch: 1')));
  void admin;
});
