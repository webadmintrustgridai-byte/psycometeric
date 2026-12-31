// Connected sample records, made through the same steps as real ones: 10 candidates, 10 batches, 10 sets,
// 10 approved questions per assessment, attempts, results, agent runs and messages. All names are invented.
import { openBrowser, settle } from './browser.mjs';

export const ADMIN = { role: 'admin', email: 'admin@example.test' };
const APT = 'ASM_APTITUDE', COM = 'ASM_COMPREHENSION', PSY = 'ASM_EI_SITUATIONAL';
const day = offset => new Date(Date.now() + 5.5 * 3600_000 + offset * 864e5).toISOString().slice(0, 10);
const NAMES = ['Anika Sample', 'Bharat Sample', 'Chitra Sample', 'Dev Sample', 'Esha Sample', 'Farid Sample', 'Gita Sample', 'Hari Sample', 'Ila Sample', 'Jai Sample'];
/** For each candidate: finished tests with the share of right answers, and a test that is still running. */
const PROGRESS = [[[COM, 0.9], [APT, 0.8], [PSY, 1]], [[COM, 0.5], [APT, 0.4], [PSY, 0.6]], [[COM, 0.7], [APT, 0.6]], [[COM, 0.3]], [[COM, 0.6]], [], null, null, null, null];
const RUNNING = 4, PAST = 7;

export async function loadSampleData(backend) {
  const must = (value, text) => { if (!value) throw new Error(`Sample data: ${text}`); return value; };
  let admin = await openBrowser(backend, ADMIN);
  const { ApiService: api, AutomationService: auto, AgentTasks: tasks } = admin;
  await api.pullAllFromGas();
  await auto.load();

  const people = NAMES.map((Full_Name, i) => ({
    Full_Name, Primary_Email: `${Full_Name.split(' ')[0].toLowerCase()}@example.test`, Mobile_Number: `90000000${10 + i}`, Date_of_Birth: `2004-0${(i % 9) + 1}-15`,
    College_Name: i % 2 ? 'Sample College North' : 'Sample College South', Department: i % 3 ? 'Computer Science' : 'Electronics', Degree: 'B.Tech', Academic_Year: '4th Year', College_ID_Number: `SMP-${i + 1}`
  }));
  await auto.importCandidates(people.slice(8), false, () => {});
  const ids = [...await auto.importCandidates(people.slice(0, 8), true, () => {}), ...await auto.importCandidates(people.slice(8), false, () => {})].map(r => r.Candidate_ID);
  must(new Set(ids).size === 10, '10 candidates');

  // Sets D to I come from the question bank. Set J gets the approved AI drafts.
  for (const letter of 'DEFGHI') {
    const proposal = await tasks.proposeSet(`Set ${letter}`, `SET_${letter}`, { [COM]: 10, [APT]: 10, [PSY]: 10 });
    await tasks.approveSet(`Set ${letter}`, `SET_${letter}`, proposal);
    await settle(60);
  }
  api.createAssessmentSet({ Set_Code: 'SET_J', Set_Name: 'Set J', Description: 'AI sample questions', Status: 'ACTIVE' });
  await settle();
  for (const [assessmentId, topic] of [[COM, 'Verb forms'], [APT, 'Profit and loss'], [PSY, 'Teamwork']]) {
    await tasks.generateDrafts({ assessmentId, setCode: 'SET_J', topic, difficulty: 'MEDIUM', count: 10, format: 'MCQ', marks: 1, language: 'English', secondsPerQuestion: 60, instructions: '' }, () => {});
  }
  const waiting = auto.getState().drafts.filter(d => d.Status === 'DRAFT');
  await tasks.validateDrafts(waiting);
  const reviewed = await auto.reviewDrafts(waiting.map(d => d.Draft_ID), 'APPROVED', { expertReviewer: 'Sample Reviewer (invented)', note: 'Sample data' });
  must(reviewed.filter(r => r.status === 'APPROVED').length === 30, `30 approved questions: ${JSON.stringify(reviewed.find(r => r.status !== 'APPROVED'))}`);
  await tasks.generateDrafts({ assessmentId: APT, setCode: 'SET_J', topic: 'Percentages', difficulty: 'EASY', count: 3, format: 'MCQ', marks: 1, language: 'English', secondsPerQuestion: 45, instructions: '' }, () => {});

  const config = admin.readConfig(api.getAssessmentSets().find(s => s.Set_Code === 'SET_D'));
  Object.assign(config[APT], { durationMinutes: 20, passPercent: 40, randomize: true });
  config[COM].passPercent = 40;
  api.updateAssessmentSet('SET_D', { Config_JSON: JSON.stringify(config) });
  await settle();
  await auto.saveVersion('SET_D', 'Sample version');

  const batches = [...'DEFGHIJABC'].map((letter, i) => api.createBatch({
    Batch_Name: `Sample batch ${i + 1}`, Laboratory_Name: `Lab ${(i % 3) + 1}`, Maximum_Capacity: 20, Set_Code: `SET_${letter}`, Status: 'ACTIVE',
    Assessment_Date: day(i > PAST ? i : -1), End_Date: day(i > PAST ? i + 1 : 2), Start_Time: '09:00', End_Time: '18:00'
  }));
  batches.forEach((batch, i) => api.assignCandidatesToBatch(batch.Batch_ID, [ids[i]]));
  await settle(200);

  for (const [i, tests] of PROGRESS.entries()) {
    if (!tests) continue;
    const id = ids[i];
    const person = await openBrowser(backend, { role: 'candidate', appRecordId: id, email: people[i].Primary_Email });
    person.ApiService.logAudit(id, 'CANDIDATE', 'CANDIDATE_LOGIN', 'CANDIDATE', id, 'Candidate logged in');
    await person.ApiService.pullAllFromGas();
    const take = async (assessmentId, share, isSubmitted) => {
      const attempt = await person.ApiService.openAssessment(id, assessmentId);
      const questions = person.ApiService.getTestQuestions(assessmentId, attempt.Set_Code, attempt.Attempt_ID);
      questions.forEach((q, n) => {
        if (n === questions.length - 1 && share < 0.9) return;
        // Questions of the sheet come without a key, so their first option is taken.
        const right = q.Correct_Answer || 'A';
        person.ApiService.saveResponse({ attemptId: attempt.Attempt_ID, candidateId: id, assessmentId, questionId: q.Question_ID, selectedAnswer: n < questions.length * share ? right : right === 'B' ? 'C' : 'B' });
      });
      if (isSubmitted) person.ApiService.submitAssessmentAttempt(attempt.Attempt_ID, 'MANUAL');
      else await person.ApiService.sendAnswers(attempt.Attempt_ID);
      await settle();
    };
    for (const [assessmentId, share] of tests) await take(assessmentId, share, true);
    if (i === RUNNING) await take(APT, 0.4, false);
  }

  // The batch of the eighth candidate closes without them.
  admin = await openBrowser(backend, ADMIN);
  await admin.ApiService.pullAllFromGas();
  await admin.AutomationService.load();
  const settings = admin.withDefaults({ supportEmail: 'help@example.test', supportPhone: '90000 00000' });
  await admin.AutomationService.saveMessageSettings(settings);
  for (const [i, batch] of batches.entries()) await admin.AgentTasks.prepareMessages('INVITATION', batch.Batch_ID, [ids[i]], settings);
  const invitations = admin.AutomationService.getState().messages.map(m => m.Message_ID);
  await admin.AutomationService.reviewMessages(invitations.slice(0, 8), 'APPROVED');
  await admin.AutomationService.sendMessages(invitations.slice(0, 6));
  for (const i of [2, 3]) await admin.AgentTasks.prepareMessages('REMINDER', batches[i].Batch_ID, [ids[i]], settings);
  admin.ApiService.updateBatch(batches[PAST].Batch_ID, { Assessment_Date: day(-3), End_Date: day(-2) });
  await settle();
  await admin.AgentTasks.checkCandidates();
  await admin.AgentTasks.checkScores();
  await admin.AgentTasks.createBatchReport(batches[0].Batch_ID);
  // One run fails on purpose, so the history shows what that looks like.
  await admin.AgentTasks.createBatchReport('NOT_A_BATCH').catch(() => {});
  return { ids, people, batches };
}
