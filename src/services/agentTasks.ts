import { AssessmentSet, CONSOLIDATED_ASSESSMENTS, QuestionSetCode } from '../types';
import { assessmentName } from '../utils/attempts';
import { scoreDifferences } from '../utils/evaluation';
import { MessageSettings, renderMessage } from '../utils/invitations';
import { ProgressRow, progressRows } from '../utils/progress';
import { reviewQuestion } from '../utils/questionReview';
import { proposeSet, SetProposal } from '../utils/setBuilder';
import { ApiService, batchWindow } from './apiService';
import { AutomationService, DraftQuestion, newId, QuestionDraft, Usage } from './automationService';

export interface GenerateForm {
  assessmentId: string;
  setCode: QuestionSetCode;
  topic: string;
  difficulty: string;
  count: number;
  format: string;
  marks: number;
  language: string;
  secondsPerQuestion: number;
  instructions: string;
}

const publishedOrDraft = () => [
  ...ApiService.getQuestionBank().filter(q => q.Question_Status !== 'ARCHIVED').map(q => ({ id: q.Question_ID, text: q.Question_Text })),
  ...AutomationService.getState().drafts.filter(d => d.Status === 'DRAFT').map(d => ({ id: `draft ${d.Draft_ID}`, text: d.Question.Question_Text }))
];
const progress = () => progressRows({
  candidates: ApiService.getCandidates(), batches: ApiService.getBatches(), members: ApiService.getBatchCandidates(), attempts: ApiService.getAttempts(), logins: ApiService.getLogins()
});
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What each agent does. Every result waits for a person, and none of them rates a person. */
export const AgentTasks = {
  /** Asks for questions in small groups and keeps them as drafts. */
  generateDrafts(form: GenerateForm, onProgress: (done: number) => void, replace?: QuestionDraft): Promise<QuestionDraft[]> {
    return AutomationService.run('QUESTION_GENERATION', async runId => {
      const { ai } = AutomationService.getState();
      const usage: Usage = { calls: 0, input: 0, output: 0 };
      const saved: QuestionDraft[] = [];
      const known = publishedOrDraft();
      const size = Math.min(ai.maxQuestions, 10);
      let problem = '';
      // One extra round makes up for answers that came back short.
      for (let round = 0; saved.length < form.count && round < Math.ceil(form.count / size) + 1; round++) {
        try {
          const nearTopic = [
            ...saved.map(d => d.Question.Question_Text),
            ...ApiService.getQuestionBank(form.assessmentId).filter(q => q.Section_Name === form.topic).map(q => q.Question_Text)
          ].slice(0, 20);
          const reply = await AutomationService.generate({
            ...form, count: Math.min(size, form.count - saved.length), avoid: nearTopic, seed: (Date.now() % 9000) + round + 1
          });
          usage.calls += reply.usage.calls;
          usage.input += reply.usage.input;
          usage.output += reply.usage.output;
          const passageId = `PSG_${runId}_${round}`;
          const drafts = reply.questions.map(question => {
            const complete: DraftQuestion = {
              ...question, Set_Code: form.setCode, Marks: form.marks, ...(question.Passage_Text && { Passage_ID: passageId })
            };
            const check = reviewQuestion(complete, known);
            const id = replace?.Draft_ID || newId('DRF');
            known.push({ id: `draft ${id}`, text: complete.Question_Text });
            return { Draft_ID: id, Run_ID: runId, Status: 'DRAFT' as const, Question: complete, Check: check };
          });
          if (drafts.length === 0) throw new Error('The AI service sent no questions.');
          await AutomationService.saveDrafts(drafts);
          saved.push(...drafts);
          onProgress(saved.length);
        } catch (error: any) {
          const spent = error.data?.usage;
          if (spent) { usage.calls += spent.calls; usage.input += spent.input; usage.output += spent.output; }
          if (saved.length === 0) throw Object.assign(error, { data: { usage, provider: ai.provider, model: ai.model } });
          problem = error.message;
          break;
        }
      }
      return {
        value: saved, usage, provider: ai.provider, model: ai.model, items: saved.length, needsApproval: true,
        summary: `${plural(saved.length, 'draft')} for ${assessmentName(form.assessmentId)}, topic ${form.topic}${problem ? `. Stopped early: ${problem}` : ''}`
      };
    });
  },

  /** Repeats the rules and lets the AI solve each question without seeing the key. */
  validateDrafts(drafts: QuestionDraft[]): Promise<number> {
    return AutomationService.run('QUESTION_VALIDATION', async () => {
      const { ai } = AutomationService.getState();
      const usage: Usage = { calls: 0, input: 0, output: 0 };
      let doubts = 0;
      const known = publishedOrDraft();
      for (let i = 0; i < drafts.length; i += ai.maxQuestions) {
        const group = drafts.slice(i, i + ai.maxQuestions);
        try {
          const reply = await AutomationService.checkAnswers(group.map(d => ({ ...d.Question, id: d.Draft_ID })));
          usage.calls += reply.usage.calls;
          usage.input += reply.usage.input;
          usage.output += reply.usage.output;
          await AutomationService.saveDrafts(group.map(d => {
            const { answer = '', issue = '' } = reply.results.find(r => r.id === d.Draft_ID) || {};
            if (issue || answer !== d.Question.Correct_Answer) doubts++;
            return { ...d, Check: { ...reviewQuestion(d.Question, known.filter(k => k.id !== `draft ${d.Draft_ID}`)), ai: { answer, issue } } };
          }));
        } catch (error: any) {
          throw Object.assign(error, { data: { usage, provider: ai.provider, model: ai.model, ...error.data } });
        }
      }
      return { value: doubts, usage, provider: ai.provider, model: ai.model, items: drafts.length, summary: `${plural(drafts.length, 'draft')} checked, ${doubts} with doubts` };
    });
  },

  proposeSet(name: string, setCode: QuestionSetCode, counts: Record<string, number>): Promise<SetProposal & { runId: string }> {
    return AutomationService.run('SET_GENERATION', async runId => {
      const proposal = proposeSet(ApiService.getQuestionBank(), setCode, counts, runId);
      const short = proposal.papers.filter(p => p.found < p.wanted);
      return {
        value: { ...proposal, runId }, needsApproval: true, items: proposal.questions.length,
        summary: `${name}: ${proposal.papers.map(p => `${p.name} ${p.found}`).join(', ')}${short.length > 0 ? '. The bank has too few questions for some papers' : ''}`
      };
    });
  },

  /** Creates the proposed set after a person approved it. */
  async approveSet(name: string, setCode: QuestionSetCode, proposal: SetProposal & { runId: string }): Promise<AssessmentSet> {
    await AutomationService.reviewRun(proposal.runId, 'APPROVED');
    const set = ApiService.createAssessmentSet({ Set_Code: setCode, Set_Name: name, Description: 'Put together from the question bank', Status: 'ACTIVE' });
    const { errors } = ApiService.bulkImportQuestions(proposal.questions);
    if (errors.length > 0) throw new Error(errors.slice(0, 3).join(' '));
    return set;
  },

  /** Looks for records that need attention. It changes nothing. */
  checkCandidates(): Promise<string[]> {
    return AutomationService.run('CANDIDATE_MANAGEMENT', async () => {
      const rows = progress();
      const findings: string[] = [];
      const list = (text: string, found: ProgressRow[]) => {
        if (found.length > 0) findings.push(`${text}: ${found.length} (${found.slice(0, 5).map(r => r.candidate.Full_Name).join(', ')}${found.length > 5 ? ' and more' : ''})`);
      };
      const repeated = (key: (row: ProgressRow) => string) => {
        const seen = new Map<string, number>();
        rows.forEach(r => { const k = key(r); if (k) seen.set(k, (seen.get(k) || 0) + 1); });
        return rows.filter(r => (seen.get(key(r)) || 0) > 1);
      };
      list('Same email address', repeated(r => String(r.candidate.Primary_Email || '').trim().toLowerCase()));
      list('Same mobile number', repeated(r => String(r.candidate.Mobile_Number || '').replace(/\D/g, '').slice(-10)));
      list('No email address', rows.filter(r => !r.candidate.Primary_Email));
      list('Shortlisted, but not in a batch', rows.filter(r => r.isShortlisted && r.isActive && !r.batch));
      list('Deactivated, but still in a batch', rows.filter(r => !r.isActive && r.batch));
      list('In a batch, but never signed in', rows.filter(r => r.batch && r.isActive && !r.login));
      return { value: findings, items: rows.length, summary: `${plural(rows.length, 'candidate')} checked, ${plural(findings.length, 'finding')}` };
    });
  },

  /** Compares every score with its stored answers. It does not change a score. */
  checkScores(): Promise<string[]> {
    return AutomationService.run('EVALUATION', async () => {
      const { attempts } = await AutomationService.getScoreCheck();
      const names = new Map(ApiService.getCandidates().map(c => [c.Candidate_ID, c.Full_Name]));
      const { checked, missing, different } = scoreDifferences(ApiService.getAttempts(), attempts);
      const describe = (a: (typeof missing)[number]) => `${names.get(a.Candidate_ID) || a.Candidate_ID}, ${assessmentName(a.Assessment_ID)}`;
      const findings = [
        ...different.map(a => `${describe(a)}: the score is ${a.Score}, but the stored answers give ${Math.round(attempts[a.Attempt_ID].marks * 10) / 10}`),
        ...missing.map(a => `${describe(a)}: no answers are stored`)
      ];
      return { value: findings, items: checked, summary: `${plural(checked, 'submitted assessment')} checked, ${plural(findings.length, 'difference')}` };
    });
  },

  prepareMessages(type: 'INVITATION' | 'REMINDER', batchId: string, candidateIds: string[], settings: MessageSettings): Promise<{ candidateId: string; status: string; message?: string }[]> {
    return AutomationService.run('COMMUNICATION', async () => {
      const batch = ApiService.getBatches().find(b => b.Batch_ID === batchId);
      if (!batch) throw new Error('Choose a batch.');
      const { closes } = batchWindow(batch);
      if (closes < Date.now()) throw new Error('The assessment of this batch is already over.');
      const papers = ApiService.getSetConfig(batch.Set_Code);
      const people = new Map(ApiService.getCandidates().map(c => [c.Candidate_ID, c]));
      const messages = candidateIds.flatMap(id => {
        const candidate = people.get(id);
        if (!candidate) return [];
        const text = renderMessage(type, settings, { candidate, batch, papers, origin: window.location.origin });
        return [{ candidateId: id, batchId, type, ...text, ...(type === 'REMINDER' && { sendAfter: new Date(closes - settings.reminderHours * 3_600_000).toISOString() }) }];
      });
      const results = await AutomationService.prepareMessages(messages);
      const ready = results.filter(r => r.status === 'PREPARED').length;
      return {
        value: results, items: ready,
        summary: `${plural(ready, type === 'INVITATION' ? 'invitation' : 'reminder')} prepared for ${batch.Batch_Name}`
      };
    });
  },

  createBatchReport(batchId: string): Promise<void> {
    return AutomationService.run('REPORTING', async () => {
      const batch = ApiService.getBatches().find(b => b.Batch_ID === batchId);
      if (!batch) throw new Error('Choose a batch.');
      const rows = progress().filter(r => r.batch?.Batch_ID === batchId);
      if (rows.length === 0) throw new Error('This batch has no candidates.');
      // The PDF library is large, so it is loaded only when a report is made.
      const { ReportGenerator } = await import('./reportGenerator');
      ReportGenerator.generateBatchPdf(batch, rows);
      return { value: undefined, items: rows.length, summary: `Report of ${batch.Batch_Name} with ${plural(rows.length, 'candidate')}` };
    });
  }
};

export const standardCounts = (): Record<string, number> => Object.fromEntries(CONSOLIDATED_ASSESSMENTS.map(a => [a.assessmentId, a.totalQuestions]));
