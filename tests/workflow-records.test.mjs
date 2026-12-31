// Upload, sets, batches, access and scoring.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { app, openBrowser, settle } from './support/browser.mjs';
import { ADMIN, answerAndSubmit, APT, COM, day, newBatch, office, people, signIn } from './support/office.mjs';

test('a candidate file is read from CSV and Excel, and every row gets a clear result', () => {
  const rows = app.parseCsv(['Name,E-mail,Mobile No,DOB', 'Asha,ASHA@example.test,9000000001,15/08/2004', 'Ravi,asha@example.test,9000000002,02-01-2005',
    'No Mail,,9000000003,2004-01-01', 'Old Friend,old@example.test,9000000009,01/01/2003', 'Bad Date,bad@example.test,9000000004,31/02/2004', 'Same Phone,phone@example.test,+91 90000 00009,38214'].join('\n'));
  const known = [{ Candidate_ID: 'CAN_1', Full_Name: 'Old Friend', Primary_Email: 'Old@example.test', Mobile_Number: '9000000009' }];
  const result = app.reviewImport(rows, known);
  assert.deepEqual(result.map(r => r.status), ['NEW', 'PROBLEM', 'PROBLEM', 'EXISTING', 'PROBLEM', 'NEW']);
  assert.equal(result[0].person.Date_of_Birth, '2004-08-15');
  assert.equal(result[3].candidateId, 'CAN_1');
  assert.match(result[1].notes[0], /row 2/);
  assert.match(result[5].notes[0], /same mobile/);
  assert.equal(result[5].person.Date_of_Birth, '2004-08-15', 'the day number of Excel');
  assert.throws(() => app.reviewImport([['Name'], ['x']], []), /Email/);
  assert.ok(app.reviewImport(app.TEMPLATE_ROWS, []).every(r => r.status === 'NEW'), 'the template is valid');

  const xlsx = zipSync({
    'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="A" sheetId="1" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId3" Type="x" Target="worksheets/sheet7.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Name</t></si><si><r><t>A &amp; </t></r><r><t xml:space="preserve">B</t></r></si></sst>'),
    'xl/worksheets/sheet7.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>DOB</t></is></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"/><c r="C3"><v>38214</v></c></row></sheetData></worksheet>')
  });
  assert.deepEqual(app.parseXlsx(xlsx), [['Name', '', 'DOB'], ['A & B', '', '38214']]);
  assert.throws(() => app.parseXlsx(new Uint8Array([1, 2, 3])), /could not be read/);
});

test('75 of 130 registered people are shortlisted by upload, and nobody gets a new ID or a changed account', async () => {
  const { add, auto, api, rows, backend } = await office();
  const first = await auto.importCandidates(people(130), false, () => {});
  assert.equal(first.filter(r => r.status === 'CREATED').length, 130);
  assert.equal(new Set(first.map(r => r.Candidate_ID)).size, 130);
  const before = new Map(rows('DB_1_Candidates').map(r => [r.Primary_Email, r]));
  const second = await auto.importCandidates(people(75).map(p => ({ ...p, Full_Name: 'Changed', Mobile_Number: '1' })), true, () => {});
  assert.ok(second.every(r => r.status === 'EXISTING'));
  const after = rows('DB_1_Candidates');
  assert.equal(after.length, 130);
  assert.ok(after.every(r => r.Candidate_ID === before.get(r.Primary_Email).Candidate_ID && r.Full_Name === before.get(r.Primary_Email).Full_Name && r.Mobile_Number === before.get(r.Primary_Email).Mobile_Number));
  assert.equal(after.filter(r => r.Application_Status === 'SHORTLISTED').length, 75);
  assert.equal(backend.app.emails.length, 0);
  // A later sync from the registration form leaves both decisions alone.
  await auto.setCandidateStatus([after[0].Candidate_ID], { accountStatus: 'INACTIVE' });
  backend.app.post({ action: 'syncCandidate', candidate: { email: after[0].Primary_Email, fullName: 'Person 1', applicationStatus: 'Registered', accountStatus: 'ACTIVE' } });
  const [person] = rows('DB_1_Candidates');
  assert.deepEqual([person.Account_Status, person.Application_Status], ['INACTIVE', 'SHORTLISTED']);
  void add; void api;
});

test('one failed group does not stop the others, and account problems are reported', async () => {
  const { auto } = await office({ openAccount: async ({ email }) => { if (email === 'person3@example.test') return { candidateId: null, status: 'failed' }; return { candidateId: `acc-${email}`, status: 'exists' }; } });
  const result = await auto.importCandidates([...people(12), { Full_Name: 'X', Primary_Email: 'broken' }], false, () => {});
  assert.equal(result.filter(r => r.status === 'CREATED').length, 12);
  assert.equal(result.find(r => r.email === 'person3@example.test').account, 'failed');
  assert.equal(result.at(-1).status, 'REFUSED');
});

test('set settings decide questions, minutes and marks, for the candidate too', async () => {
  const { backend, admin, api, add, rows } = await office();
  const [one, two] = await add(2);
  const config = admin.readConfig(api.getAssessmentSets().find(s => s.Set_Code === 'SET_B'));
  config[APT] = { ...config[APT], questionCount: 10, durationMinutes: 20, marksPerQuestion: 2, passPercent: 40, randomize: true };
  api.updateAssessmentSet('SET_B', { Config_JSON: JSON.stringify(config) });
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one, two]);
  await settle();
  const minutes = id => rows('DB_7_Assessment_Assignments').find(r => r.Candidate_ID === id && r.Assessment_ID === APT).Duration_Minutes;
  assert.equal(minutes(one), 20);

  const seen = [];
  for (const id of [one, two]) {
    const person = await signIn(backend, id);
    await person.ApiService.pullAllFromGas();
    const attempt = person.ApiService.startAssessmentAttempt(id, APT);
    const questions = person.ApiService.getTestQuestions(APT, 'SET_B', attempt.Attempt_ID);
    seen.push(questions.map(q => q.Question_ID).join());
    assert.equal(questions.length, 10);
    assert.equal(attempt.Total_Marks, 20);
    assert.equal(person.ApiService.getTestQuestions(APT, 'SET_B', attempt.Attempt_ID).map(q => q.Question_ID).join(), seen.at(-1), 'the same after a refresh');
    await settle();
    answerAndSubmit(person, attempt, Object.fromEntries(questions.slice(0, 5).map(q => [q.Question_ID, q.Correct_Answer])));
    await settle();
  }
  assert.notEqual(seen[0], seen[1], 'mixed for each candidate');
  const attempt = rows('DB_8_Assessment_Attempts')[0];
  assert.deepEqual([attempt.Score, attempt.Total_Marks, attempt.Answered_Questions], [10, 20, 5]);

  const boss = await openBrowser(backend, ADMIN);
  await boss.ApiService.pullAllFromGas();
  const [a] = boss.ApiService.getAttempts();
  const result = boss.evaluate(a, boss.ApiService.getAllResults(), boss.ApiService.getSetConfig('SET_B')[APT]);
  assert.deepEqual([result.correct, result.incorrect, result.unanswered, result.percent, result.reachedPassMark], [5, 0, 5, 50, true]);
});

test('a set cannot change during a test, and extra time for one person survives a new duration', async () => {
  const { backend, api, add, send, rows, admin } = await office();
  const [one, two] = await add(2);
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one, two]);
  await settle();
  await send({ action: 'adminOverrideAssessment', candidateId: two, assessmentId: APT, options: { durationMinutes: 45 } });
  const save = minutes => { const c = admin.readConfig({}); c[APT].durationMinutes = minutes; return send({ action: 'updateAssessmentSet', set: { ...api.getAssessmentSets().find(s => s.Set_Code === 'SET_B'), Config_JSON: JSON.stringify(c) } }); };
  assert.equal((await save(25)).success, true);
  const minutes = id => Number(rows('DB_7_Assessment_Assignments').find(r => r.Candidate_ID === id && r.Assessment_ID === APT).Duration_Minutes);
  assert.deepEqual([minutes(one), minutes(two)], [25, 45]);
  const person = await signIn(backend, one);
  await person.ApiService.pullAllFromGas();
  person.ApiService.startAssessmentAttempt(one, COM);
  await settle();
  const refused = await save(35);
  assert.equal(refused.success, false);
  assert.match(refused.message, /taking this set/);
});

test('versions keep the questions and the key of a set', async () => {
  const { auto, rows, admin } = await office();
  assert.equal(await auto.saveVersion('SET_A', 'First'), 1);
  assert.equal(await auto.saveVersion('SET_A', 'Second'), 2);
  const [latest] = auto.getState().versions;
  assert.deepEqual([latest.Version, latest.Note, latest.Questions.length, latest.Saved_By], [2, 'Second', 90, ADMIN.email]);
  assert.ok(latest.Questions.every(q => /^[ABCD]$/.test(q.key)));
  assert.equal(rows('DB_17_Assessment_Sets').find(r => r.Set_Code === 'SET_A').Version, 2);
  void admin;
});

test('a batch over several days: dates, set availability, moving people and a changed set', async () => {
  const { api, add, send, rows, admin } = await office();
  const [one, two] = await add(2);
  assert.throws(() => api.createBatch(newBatch({ End_Date: day(-1) })), /end time/i);
  const morning = api.createBatch(newBatch());
  const evening = api.createBatch(newBatch({ Batch_Name: 'Evening', Set_Code: 'SET_A' }));
  api.assignCandidatesToBatch(morning.Batch_ID, [one, two]);
  assert.throws(() => api.assignCandidatesToBatch(evening.Batch_ID, [one]), /batch/i);
  api.assignCandidatesToBatch(evening.Batch_ID, [one], true);
  await settle();
  assert.deepEqual(rows('DB_19_Batch_Candidates').map(r => [r.Candidate_ID, r.Batch_ID]).sort(), [[one, evening.Batch_ID], [two, morning.Batch_ID]].sort());
  assert.equal(rows('DB_7_Assessment_Assignments').filter(r => r.Candidate_ID === one && r.Set_Code === 'SET_A').length, 3);
  assert.equal(rows('DB_18_Batches')[0].End_Date, day(1));

  api.updateBatch(morning.Batch_ID, { Set_Code: 'SET_C' });
  await settle();
  assert.ok(rows('DB_7_Assessment_Assignments').filter(r => r.Candidate_ID === two).every(r => r.Set_Code === 'SET_C'));

  await send({ action: 'updateAssessmentSet', set: { ...api.getAssessmentSets().find(s => s.Set_Code === 'SET_A'), Available_From: day(0), Available_To: day(3) } });
  const late = await send({ action: 'createBatch', batch: { ...newBatch({ Set_Code: 'SET_A', End_Date: day(9) }), Batch_ID: 'B_LATE' } });
  assert.match(late.message, /available/);
  assert.equal(admin.events.length, 0, 'the sheet accepted every change of the screens');
});

test('only an active candidate with an open batch can start', async () => {
  const { backend, api, add, auto } = await office();
  const [one, two] = await add(2);
  const batch = api.createBatch(newBatch());
  api.assignCandidatesToBatch(batch.Batch_ID, [one]);
  await settle();
  await auto.setCandidateStatus([one], { accountStatus: 'INACTIVE' });
  for (const [id, reason] of [[one, /closed/], [two, /batch/]]) {
    const person = await signIn(backend, id);
    await person.ApiService.pullAllFromGas();
    const dashboard = person.ApiService.getCandidateDashboard(id);
    assert.ok(dashboard.assessments.every(a => a.status !== 'AVAILABLE'));
    assert.equal(dashboard.isClosed, id === one);
    const reply = await backend.handle({ role: 'candidate', appRecordId: id }, { action: 'startAssessment', attempt: { Attempt_ID: `T_${id}`, Candidate_ID: id, Assessment_ID: APT, Set_Code: 'SET_B', Start_Timestamp: new Date().toISOString() } });
    assert.equal(reply.body.success, false);
    assert.match(reply.body.message, reason);
  }
});
