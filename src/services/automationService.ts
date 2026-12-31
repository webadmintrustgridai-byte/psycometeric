import { useSyncExternalStore } from 'react';
import { Candidate, QuestionBankItem, QuestionSetCode } from '../types';
import { MessageSettings } from '../utils/invitations';
import { QuestionReview } from '../utils/questionReview';
import { ApiService } from './apiService';
import { centralAuth } from './central-client';

export type AgentId =
  | 'QUESTION_GENERATION' | 'QUESTION_VALIDATION' | 'SET_GENERATION' | 'CANDIDATE_MANAGEMENT' | 'EVALUATION' | 'COMMUNICATION' | 'REPORTING';

export interface Agent {
  Agent_ID: AgentId;
  Agent_Name: string;
  Uses_AI: boolean;
  Status: 'ACTIVE' | 'INACTIVE';
  Settings: { monthlyTokenLimit?: number };
}

export interface AgentRun {
  Run_ID: string;
  Agent_ID: AgentId;
  Started_At: string;
  Finished_At: string;
  Status: 'SUCCESS' | 'FAILED';
  Summary: string;
  Error?: string;
  Provider?: string;
  Model?: string;
  API_Calls: number;
  Input_Tokens: number;
  Output_Tokens: number;
  Items: number;
  Approval_Status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NOT_NEEDED';
  Approved_By?: string;
  Approved_At?: string;
}

export type DraftQuestion = Omit<QuestionBankItem, 'Question_ID' | 'Question_Status'> & { Estimated_Seconds?: number };
export interface QuestionDraft {
  Draft_ID: string;
  Run_ID: string;
  Status: 'DRAFT' | 'APPROVED' | 'REJECTED';
  Question: DraftQuestion;
  Check: QuestionReview & { ai?: { answer: string; issue: string } };
  Question_ID?: string;
  Reviewed_By?: string;
  Reviewed_At?: string;
  Review_Note?: string;
  Expert_Reviewer?: string;
  Created_At?: string;
}

export interface SetVersion {
  Version_ID: string;
  Set_Code: QuestionSetCode;
  Version: number;
  Note: string;
  Config_JSON: string;
  Questions: { id: string; assessment: string; key: string; marks: number }[];
  Saved_By: string;
  Saved_At: string;
}

export interface CandidateMessage {
  Message_ID: string;
  Message_Type: 'INVITATION' | 'REMINDER';
  Batch_ID: string;
  Candidate_ID: string;
  Recipient_Email: string;
  Subject: string;
  Body: string;
  Status: 'PREPARED' | 'APPROVED' | 'SENT' | 'TEST_NOT_SENT' | 'FAILED' | 'CANCELLED' | 'NOT_NEEDED';
  Send_After: string;
  Prepared_At: string;
  Approved_By: string;
  Approved_At: string;
  Sent_At: string;
  Error: string;
}

export interface AutomationState {
  isLoaded: boolean;
  isLoading: boolean;
  problem: string;
  agents: Agent[];
  runs: AgentRun[];
  drafts: QuestionDraft[];
  versions: SetVersion[];
  messages: CandidateMessage[];
  messageSettings: Partial<MessageSettings>;
  messageMode: 'TEST' | 'LIVE';
  ai: { provider: string; model: string; isReady: boolean; problem: string; maxQuestions: number };
}

export interface Usage { calls: number; input: number; output: number }
export interface RunResult<T> {
  value: T;
  summary: string;
  items?: number;
  needsApproval?: boolean;
  usage?: Usage;
  provider?: string;
  model?: string;
}

let state: AutomationState = {
  isLoaded: false, isLoading: false, problem: '', agents: [], runs: [], drafts: [], versions: [], messages: [], messageSettings: {}, messageMode: 'TEST',
  ai: { provider: '', model: '', isReady: false, problem: '', maxQuestions: 10 }
};
const listeners = new Set<() => void>();
const update = (changes: Partial<AutomationState>) => {
  state = { ...state, ...changes };
  listeners.forEach(listener => listener());
};
const parse = <T>(text: unknown, fallback: T): T => {
  try {
    return (JSON.parse(String(text)) as T) ?? fallback;
  } catch {
    return fallback;
  }
};

export const useAutomation = (): AutomationState =>
  useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => state);

let sequence = 0;
export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36).toUpperCase()}${(sequence++ % 1296).toString(36).toUpperCase().padStart(2, '0')}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

const chunks = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

class CallError extends Error {
  constructor(message: string, readonly data?: any) { super(message); }
}

/** Unlike the sheet sync, these changes wait for the answer, because the next step depends on it. */
async function call(action: string, payload: Record<string, unknown> = {}): Promise<any> {
  const reply = await centralAuth.sheet({ action, ...payload });
  if (reply.error === 'INVALID_ACTION') throw new CallError('The Google Apps Script must be updated to version 6.1 first.');
  if (!reply.success) throw new CallError(reply.message || 'This did not work. Please try again.', reply.data);
  if (reply.queued) throw new CallError('Saved, but the Google Sheet is busy. The change appears here in a few minutes. Please do not repeat it.');
  return reply.data ?? {};
}

export interface ImportResult { email: string; status: 'CREATED' | 'EXISTING' | 'REFUSED'; Candidate_ID?: string; message?: string; account?: string }

export const AutomationService = {
  getState: () => state,

  async load(): Promise<void> {
    if (state.isLoading) return;
    update({ isLoading: true });
    try {
      const [data, ai] = await Promise.all([call('getAutomationData'), call('getAiStatus')]);
      const number = (value: unknown) => Number(value) || 0;
      update({
        isLoaded: true, problem: '', ai,
        agents: data.agents,
        runs: data.runs.map((row: any) => ({ ...row, API_Calls: number(row.API_Calls), Input_Tokens: number(row.Input_Tokens), Output_Tokens: number(row.Output_Tokens), Items: number(row.Items) })),
        drafts: data.drafts.map((row: any) => ({ ...row, Question: parse(row.Question_JSON, {}), Check: { problems: [], warnings: [], ...parse(row.Check_JSON, {}) } })),
        versions: data.versions.map((row: any) => ({ ...row, Version: number(row.Version), Questions: parse(row.Questions_JSON, []) })),
        messages: data.messages,
        messageSettings: data.messageSettings,
        messageMode: data.messageMode
      });
    } catch (error: any) {
      update({ problem: error.message });
    } finally {
      update({ isLoading: false });
    }
  },

  /** The tokens an agent has used since the first day of this month. */
  tokensThisMonth(agentId?: AgentId): number {
    const month = new Date().toISOString().slice(0, 7);
    return state.runs.filter(r => (!agentId || r.Agent_ID === agentId) && r.Started_At.startsWith(month))
      .reduce((sum, r) => sum + r.Input_Tokens + r.Output_Tokens, 0);
  },

  requireAgent(agentId: AgentId): Agent {
    const agent = state.agents.find(a => a.Agent_ID === agentId);
    if (!agent) throw new Error(state.problem || 'The agents are still loading. Please try again in a moment.');
    if (agent.Status !== 'ACTIVE') throw new Error(`The ${agent.Agent_Name} is switched off. Switch it on under AI Agents.`);
    const limit = agent.Settings.monthlyTokenLimit;
    if (agent.Uses_AI && limit && this.tokensThisMonth(agentId) >= limit) {
      throw new Error(`The ${agent.Agent_Name} has reached its monthly limit of ${limit.toLocaleString('en-IN')} tokens.`);
    }
    return agent;
  },

  /** Runs the work of an agent and keeps it in the history, also when it fails. */
  async run<T>(agentId: AgentId, work: (runId: string) => Promise<RunResult<T>>): Promise<T> {
    this.requireAgent(agentId);
    const runId = newId('RUN');
    const started = new Date().toISOString();
    const save = (fields: Partial<AgentRun>) => call('saveAgentRun', {
      run: { Run_ID: runId, Agent_ID: agentId, Started_At: started, Finished_At: new Date().toISOString(), API_Calls: 0, Input_Tokens: 0, Output_Tokens: 0, Items: 0, ...fields }
    });
    const spent = (source?: { usage?: Usage; provider?: string; model?: string } | null) => ({
      Provider: source?.provider || 'Rules', Model: source?.model || '',
      API_Calls: source?.usage?.calls || 0, Input_Tokens: source?.usage?.input || 0, Output_Tokens: source?.usage?.output || 0
    });
    let result: RunResult<T>;
    try {
      result = await work(runId);
    } catch (error: any) {
      await save({ Status: 'FAILED', Summary: 'Did not finish', Error: String(error.message || error).slice(0, 500), Approval_Status: 'NOT_NEEDED', ...spent(error.data) }).catch(() => {});
      await this.load();
      throw error;
    }
    await save({ Status: 'SUCCESS', Summary: result.summary, Items: result.items || 0, Approval_Status: result.needsApproval ? 'PENDING' : 'NOT_NEEDED', ...spent(result) });
    await this.load();
    return result.value;
  },

  reviewRun: async (runId: string, decision: 'APPROVED' | 'REJECTED') => {
    await call('reviewAgentRun', { runId, decision });
    await AutomationService.load();
  },
  saveAgent: async (agent: Agent) => {
    await call('saveAgent', { agentId: agent.Agent_ID, agentStatus: agent.Status, settings: agent.Settings });
    await AutomationService.load();
  },

  // ---- Candidates ----

  /** Adds people in small groups. Reports after each group, and what happened to every row. */
  async importCandidates(people: Partial<Candidate>[], shortlist: boolean, onProgress: (done: number) => void): Promise<ImportResult[]> {
    const importId = newId('IMP');
    const results: ImportResult[] = [];
    let done = 0;
    for (const [index, group] of chunks(people, 10).entries()) {
      try {
        const data = await call('importCandidates', {
          importId: `${importId}_${index}`,
          candidates: group.map(person => ({ ...person, ...(shortlist && { Application_Status: 'SHORTLISTED' }) }))
        });
        results.push(...data.results);
      } catch (error: any) {
        results.push(...group.map(person => ({ email: person.Primary_Email || '', status: 'REFUSED' as const, message: error.message })));
      }
      done += group.length;
      onProgress(done);
    }
    await ApiService.pullAllFromGas();
    return results;
  },
  async setCandidateStatus(candidateIds: string[], changes: { accountStatus?: 'ACTIVE' | 'INACTIVE'; applicationStatus?: 'SHORTLISTED' | 'REGISTERED' }): Promise<void> {
    await call('setCandidateStatus', { candidateIds, ...changes });
    await ApiService.pullAllFromGas();
  },

  // ---- Questions ----
  generate: (payload: Record<string, unknown>): Promise<{ questions: DraftQuestion[]; provider: string; model: string; usage: Usage }> => call('generateQuestions', payload),
  checkAnswers: (questions: (DraftQuestion & { id: string })[]): Promise<{ results: { id: string; answer: string; issue: string }[]; provider: string; model: string; usage: Usage }> =>
    // The key is left out, so the check does not simply repeat it.
    call('checkAnswers', { questions: questions.map(({ id, Question_Text, Option_A, Option_B, Option_C, Option_D, Passage_Text }) => ({ id, Question_Text, Option_A, Option_B, Option_C, Option_D, Passage_Text })) }),
  saveDrafts: (drafts: Pick<QuestionDraft, 'Draft_ID' | 'Run_ID' | 'Question' | 'Check'>[]) => call('saveQuestionDrafts', { drafts }),
  async reviewDrafts(draftIds: string[], decision: 'APPROVED' | 'REJECTED', details: { note?: string; expertReviewer?: string }): Promise<{ draftId: string; status: string; message?: string }[]> {
    const data = await call('reviewQuestionDraft', { draftIds, decision, ...details });
    await Promise.all([this.load(), ApiService.pullAllFromGas()]);
    return data.results;
  },
  async saveVersion(setCode: QuestionSetCode, note: string): Promise<number> {
    const questions = ApiService.getQuestionBank('ALL', setCode).filter(q => q.Question_Status === 'PUBLISHED')
      .map(q => ({ id: q.Question_ID, assessment: q.Assessment_ID, key: q.Correct_Answer, marks: q.Marks || 1 }));
    const data = await call('saveSetVersion', { setCode, note, questions });
    await Promise.all([this.load(), ApiService.pullAllFromGas()]);
    return data.version;
  },
  getScoreCheck: (): Promise<{ attempts: Record<string, { marks: number; answered: number; questions: number }> }> => call('getScoreCheck'),

  // ---- Messages ----
  async prepareMessages(messages: { candidateId: string; batchId: string; type: string; subject: string; body: string; sendAfter?: string }[]): Promise<{ candidateId: string; status: string; message?: string }[]> {
    const results = [];
    for (const group of chunks(messages, 50)) results.push(...(await call('prepareMessages', { messages: group })).results);
    return results;
  },
  async reviewMessages(messageIds: string[], decision: 'APPROVED' | 'CANCELLED'): Promise<void> {
    await call('reviewMessages', { messageIds, decision });
    await this.load();
  },
  async sendMessages(messageIds: string[]): Promise<{ mode: string; counts: Record<string, number> }> {
    const total: { mode: string; counts: Record<string, number> } = { mode: state.messageMode, counts: {} };
    for (const group of chunks(messageIds, 25)) {
      const data = await call('sendMessages', { messageIds: group });
      total.mode = data.mode;
      for (const [status, count] of Object.entries(data.counts as Record<string, number>)) total.counts[status] = (total.counts[status] || 0) + count;
    }
    await this.load();
    return total;
  },
  async saveMessageSettings(settings: MessageSettings): Promise<void> {
    await call('saveMessageSettings', { settings });
    await this.load();
  }
};
