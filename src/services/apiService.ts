/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * apiService.ts - Comprehensive 14-Table Data Access Layer & Google Apps Script Sync
 */

import {
  Candidate,
  AssessmentMaster,
  QuestionBankItem,
  Question,
  ScoreRecord,
  FinalReport,
  User,
  AuthSession,
  AuthLog,
  Role,
  VoluntaryDisclosureConsent,
  AcademicProfileRecord,
  CandidateFullAcademicProfile,
  EntranceExamRecord,
  CandidateActivitiesRecord,
  AssessmentAssignment,
  AssessmentAttempt,
  AssessmentResponse,
  AssessmentResult,
  CandidateVideoProfile,
  AdminUser,
  SystemConfiguration,
  SystemAuditLog,
  QuestionSetCode,
  EmailAlertRecord,
  EmailAlertType,
  AssessmentSet,
  AssessmentBatch,
  BatchCandidate,
  CandidateDashboard,
  CandidateLogin,
  CandidateAssessmentStatus,
  CONSOLIDATED_ASSESSMENTS
} from '../types';
import {
  INITIAL_CANDIDATES,
  INITIAL_USERS,
  INITIAL_ADMIN_USERS,
  INITIAL_ASSESSMENT_MASTER,
  INITIAL_QUESTION_BANK,
  INITIAL_ACADEMIC_PROFILES,
  INITIAL_ENTRANCE_EXAMS,
  INITIAL_CANDIDATE_ACTIVITIES,
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTEMPTS,
  INITIAL_QUESTIONS
} from '../data/initialSeedData';
import { ADMIN_ALERT_EMAIL } from '../config';
import { ScoringEngine } from './scoringEngine';
import { readConfig, selectPaper, SetConfig } from '../utils/setConfig';
import { AuthenticatorSetup, centralAuth, CentralReply, CentralStepName, CentralUser } from './central-client';

const STORAGE_KEYS = {
  CANDIDATES: 'tg_db_1_candidates_v5',
  ACADEMIC_PROFILES: 'tg_db_2_academic_profiles_v5',
  ACTIVITIES: 'tg_db_3_activities_v5',
  ENTRANCE_EXAMS: 'tg_db_4_entrance_exams_v5',
  ASSESSMENTS: 'tg_db_5_assessments_v5',
  QUESTIONS: 'tg_db_6_questions_v7',
  ASSIGNMENTS: 'tg_db_7_assignments_v5',
  ATTEMPTS: 'tg_db_8_attempts_v5',
  RESPONSES: 'tg_db_9_responses_v5',
  RESULTS: 'tg_db_10_results_v5',
  VIDEOS: 'tg_db_11_videos_v5',
  ADMIN_USERS: 'tg_db_12_admin_users_v5',
  CONFIG: 'tg_db_13_config_v5',
  AUDIT_LOGS: 'tg_db_14_audit_logs_v5',
  EMAIL_ALERTS: 'tg_db_15_email_alerts_v5',
  ACTIVE_SESSION: 'tg_active_session_v5',
  CONSENTS: 'tg_consents_v5',
  SYNC_QUEUE: 'tg_sync_queue_v1',
  ASSESSMENT_LIVE_STATE: 'tg_assessment_live_state_v5'
  ,ASSESSMENT_SETS: 'tg_assessment_sets_v1'
  ,BATCHES: 'tg_assessment_batches_v1'
  ,BATCH_CANDIDATES: 'tg_batch_candidates_v1'
  ,UPLOADED_BATCHES: 'tg_uploaded_batches_v1'
  ,CLOCK_OFFSET: 'tg_clock_offset_v1'
  ,TEST_VIEW: 'tg_test_view_v1'
  ,LOGINS: 'tg_candidate_logins_v1'
};

// Automatic cleanup of legacy cached seed data
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('tg_') && !Object.values(STORAGE_KEYS).includes(k)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
}

/** Holds what the browser's storage has no room for, until the page is closed. */
const overflow = new Map<string, string>();

function loadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = overflow.get(key) ?? localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(fallback));
      return fallback;
    }
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function saveStorage<T>(key: string, data: T): void {
  const text = JSON.stringify(data);
  try {
    localStorage.setItem(key, text);
    overflow.delete(key);
  } catch (e) {
    overflow.set(key, text);
    console.error('Failed saving storage for key: ' + key, e);
  }
}

/** The time on the server. The clock of a lab computer may be wrong. */
export const serverNow = (): number => Date.now() + (Number(loadStorage(STORAGE_KEYS.CLOCK_OFFSET, 0)) || 0);

/** Batch dates and times are in India time, on every computer. */
export const indiaTime = (date: string, time: string): number => new Date(`${date}T${time}:00+05:30`).getTime();

/** When the assessment of a batch opens and closes. */
export const batchWindow = (batch: Pick<AssessmentBatch, 'Assessment_Date' | 'Start_Time' | 'End_Date' | 'End_Time'>) => ({
  opens: indiaTime(batch.Assessment_Date, batch.Start_Time),
  closes: indiaTime(batch.End_Date || batch.Assessment_Date, batch.End_Time)
});

/** For example "2026-12-31, 09:00 to 12:00", or both dates when they differ. */
export const windowText = (batch: Pick<AssessmentBatch, 'Assessment_Date' | 'Start_Time' | 'End_Date' | 'End_Time'>): string =>
  batch.End_Date && batch.End_Date !== batch.Assessment_Date
    ? `${batch.Assessment_Date} ${batch.Start_Time} to ${batch.End_Date} ${batch.End_Time}`
    : `${batch.Assessment_Date}, ${batch.Start_Time} to ${batch.End_Time}`;

export const indiaToday = (): string => new Date(serverNow() + 5.5 * 3600_000).toISOString().slice(0, 10);

export const isFinished = (attempt?: { Attempt_Status: string }): boolean =>
  attempt?.Attempt_Status === 'COMPLETED' || attempt?.Attempt_Status === 'TIME_EXPIRED';

/** Which answer belongs to each question, by question ID. */
export type AnswerMap = Record<string, 'A' | 'B' | 'C' | 'D' | ''>;

export type SyncProblem = { action: string; message: string; attemptId?: string };

/** Tells the open screen about a change the server refused. */
export const SYNC_REFUSED_EVENT = 'tg-sync-refused';

export type PullResult = {
  success: boolean;
  count: number;
  /** The deployed Google Apps Script does not know the combined reads yet. */
  isOutdated?: boolean;
  message?: string;
};

const writesInFlight = new Set<Promise<unknown>>();
/** Counts changes that a list being downloaded at the same time may not contain yet. */
let changeCount = 0;
let flushInProgress: Promise<void> | null = null;
/** Until when the sheet may lack a change that the server saved but could not pass on. */
let sheetBehindUntil = 0;
let savesSingleAnswers = false;
let pullInProgress: Promise<PullResult> | null = null;

const startReplies = new Map<string, Promise<CentralReply | undefined>>();
const submitReplies = new Map<string, Promise<CentralReply | undefined>>();
const answerSaves = new Map<string, { timer: ReturnType<typeof setTimeout>; lastSent: number }>();

/** The sign-in ended. The change is kept and sent after the person signs in again. */
const isSignedOut = (reply: CentralReply): boolean =>
  !reply.success && /authentication required|sign in again/i.test(reply.message || '');

const wait = (ms: number) => new Promise<undefined>(resolve => setTimeout(resolve, ms));
const FIRST_SAVE_MS = 3_000;
/** Spread out, so that a full lab does not save at the same moment. */
const nextSaveMs = () => 40_000 + Math.random() * 20_000;

const byStartTime = (attempts: AssessmentAttempt[]): AssessmentAttempt[] =>
  [...attempts].sort((a, b) => new Date(a.Start_Timestamp).getTime() - new Date(b.Start_Timestamp).getTime());

/** Counts per option (A to D, or NONE), for everyone and for the higher and lower scoring halves. */
export type ItemStatistics = Record<'all' | 'top' | 'bottom', Partial<Record<'A' | 'B' | 'C' | 'D' | 'NONE', number>>>;

type PendingSync = { owner: string; body: Record<string, any> };

function checkBatch(batch: Omit<AssessmentBatch, 'Batch_ID' | 'Created_At' | 'Updated_At'>, members = 0): void {
  if (!batch.Batch_Name.trim()) throw new Error('Enter a batch name.');
  if (!(batch.Maximum_Capacity >= 1)) throw new Error('Maximum capacity must be at least 1.');
  if (batch.Maximum_Capacity < members) throw new Error(`This batch already has ${members} candidates.`);
  if (!batch.Assessment_Date) throw new Error('Choose the assessment date.');
  const { opens, closes } = batchWindow(batch);
  if (!(closes > opens)) throw new Error('The end time must be after the start time.');
}

export const ApiService = {
  // ==========================================
  // GOOGLE APPS SCRIPT SYNC
  // ==========================================
  sanitizeForGas(value: any): any {
    if (typeof value === 'string') {
      if (value.startsWith('data:') && value.length > 1000) {
        return '[Uploaded Base64 File Attached Locally]';
      }
      if (value.length > 45000) {
        return value.slice(0, 45000) + '... [truncated]';
      }
      return value;
    }
    if (Array.isArray(value)) {
      return value.map(item => this.sanitizeForGas(item));
    }
    if (value && typeof value === 'object') {
      const clean: Record<string, any> = {};
      for (const k of Object.keys(value)) {
        clean[k] = this.sanitizeForGas(value[k]);
      }
      return clean;
    }
    return value;
  },

  /** Sends a change to the server, which saves it in Supabase and then in Google Sheets. */
  async syncToGas(action: string, payload: any): Promise<CentralReply | undefined> {
    const owner = this.getCurrentSession()?.user.User_ID;
    if (!owner) return undefined;
    const body = { action, ...this.sanitizeForGas(payload) };
    const isChange = action !== 'logAuditEvent';
    if (isChange) changeCount++;
    const request = centralAuth.sheet(body);
    if (isChange) {
      writesInFlight.add(request);
      void request.finally(() => writesInFlight.delete(request));
    }
    const reply = await request;
    if (reply.isTemporary || (isSignedOut(reply) && action !== 'startAssessment')) {
      const queue = loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []);
      // Only the newest answers of an attempt matter.
      const kept = queue.filter(item => !(action === 'saveAssessmentResponses' &&
        item.body.action === action && item.body.attemptId === body.attemptId));
      saveStorage(STORAGE_KEYS.SYNC_QUEUE, [...kept, { owner, body }].slice(-500));
    } else {
      if (!reply.success) this.reportRefusal(body, reply);
      if (reply.queued && isChange) sheetBehindUntil = Date.now() + 90_000;
      await this.flushSyncQueue();
    }
    return reply;
  },

  reportRefusal(body: Record<string, any>, reply: CentralReply): void {
    console.warn(`[Sync] ${body.action} was refused:`, reply.message);
    // An older Apps Script does not know every action. The portal shows that once, not for each change.
    if (reply.error === 'INVALID_ACTION' || typeof window === 'undefined' || !window.dispatchEvent) return;
    const detail: SyncProblem = {
      action: body.action,
      message: reply.message || 'The change was not accepted.',
      attemptId: body.attempt?.Attempt_ID || body.attemptId
    };
    window.dispatchEvent(new CustomEvent(SYNC_REFUSED_EVENT, { detail }));
  },

  /** How many changes this browser still has to send. */
  getWaitingCount(): number {
    const owner = this.getCurrentSession()?.user.User_ID;
    return loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []).filter(item => item.owner === owner).length;
  },

  /** Sends again what could not be sent while the connection was down. */
  flushSyncQueue(): Promise<void> {
    flushInProgress ??= this.flushOnce().finally(() => {
      flushInProgress = null;
    });
    return flushInProgress;
  },

  async flushOnce(): Promise<void> {
    const owner = this.getCurrentSession()?.user.User_ID;
    if (!owner) return;
    const read = () => loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []);
    for (let item = read().find(i => i.owner === owner); item; item = read().find(i => i.owner === owner)) {
      const reply = await centralAuth.sheet(item.body);
      if (reply.isTemporary || isSignedOut(reply)) return;
      // Removed only now, so a page that closes while sending does not lose the change.
      const sent = JSON.stringify(item);
      const queue = read();
      const index = queue.findIndex(i => JSON.stringify(i) === sent);
      if (index !== -1) saveStorage(STORAGE_KEYS.SYNC_QUEUE, queue.filter((_, i) => i !== index));
      if (!reply.success) this.reportRefusal(item.body, reply);
      if (reply.queued) sheetBehindUntil = Date.now() + 90_000;
    }
  },

  /**
   * Downloads what the signed-in person may see. The administrator receives everything,
   * a candidate only their own batch, attempts and saved answers.
   */
  pullAllFromGas(): Promise<PullResult> {
    pullInProgress ??= this.pullOnce().finally(() => {
      pullInProgress = null;
    });
    return pullInProgress;
  },

  async pullOnce(): Promise<PullResult> {
    const session = this.getCurrentSession();
    if (typeof window === 'undefined' || !session) return { success: false, count: 0 };
    const isAdmin = session.user.Role !== 'CANDIDATE';

    for (let attempt = 0; attempt < 3; attempt++) {
      // A list made before a change arrived would undo that change on the screen.
      await Promise.allSettled([...writesInFlight]);
      await this.flushSyncQueue();
      if (this.getWaitingCount() > 0) {
        return { success: false, count: 0, message: 'Some changes are waiting for the connection.' };
      }
      if (Date.now() < sheetBehindUntil) {
        return { success: false, count: 0, message: 'The Google Sheet is still receiving the latest changes.' };
      }
      const changesBefore = changeCount;
      const askedAt = Date.now();
      const reply = await centralAuth.sheet({ action: isAdmin ? 'getAdminSnapshot' : 'getCandidatePortal' });
      if (this.getCurrentSession()?.user.User_ID !== session.user.User_ID) return { success: false, count: 0 };
      if (reply.error === 'INVALID_ACTION') return this.pullCandidatesOnly();
      if (!reply.success || !reply.data) return { success: false, count: 0, message: reply.message };
      if (changesBefore !== changeCount) continue;

      const offset = new Date(reply.data.serverTime).getTime() - (askedAt + Date.now()) / 2;
      const known = Number(loadStorage(STORAGE_KEYS.CLOCK_OFFSET, 0)) || 0;
      // Small differences come from the network, not from the clock.
      if (Math.abs(offset - known) > 10_000) saveStorage(STORAGE_KEYS.CLOCK_OFFSET, Math.round(offset));

      if (isAdmin) return this.applyAdminSnapshot(reply.data);
      return this.applyCandidatePortal(session.candidateId || session.user.User_ID, reply.data);
    }
    return { success: false, count: 0, message: 'Changes are still being saved.' };
  },

  /** The only read that Apps Script versions before 6.0 know. */
  async pullCandidatesOnly(): Promise<PullResult> {
    const json = await centralAuth.sheet({ action: 'getCandidates' });
    if (!json.success || !Array.isArray(json.data)) return { success: false, count: 0, isOutdated: true, message: json.message };
    this.mergeCandidates(json.data);
    return { success: true, count: json.data.length, isOutdated: true };
  },

  applyAdminSnapshot(data: any): PullResult {
    const localRows = new Map<string, Candidate>(this.getCandidates().map(c => [c.Candidate_ID, c]));
    saveStorage(STORAGE_KEYS.CANDIDATES, data.candidates.map((row: Candidate) => ({ ...localRows.get(row.Candidate_ID), ...row })));
    this.applyLiveState(data.liveState);
    this.applyQuestionEdits(data.questions);

    // Batches and sets made before they were kept in the sheet are sent there once.
    const uploaded = loadStorage<string[]>(STORAGE_KEYS.UPLOADED_BATCHES, []);
    const isNew = (id: string, rows: any[], key: string) => !uploaded.includes(id) && !rows.some(row => row[key] === id);
    const localSets = this.getAssessmentSets().filter(set => isNew(set.Set_ID, data.sets, 'Set_ID'));
    const localBatches = this.getBatches().filter(batch => isNew(batch.Batch_ID, data.batches, 'Batch_ID'));
    const localIds = localBatches.map(batch => batch.Batch_ID);
    const localMembers = this.getBatchCandidates().filter(row =>
      localIds.includes(row.Batch_ID) && !data.batchCandidates.some((other: BatchCandidate) => other.Candidate_ID === row.Candidate_ID));

    saveStorage(STORAGE_KEYS.ASSESSMENT_SETS, [...data.sets, ...localSets]);
    saveStorage(STORAGE_KEYS.BATCHES, [...data.batches, ...localBatches]);
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, [...data.batchCandidates, ...localMembers]);
    saveStorage(STORAGE_KEYS.ASSIGNMENTS, [
      ...data.assignments,
      ...this.getAssignments().filter(row => localMembers.some(member => member.Candidate_ID === row.Candidate_ID) &&
        !data.assignments.some((other: AssessmentAssignment) => other.Candidate_ID === row.Candidate_ID && other.Assessment_ID === row.Assessment_ID))
    ]);
    saveStorage(STORAGE_KEYS.ATTEMPTS, byStartTime(data.attempts));
    saveStorage(STORAGE_KEYS.RESULTS, data.results);
    saveStorage(STORAGE_KEYS.LOGINS, data.logins || {});

    if (localSets.length > 0 || localBatches.length > 0) {
      saveStorage(STORAGE_KEYS.UPLOADED_BATCHES, [...uploaded, ...localSets.map(set => set.Set_ID), ...localIds]);
      void this.uploadLocalBatches(localSets, localBatches, localMembers);
    }
    return { success: true, count: data.candidates.length };
  },

  async uploadLocalBatches(sets: AssessmentSet[], batches: AssessmentBatch[], members: BatchCandidate[]): Promise<void> {
    for (const set of sets) await this.syncToGas('createAssessmentSet', { set });
    for (const batch of batches) {
      const rows = members.filter(row => row.Batch_ID === batch.Batch_ID);
      // A closed batch accepts nobody, so it is closed again after its candidates are in it.
      const isClosed = batch.Status !== 'ACTIVE' && rows.length > 0;
      await this.syncToGas('createBatch', { batch: isClosed ? { ...batch, Status: 'ACTIVE' } : batch });
      if (rows.length === 0) continue;
      await this.syncToGas('assignCandidatesToBatch', this.assignmentRequest(batch, rows.map(row => row.Candidate_ID)));
      for (const status of ['PRESENT', 'ABSENT'] as const) {
        const candidateIds = rows.filter(row => row.Attendance_Status === status).map(row => row.Candidate_ID);
        if (candidateIds.length > 0) {
          await this.syncToGas('markCandidateAttendance', { batchId: batch.Batch_ID, candidateIds, status });
        }
      }
      if (isClosed) await this.syncToGas('updateBatch', { batch });
    }
  },

  applyCandidatePortal(candidateId: string, data: any): PullResult {
    const isOwn = (row: { Candidate_ID: string }) => row.Candidate_ID === candidateId;
    this.applyLiveState(data.liveState);
    this.applyQuestionEdits(data.questions);
    // Replacing whole lists also removes what an earlier user of this computer left behind.
    // An older Apps Script does not send the set. The standard settings apply then.
    if (data.set) saveStorage(STORAGE_KEYS.ASSESSMENT_SETS, [data.set]);
    if (data.accountStatus) this.mergeCandidates([{ Candidate_ID: candidateId, Account_Status: data.accountStatus }]);
    saveStorage(STORAGE_KEYS.BATCHES, data.batch ? [data.batch] : []);
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, data.batchCandidate ? [data.batchCandidate] : []);
    saveStorage(STORAGE_KEYS.ASSIGNMENTS, data.assignments);

    const local = this.getAttempts().filter(isOwn);
    const merged = data.attempts.map((remote: AssessmentAttempt) => {
      const mine = local.find(row => row.Attempt_ID === remote.Attempt_ID);
      // Submitted here, but the submission has not reached the sheet yet.
      if (mine && isFinished(mine) && remote.Attempt_Status === 'IN_PROGRESS') return mine;
      return { ...mine, Score: mine?.Score ?? 0, ...remote };
    });
    const onlyHere = local.filter(row => !data.attempts.some((remote: AssessmentAttempt) => remote.Attempt_ID === row.Attempt_ID));
    const attempts: AssessmentAttempt[] = byStartTime([...merged, ...onlyHere]);
    saveStorage(STORAGE_KEYS.ATTEMPTS, attempts);

    const responses = loadStorage<AssessmentResponse[]>(STORAGE_KEYS.RESPONSES, []).filter(isOwn);
    for (const attempt of attempts.filter(row => row.Attempt_Status === 'IN_PROGRESS')) {
      const saved = (data.drafts?.[attempt.Attempt_ID] || {}) as AnswerMap;
      for (const [questionId, answer] of Object.entries(saved)) {
        if (responses.some(row => row.Attempt_ID === attempt.Attempt_ID && row.Question_ID === questionId)) continue;
        responses.push({
          Response_ID: `RSP_${attempt.Attempt_ID}_${questionId}`,
          Attempt_ID: attempt.Attempt_ID,
          Candidate_ID: candidateId,
          Assessment_ID: attempt.Assessment_ID,
          Question_ID: questionId,
          Selected_Answer: answer,
          Marks_Awarded: 0,
          Answer_Timestamp: attempt.Start_Timestamp
        });
      }
    }
    saveStorage(STORAGE_KEYS.RESPONSES, responses);
    saveStorage(STORAGE_KEYS.RESULTS, loadStorage<AssessmentResult[]>(STORAGE_KEYS.RESULTS, []).filter(isOwn));
    return { success: true, count: 1 };
  },

  applyLiveState(liveState: Record<string, boolean> = {}): void {
    saveStorage(STORAGE_KEYS.ASSESSMENT_LIVE_STATE, { ...this.getAssessmentLiveState(), ...liveState });
  },

  /** Puts the administrator's edits from the sheet over the questions the app was delivered with. */
  applyQuestionEdits(rows: any[] = []): void {
    const bank = new Map(INITIAL_QUESTION_BANK.map(q => [q.Question_ID, q]));
    for (const row of rows) {
      const id = String(row.Question_ID);
      const filled = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== '' && value !== null));
      const question = { Set_Code: 'SET_A', Marks: 1, ...bank.get(id), ...filled, Question_ID: id } as QuestionBankItem;
      if (question.Question_Status === 'ARCHIVED' || (question.Question_Text && question.Option_A)) {
        bank.set(id, question);
      }
    }
    saveStorage(STORAGE_KEYS.QUESTIONS, [...bank.values()]);
  },

  mergeCandidates(remoteRows: any[]): void {
    const local = loadStorage<Candidate[]>(STORAGE_KEYS.CANDIDATES, []);
    const map = new Map<string, Candidate>();
    local.forEach(c => {
      if (c.Candidate_ID) map.set(c.Candidate_ID, c);
    });
    remoteRows.forEach((remote: any) => {
      if (remote.Candidate_ID) {
        map.set(remote.Candidate_ID, {
          ...map.get(remote.Candidate_ID),
          ...remote
        });
      }
    });
    saveStorage(STORAGE_KEYS.CANDIDATES, Array.from(map.values()));
  },

  // ---- Administrator reads on request ----

  /** Marks and exam scores as stored in the sheet. Null when they could not be read. */
  async fetchCandidateRecord(candidateId: string): Promise<{ academic: AcademicProfileRecord[]; exams: EntranceExamRecord[] } | null> {
    const reply = await centralAuth.sheet({ action: 'getCandidateRecord', candidateId });
    if (!reply.success || !reply.data) return null;
    const { academic, exams } = reply.data;
    const others = <T extends { Candidate_ID: string }>(rows: T[]) => rows.filter(row => row.Candidate_ID !== candidateId);
    saveStorage(STORAGE_KEYS.ACADEMIC_PROFILES, [...others(loadStorage<AcademicProfileRecord[]>(STORAGE_KEYS.ACADEMIC_PROFILES, [])), ...academic]);
    saveStorage(STORAGE_KEYS.ENTRANCE_EXAMS, [...others(loadStorage<EntranceExamRecord[]>(STORAGE_KEYS.ENTRANCE_EXAMS, [])), ...exams]);
    return { academic, exams };
  },

  /** How often each option was chosen, by question ID. Null when it could not be read. */
  async fetchItemStatistics(): Promise<Record<string, ItemStatistics> | null> {
    const reply = await centralAuth.sheet({ action: 'getItemStatistics' });
    return reply.success && reply.data?.items ? reply.data.items : null;
  },

  async checkData(): Promise<{ issues: string[] } | { message: string }> {
    const reply = await centralAuth.sheet({ action: 'checkDatabaseHealth' });
    if (reply.success && Array.isArray(reply.data?.issues)) return { issues: reply.data.issues };
    return {
      message: reply.error === 'INVALID_ACTION'
        ? 'The Google Apps Script must be updated to version 6 first.'
        : reply.message || 'The data could not be checked. Please try again.'
    };
  },

  // ==========================================
  // AUDIT LOGGING (DB_14_Audit_Log)
  // ==========================================
  logAudit(userId: string, userRole: Role, action: string, entityType: string, entityId: string, details: string): void {
    const logs = loadStorage<SystemAuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
    const logItem: SystemAuditLog = {
      Log_ID: `LOG_${Date.now()}_${Math.random().toString(36).substr(2, 5).toUpperCase()}`,
      User_ID: userId,
      User_Role: userRole,
      Action: action,
      Entity_Type: entityType,
      Entity_ID: entityId,
      Timestamp: new Date().toISOString(),
      IP_Address: '127.0.0.1 (Campus Lab)',
      Details: details
    };
    logs.unshift(logItem);
    saveStorage(STORAGE_KEYS.AUDIT_LOGS, logs);
    this.syncToGas('logAuditEvent', logItem);
  },

  getAuditLogs(): SystemAuditLog[] {
    return loadStorage<SystemAuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []);
  },

  // ==========================================
  // EMAIL ALERT ENGINE & TELEMETRY (DB_15_Email_Alerts)
  // ==========================================
  getAdminAlertEmail(): string {
    return ADMIN_ALERT_EMAIL;
  },

  getEmailAlerts(): EmailAlertRecord[] {
    return loadStorage<EmailAlertRecord[]>(STORAGE_KEYS.EMAIL_ALERTS, []);
  },

  recordEmailAlert(input: {
    Alert_Type: EmailAlertType;
    Candidate_ID: string;
    Candidate_Name: string;
    Candidate_Email?: string;
    Assessment_ID?: string;
    Assessment_Name?: string;
    Set_Code?: string;
    Score_Summary?: string;
    Subject: string;
    Delivery_Status?: 'DISPATCHED' | 'SENT' | 'FAILED';
    Details: string;
    Recipient_Email?: string;
  }): EmailAlertRecord {
    const alerts = this.getEmailAlerts();
    const record: EmailAlertRecord = {
      Alert_ID: `ALR_${Date.now()}_${Math.random().toString(36).substr(2, 5).toUpperCase()}`,
      Alert_Type: input.Alert_Type,
      Recipient_Email: input.Recipient_Email || ADMIN_ALERT_EMAIL,
      Candidate_ID: input.Candidate_ID,
      Candidate_Name: input.Candidate_Name,
      Candidate_Email: input.Candidate_Email || '',
      Assessment_ID: input.Assessment_ID || '',
      Assessment_Name: input.Assessment_Name || '',
      Set_Code: input.Set_Code || '',
      Score_Summary: input.Score_Summary || '',
      Subject: input.Subject,
      Delivery_Status: input.Delivery_Status || 'DISPATCHED',
      Details: input.Details,
      Timestamp: new Date().toISOString()
    };
    alerts.unshift(record);
    saveStorage(STORAGE_KEYS.EMAIL_ALERTS, alerts.slice(0, 200));
    return record;
  },

  async pullEmailAlertsFromGas(): Promise<{ success: boolean; count: number }> {
    if (typeof window === 'undefined') return { success: false, count: 0 };

    try {
      const json = await centralAuth.sheet({ action: 'getEmailAlerts' });
      if (json && json.success && Array.isArray(json.data)) {
        const local = this.getEmailAlerts();
        const remoteMapped: EmailAlertRecord[] = json.data.map((r: any) => ({
          Alert_ID: r.Alert_ID || `ALR_GAS_${Math.random().toString(36).substr(2, 6)}`,
          Alert_Type: (r.Alert_Type || 'TEST_ALERT') as EmailAlertType,
          Recipient_Email: r.Recipient_Email || ADMIN_ALERT_EMAIL,
          Candidate_ID: r.Candidate_ID || '',
          Candidate_Name: r.Candidate_Name || '',
          Candidate_Email: r.Candidate_Email || '',
          Assessment_ID: r.Assessment_ID || '',
          Assessment_Name: r.Assessment_Name || '',
          Set_Code: r.Set_Code || '',
          Score_Summary: r.Score !== '' && r.Score !== undefined ? `${r.Score}/${r.Total_Marks || 30} (${r.Percentage || 0}%)` : '',
          Subject: r.Subject || '',
          Delivery_Status: (r.Delivery_Status === 'SENT' || r.Delivery_Status === 'FAILED') ? r.Delivery_Status : 'DISPATCHED',
          Details: r.Details || '',
          Timestamp: r.Timestamp_IST || new Date().toISOString()
        })).reverse();

        const mergedMap = new Map<string, EmailAlertRecord>();
        remoteMapped.forEach(item => mergedMap.set(item.Alert_ID, item));
        local.forEach(item => {
          if (!mergedMap.has(item.Alert_ID)) mergedMap.set(item.Alert_ID, item);
        });
        const merged = Array.from(mergedMap.values()).slice(0, 200);
        saveStorage(STORAGE_KEYS.EMAIL_ALERTS, merged);
        return { success: true, count: remoteMapped.length };
      }
      return { success: false, count: 0 };
    } catch (err) {
      console.warn('[GAS Pull] Failed to pull email alerts:', err);
      return { success: false, count: 0 };
    }
  },

  async sendAllTestEmailAlerts(recipientEmail: string = ADMIN_ALERT_EMAIL): Promise<{ success: boolean; message: string; results?: any[] }> {
    try {
      const json = await centralAuth.sheet({ action: 'sendAllTestEmails', recipientEmail });
      if (json && json.success && json.data) {
        const results = Array.isArray(json.data.results) ? json.data.results : [];
        const sentCount = Number(json.data.sentCount) || 0;
        const totalCount = Number(json.data.totalCount) || results.length;
        this.recordEmailAlert({
          Alert_Type: 'TEST_ALERT',
          Candidate_ID: 'SYSTEM_TEST_SUITE',
          Candidate_Name: 'All 6 Test Alert Mails',
          Candidate_Email: recipientEmail,
          Recipient_Email: recipientEmail,
          Score_Summary: `${sentCount}/${totalCount} Sent`,
          Subject: `[TRUSTGRID.AI] Full Test Suite (${sentCount}/${totalCount} Alert Emails)`,
          Delivery_Status: sentCount === totalCount && totalCount > 0 ? 'SENT' : 'FAILED',
          Details: json.data.message || `Dispatched ${sentCount}/${totalCount} test alert emails to ${recipientEmail}`
        });
        return {
          success: sentCount > 0 && sentCount === totalCount,
          message: json.data.message || `Sent ${sentCount}/${totalCount} test alert emails to ${recipientEmail}!`,
          results
        };
      }
      return {
        success: false,
        message: json?.message || 'Please redeploy the updated AllInOneCode.gs (v5.1.0) as a New Version in Google Apps Script to enable Send All 6 Test Mails.'
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach Apps Script backend (${err?.message || 'Network error'}). Ensure AllInOneCode.gs is deployed as a New Version.`
      };
    }
  },

  async sendTestEmailAlert(recipientEmail: string = ADMIN_ALERT_EMAIL): Promise<{ success: boolean; message: string }> {
    try {
      const json = await centralAuth.sheet({ action: 'testEmailAlert', recipientEmail });
      if (json && json.success) {
        this.recordEmailAlert({
          Alert_Type: 'TEST_ALERT',
          Candidate_ID: 'SYSTEM_TEST',
          Candidate_Name: 'Alert Verification Test',
          Candidate_Email: recipientEmail,
          Recipient_Email: recipientEmail,
          Subject: `[TRUSTGRID.AI] Alert System Verification — Active for ${recipientEmail}`,
          Delivery_Status: json.data?.deliveryStatus === 'FAILED' ? 'FAILED' : 'SENT',
          Details: json.data?.message || `Verification email sent to ${recipientEmail}`
        });
        return {
          success: json.data?.deliveryStatus !== 'FAILED',
          message: json.data?.message || `Test alert email sent to ${recipientEmail}!`
        };
      }
      return {
        success: false,
        message: json?.message || 'Backend did not recognize testEmailAlert. Please redeploy AllInOneCode.gs as a New Version in Google Apps Script.'
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Could not reach Apps Script backend (${err?.message || 'Network error'}). Make sure AllInOneCode.gs is deployed as a New Version with MailApp authorized.`
      };
    }
  },

  // ==========================================
  // AUTHENTICATION & SESSIONS
  // ==========================================
  getUsers(): User[] {
    return loadStorage<AdminUser[]>(STORAGE_KEYS.ADMIN_USERS, INITIAL_ADMIN_USERS).map(a => ({
      User_ID: a.Admin_ID,
      Organization_ID: 'ORG_000001',
      Full_Name: a.Admin_Name,
      Email: a.Email,
      Role: a.Role,
      Status: a.Account_Status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      Created_At: a.Created_Date
    }));
  },

  getCurrentSession(): AuthSession | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  },

  /** With a code this completes the sign-in that the email and password started. */
  async login(
    email: string,
    role: Role,
    password = '',
    code?: string
  ): Promise<{
    success: boolean;
    session?: AuthSession;
    message?: string;
    step?: CentralStepName;
    setup?: AuthenticatorSetup;
    restart?: boolean;
  }> {
    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    const reply = code
      ? await centralAuth.verify(isAdmin ? 'totp' : 'email_code', code)
      : await centralAuth.login(email.trim(), password, isAdmin ? 'admin' : 'candidate');
    if (!reply.success || !reply.user) {
      const { step, setup, restart, message } = reply;
      return { success: false, step, setup, restart, message };
    }

    const signedIn = reply.user;
    if (signedIn.role === 'reviewer' || signedIn.role === 'admin') {
      window.location.assign('/workspace');
      return { success: false, message: 'Opening your workspace…' };
    }
    const now = new Date().toISOString();
    const userId = isAdmin ? 'USR_ADMIN_001' : reply.candidate.Candidate_ID;
    const session: AuthSession = {
      user: {
        User_ID: userId,
        Organization_ID: 'ORG_000001',
        Full_Name: signedIn.fullName,
        Email: signedIn.email,
        Role: isAdmin ? 'SUPER_ADMIN' : 'CANDIDATE',
        Status: 'ACTIVE',
        Created_At: (!isAdmin && reply.candidate.Registration_Date) || now
      },
      ...(isAdmin ? {} : { candidateId: userId }),
      // The real session is an HttpOnly cookie that scripts cannot read.
      token: '',
      loginTime: now
    };
    if (!isAdmin) {
      // Records of other candidates do not belong in a candidate's browser.
      saveStorage(STORAGE_KEYS.CANDIDATES, this.getCandidates().filter(c => c.Candidate_ID === userId));
      this.mergeCandidates([reply.candidate]);
    }
    saveStorage(STORAGE_KEYS.ACTIVE_SESSION, session);
    this.logAudit(
      userId,
      session.user.Role,
      isAdmin ? 'ADMIN_LOGIN' : 'CANDIDATE_LOGIN',
      isAdmin ? 'ADMIN' : 'CANDIDATE',
      userId,
      isAdmin ? 'Administrator authenticated successfully' : 'Candidate logged in'
    );
    return { success: true, session };
  },

  async registerAccount(details: {
    fullName: string;
    email: string;
    mobileNumber: string;
    dateOfBirth: string;
  }) {
    return centralAuth.register(details);
  },

  async verifySignupCode(code: string) {
    return centralAuth.verify('signup_email_code', code);
  },

  async resendSignupCode() {
    return centralAuth.resendSignupCode();
  },

  async forgotPassword(email: string) {
    return centralAuth.forgotPassword(email);
  },

  async resetPassword(accessToken: string, password: string) {
    return centralAuth.resetPassword(accessToken, password);
  },

  /** False once the server no longer accepts the session that this browser remembers. */
  async isSessionValid(): Promise<boolean> {
    const session = this.getCurrentSession();
    if (!session) return false;
    const user: CentralUser | null | undefined = await centralAuth.session();
    // Offline is not signed out: an exam in progress continues.
    if (user === undefined) return true;
    const isValid =
      session.user.Role === 'CANDIDATE'
        ? user?.role === 'candidate' && user.appRecordId === session.candidateId
        : user?.role === 'super_admin';
    if (!isValid) localStorage.removeItem(STORAGE_KEYS.ACTIVE_SESSION);
    return isValid;
  },

  logout(): void {
    const session = this.getCurrentSession();
    if (session) {
      this.logAudit(session.user.User_ID, session.user.Role, 'LOGOUT', 'USER', session.user.User_ID, 'User session terminated');
    }
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_SESSION);
    void centralAuth.logout();
  },

  // ==========================================
  // DB_1_Candidates: CANDIDATE MANAGEMENT
  // ==========================================
  getCandidates(): Candidate[] {
    return loadStorage<Candidate[]>(STORAGE_KEYS.CANDIDATES, INITIAL_CANDIDATES);
  },

  getCandidateById(id: string): Candidate | undefined {
    return this.getCandidates().find(c => c.Candidate_ID === id);
  },

  createCandidate(
    data: Partial<Candidate>,
    options?: {
      skipRegistrationSync?: boolean;
      registrationSource?: string;
      academicSummary?: any;
      entranceExams?: EntranceExamRecord[];
    }
  ): Candidate {
    const candidates = this.getCandidates();
    // Counting rows would repeat an ID that another administrator's browser has already used.
    let stamp = Date.now();
    const makeId = () => `CAN_${new Date().getFullYear()}_${stamp.toString(36).toUpperCase()}`;
    while (candidates.some(c => c.Candidate_ID === makeId())) stamp++;
    const candidateId = makeId();
    const now = new Date().toISOString();

    const newCandidate: Candidate = {
      Candidate_ID: candidateId,
      Organization_ID: 'ORG_000001',
      Registration_Date: now,
      Full_Name: data.Full_Name?.trim() || 'New Candidate',
      Primary_Email: (data.Primary_Email || data.Email || '').trim().toLowerCase(),
      Secondary_Email: data.Secondary_Email?.trim().toLowerCase() || '',
      Email: (data.Primary_Email || data.Email || '').trim().toLowerCase(),
      Mobile_Number: data.Mobile_Number?.trim() || '',
      WhatsApp_Number: data.WhatsApp_Number?.trim() || data.Mobile_Number?.trim() || '',
      Date_of_Birth: data.Date_of_Birth || '',
      Gender: data.Gender || 'PREFER_NOT_TO_SAY',
      College_Name: data.College_Name?.trim() || 'Campus Engineering Institute',
      Department: data.Department?.trim() || 'Computer Science & Engineering',
      Degree: data.Degree?.trim() || 'B.Tech',
      Academic_Year: data.Academic_Year || '4th Year',
      Current_Semester: data.Current_Semester || 'Semester 7',
      College_ID_Number: data.College_ID_Number?.trim() || `ID-${Math.floor(Math.random() * 89999 + 10000)}`,
      Photograph_URL: data.Photograph_URL || '',
      Registration_Status: data.Registration_Status || 'APPROVED',
      Profile_Status: data.Profile_Status || 'PROFILE_COMPLETED',
      Approval_Date: data.Approval_Date || now,
      Approved_By: data.Approved_By || 'ADM_001',
      Qualification: data.Qualification || `${data.Degree || 'B.Tech'} in ${data.Department || 'CSE'}`,
      University: data.University || data.College_Name || 'Campus University',
      Graduation_Year: data.Graduation_Year || '2026',
      Total_Experience: data.Total_Experience || 'Fresher (Campus)',
      Current_Organization: data.Current_Organization || data.College_Name || 'College',
      Current_Designation: data.Current_Designation || 'Engineering Student',
      Skills: data.Skills || 'Problem Solving, Analytical Thinking, Algorithms',
      Resume_URL: data.Resume_URL || '',
      Verification_Status: 'VERIFIED',
      Consent_Status: 'GRANTED',
      Record_Status: 'ACTIVE',
      Created_At: now,
      Updated_At: now
    };

    candidates.unshift(newCandidate);
    saveStorage(STORAGE_KEYS.CANDIDATES, candidates);

    // Auto-create initial assignments for the 3 consolidated assessments
    this.autoAssignAssessments(newCandidate.Candidate_ID);

    if (!options?.skipRegistrationSync) {
      this.syncToGas('registerCandidate', {
        candidate: newCandidate,
        alertEmail: ADMIN_ALERT_EMAIL,
        sendAlert: true,
        registrationSource: options?.registrationSource || 'CANDIDATE_REGISTRATION',
        academicSummary: options?.academicSummary,
        entranceExams: options?.entranceExams
      });
      this.recordEmailAlert({
        Alert_Type: 'REGISTRATION',
        Candidate_ID: newCandidate.Candidate_ID,
        Candidate_Name: newCandidate.Full_Name,
        Candidate_Email: newCandidate.Primary_Email,
        Subject: `[TRUSTGRID.AI] New Registration Alert: ${newCandidate.Full_Name} (${newCandidate.Candidate_ID})`,
        Details: `Registered from ${newCandidate.College_Name} (${newCandidate.Department}, ${newCandidate.Degree}) — Roll: ${newCandidate.College_ID_Number}`
      });
    }
    this.logAudit(candidateId, 'CANDIDATE', 'CANDIDATE_REGISTERED', 'CANDIDATE', candidateId, `Candidate ${newCandidate.Full_Name} registered.`);

    return newCandidate;
  },

  registerCandidate(data: {
    name: string;
    email: string;
    phone?: string;
    designation?: string;
    experience?: string;
    resumeUrl?: string;
  }): { success: boolean; session?: AuthSession; candidate?: Candidate; message?: string } {
    const newCand = this.createCandidate({
      Full_Name: data.name.trim(),
      Primary_Email: data.email.trim().toLowerCase(),
      Email: data.email.trim().toLowerCase(),
      Mobile_Number: data.phone?.trim() || '',
      WhatsApp_Number: data.phone?.trim() || '',
      Current_Designation: data.designation?.trim() || 'Engineering Student',
      Total_Experience: data.experience?.trim() || 'Fresher (Campus)',
      Resume_URL: data.resumeUrl?.trim() || ''
    });

    const candidateUser: User = {
      User_ID: newCand.Candidate_ID,
      Organization_ID: 'ORG_000001',
      Full_Name: newCand.Full_Name,
      Email: newCand.Primary_Email,
      Role: 'CANDIDATE',
      Status: 'ACTIVE',
      Created_At: newCand.Registration_Date
    };

    const session: AuthSession = {
      user: candidateUser,
      candidateId: newCand.Candidate_ID,
      token: `TOK_${Math.random().toString(36).substr(2, 10).toUpperCase()}`,
      loginTime: new Date().toISOString()
    };

    return { success: true, session, candidate: newCand };
  },

  registerFullCandidate(data: {
    // Personal
    fullName: string;
    email: string;
    mobile: string;
    dob?: string;
    gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY';
    password?: string;
    // College
    collegeName: string;
    department: string;
    degree: string;
    academicYear: string;
    currentSemester: string;
    collegeIdNumber: string;
    overallCGPA: number;
    // 10th Standard (M/S/E)
    school10th?: string;
    board10th?: string;
    maths10th?: number;
    science10th?: number;
    english10th?: number;
    total10th?: number;
    percentage10th?: number;
    passingYear10th?: string;
    // 12th Standard (M/P/C/E)
    college12th?: string;
    board12th?: string;
    maths12th?: number;
    physics12th?: number;
    chemistry12th?: number;
    english12th?: number;
    total12th?: number;
    percentage12th?: number;
    passingYear12th?: string;
    // Entrance Exams (JEE, BITSAT, GATE, CAT, GMAT - ALL OPTIONAL)
    gateScore?: number;
    gatePercentile?: number;
    gateRank?: number;
    gateYear?: string;
    jeePercentile?: number;
    jeeRank?: number;
    jeeYear?: string;
    bitsatScore?: number;
    bitsatYear?: string;
    catPercentile?: number;
    catScore?: number;
    catYear?: string;
    gmatScore?: number;
    gmatPercentile?: number;
    gmatYear?: string;
  }): { success: boolean; session?: AuthSession; candidate?: Candidate; message?: string } {
    const cleanEmail = data.email.trim().toLowerCase();
    const existing = this.getCandidates().find(c => 
      (c.Primary_Email && c.Primary_Email.toLowerCase() === cleanEmail) ||
      (c.Email && c.Email.toLowerCase() === cleanEmail)
    );

    if (existing) {
      return {
        success: false,
        message: 'A candidate account with this email already exists. Please Sign In.'
      };
    }

    // 1. Create Candidate Master Record (defer sync until full academic & exam profile is assembled)
    const newCand = this.createCandidate(
      {
        Full_Name: data.fullName.trim(),
        Primary_Email: cleanEmail,
        Email: cleanEmail,
        Mobile_Number: data.mobile.trim(),
        WhatsApp_Number: data.mobile.trim(),
        Date_of_Birth: data.dob || '',
        Gender: data.gender || 'PREFER_NOT_TO_SAY',
        College_Name: data.collegeName.trim(),
        Department: data.department.trim(),
        Degree: data.degree.trim(),
        Academic_Year: data.academicYear || '4th Year',
        Current_Semester: data.currentSemester || 'Semester 7',
        College_ID_Number: data.collegeIdNumber.trim(),
        Registration_Status: 'APPROVED',
        Profile_Status: 'PROFILE_COMPLETED',
        Verification_Status: 'VERIFIED'
      },
      { skipRegistrationSync: true }
    );

    // 2. Save Academic Profile (10th M/S/E, 12th MPCE, College CGPA)
    const p10Maths = Number(data.maths10th) || 90;
    const p10Sci = Number(data.science10th) || 88;
    const p10Eng = Number(data.english10th) || 85;
    const p10Total = Number(data.total10th) || (p10Maths + p10Sci + p10Eng + 180);
    const p10Perc = Number(data.percentage10th) || Math.round((p10Total / 500) * 100);

    const p12Maths = Number(data.maths12th) || 92;
    const p12Phy = Number(data.physics12th) || 90;
    const p12Chem = Number(data.chemistry12th) || 88;
    const p12Eng = Number(data.english12th) || 85;
    const p12Total = Number(data.total12th) || (p12Maths + p12Phy + p12Chem + p12Eng + 90);
    const p12Perc = Number(data.percentage12th) || Math.round((p12Total / 500) * 100);

    const fullAcademicProfile: CandidateFullAcademicProfile = {
      sslc10: {
        schoolName: data.school10th?.trim() || 'Secondary High School',
        board: data.board10th?.trim() || 'CBSE',
        passingYear: data.passingYear10th || '2020',
        mathsMarks: p10Maths,
        scienceMarks: p10Sci,
        englishMarks: p10Eng,
        totalMarks: p10Total,
        percentage: p10Perc
      },
      hsc12: {
        schoolName: data.college12th?.trim() || 'Junior College',
        board: data.board12th?.trim() || 'State Board',
        passingYear: data.passingYear12th || '2022',
        mathsMarks: p12Maths,
        physicsMarks: p12Phy,
        chemistryMarks: p12Chem,
        mpcGroupMarks: p12Maths + p12Phy + p12Chem,
        englishMarks: p12Eng,
        totalMarks: p12Total,
        percentage: p12Perc
      },
      college: {
        collegeName: data.collegeName.trim(),
        degree: data.degree.trim(),
        department: data.department.trim(),
        academicYear: data.academicYear || '4th Year',
        currentSemester: data.currentSemester || 'Semester 7',
        overallCGPA: Number(data.overallCGPA) || 8.5,
        backlogs: 0,
        arrearsHistory: 'NIL',
        semesters: [
          { semesterNumber: 1, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 },
          { semesterNumber: 2, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 },
          { semesterNumber: 3, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 },
          { semesterNumber: 4, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 },
          { semesterNumber: 5, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 },
          { semesterNumber: 6, marks: 850, maxMarks: 1000, cgpa: Number(data.overallCGPA) || 8.5 }
        ]
      }
    };

    this.saveAcademicProfiles(newCand.Candidate_ID, fullAcademicProfile);

    // 3. Save Entrance Exams (GATE, JEE, BITSAT, CAT, GMAT - All Optional)
    const entranceExams: EntranceExamRecord[] = [];
    if (data.gateScore || data.gatePercentile || data.gateRank) {
      entranceExams.push({
        Exam_Record_ID: `ENT_GATE_${newCand.Candidate_ID}`,
        Candidate_ID: newCand.Candidate_ID,
        Examination_Name: 'GATE',
        Examination_Year: data.gateYear || '2026',
        Score: Number(data.gateScore) || undefined,
        Percentile: Number(data.gatePercentile) || undefined,
        Rank: Number(data.gateRank) || undefined
      });
    }
    if (data.jeePercentile || data.jeeRank) {
      entranceExams.push({
        Exam_Record_ID: `ENT_JEE_${newCand.Candidate_ID}`,
        Candidate_ID: newCand.Candidate_ID,
        Examination_Name: 'JEE_MAIN',
        Examination_Year: data.jeeYear || '2022',
        Percentile: Number(data.jeePercentile) || undefined,
        Rank: Number(data.jeeRank) || undefined
      });
    }
    if (data.bitsatScore) {
      entranceExams.push({
        Exam_Record_ID: `ENT_BITSAT_${newCand.Candidate_ID}`,
        Candidate_ID: newCand.Candidate_ID,
        Examination_Name: 'BITSAT',
        Examination_Year: data.bitsatYear || '2022',
        Score: Number(data.bitsatScore) || undefined
      });
    }
    if (data.catPercentile || data.catScore) {
      entranceExams.push({
        Exam_Record_ID: `ENT_CAT_${newCand.Candidate_ID}`,
        Candidate_ID: newCand.Candidate_ID,
        Examination_Name: 'CAT',
        Examination_Year: data.catYear || '2023',
        Percentile: Number(data.catPercentile) || undefined,
        Score: Number(data.catScore) || undefined
      });
    }
    if (data.gmatScore || data.gmatPercentile) {
      entranceExams.push({
        Exam_Record_ID: `ENT_GMAT_${newCand.Candidate_ID}`,
        Candidate_ID: newCand.Candidate_ID,
        Examination_Name: 'GMAT',
        Examination_Year: data.gmatYear || '2023',
        Score: Number(data.gmatScore) || undefined,
        Percentile: Number(data.gmatPercentile) || undefined
      });
    }
    if (entranceExams.length > 0) {
      this.saveEntranceExams(newCand.Candidate_ID, entranceExams);
    }

    // 3b. Sync complete candidate registration record & dispatch Registration Alert Email to Admin
    this.syncToGas('registerCandidate', {
      candidate: newCand,
      alertEmail: ADMIN_ALERT_EMAIL,
      sendAlert: true,
      registrationSource: 'CANDIDATE_PORTAL_SIGNUP',
      academicSummary: {
        overallCGPA: fullAcademicProfile.college.overallCGPA,
        percentage10th: fullAcademicProfile.sslc10.percentage,
        maths10th: fullAcademicProfile.sslc10.mathsMarks,
        science10th: fullAcademicProfile.sslc10.scienceMarks,
        english10th: fullAcademicProfile.sslc10.englishMarks,
        percentage12th: fullAcademicProfile.hsc12.percentage,
        maths12th: fullAcademicProfile.hsc12.mathsMarks,
        physics12th: fullAcademicProfile.hsc12.physicsMarks,
        chemistry12th: fullAcademicProfile.hsc12.chemistryMarks,
        english12th: fullAcademicProfile.hsc12.englishMarks
      },
      entranceExams
    });

    this.recordEmailAlert({
      Alert_Type: 'REGISTRATION',
      Candidate_ID: newCand.Candidate_ID,
      Candidate_Name: newCand.Full_Name,
      Candidate_Email: newCand.Primary_Email,
      Subject: `[TRUSTGRID.AI] New Registration Alert: ${newCand.Full_Name} (${newCand.Candidate_ID})`,
      Details: `Full Sign-Up completed — ${newCand.College_Name}, ${newCand.Department}, CGPA: ${fullAcademicProfile.college.overallCGPA}, 10th: ${p10Perc}%, 12th: ${p12Perc}%`
    });

    // 4. Create Active Session
    const candidateUser: User = {
      User_ID: newCand.Candidate_ID,
      Organization_ID: 'ORG_000001',
      Full_Name: newCand.Full_Name,
      Email: newCand.Primary_Email,
      Role: 'CANDIDATE',
      Status: 'ACTIVE',
      Created_At: newCand.Registration_Date
    };

    const session: AuthSession = {
      user: candidateUser,
      candidateId: newCand.Candidate_ID,
      token: `TOK_${Math.random().toString(36).substr(2, 10).toUpperCase()}`,
      loginTime: new Date().toISOString()
    };

    saveStorage(STORAGE_KEYS.ACTIVE_SESSION, session);
    this.logAudit(candidateUser.User_ID, 'CANDIDATE', 'CANDIDATE_FULL_REGISTRATION', 'CANDIDATE', newCand.Candidate_ID, `Candidate ${newCand.Full_Name} registered with full academic credentials`);

    return { success: true, session, candidate: newCand };
  },

  updateCandidate(id: string, updates: Partial<Candidate>, sendToSheet = true): Candidate {
    const candidates = this.getCandidates();
    const index = candidates.findIndex(c => c.Candidate_ID === id);
    if (index === -1) throw new Error('Candidate not found.');

    const updated = {
      ...candidates[index],
      ...updates,
      Updated_At: new Date().toISOString()
    };
    candidates[index] = updated;
    saveStorage(STORAGE_KEYS.CANDIDATES, candidates);

    if (sendToSheet) this.syncToGas('updateCandidateProfile', { candidate: updated });
    return updated;
  },

  approveRegistration(candidateId: string, adminId: string): Candidate {
    const updated = this.updateCandidate(candidateId, {
      Registration_Status: 'APPROVED',
      Verification_Status: 'VERIFIED',
      Approval_Date: new Date().toISOString(),
      Approved_By: adminId
    });

    // Make assignments available
    const assignments = this.getAssignmentsForCandidate(candidateId);
    assignments.forEach(a => {
      this.updateAssignment(a.Assignment_ID, { Assignment_Status: 'SCHEDULED' });
    });

    this.logAudit(adminId, 'ADMIN', 'REGISTRATION_APPROVED', 'CANDIDATE', candidateId, `Candidate registration approved by ${adminId}`);
    return updated;
  },

  rejectRegistration(candidateId: string, adminId: string): Candidate {
    const updated = this.updateCandidate(candidateId, {
      Registration_Status: 'REJECTED',
      Verification_Status: 'PENDING',
      Approval_Date: new Date().toISOString(),
      Approved_By: adminId
    });

    this.logAudit(adminId, 'ADMIN', 'REGISTRATION_REJECTED', 'CANDIDATE', candidateId, `Candidate registration rejected by ${adminId}`);
    return updated;
  },

  // ==========================================
  // DB_2_Academic_Profile: ACADEMIC PROFILE RECORDS
  // ==========================================
  getAcademicProfiles(candidateId: string): AcademicProfileRecord[] {
    const all = loadStorage<AcademicProfileRecord[]>(STORAGE_KEYS.ACADEMIC_PROFILES, INITIAL_ACADEMIC_PROFILES);
    return all.filter(a => a.Candidate_ID === candidateId);
  },

  saveAcademicProfiles(candidateId: string, profile: CandidateFullAcademicProfile): void {
    return this.saveFullAcademicProfile(candidateId, profile);
  },

  /** Levels that are not given keep their stored record. */
  saveFullAcademicProfile(candidateId: string, profile: Partial<CandidateFullAcademicProfile>, sendToSheet = true): void {
    const all = loadStorage<AcademicProfileRecord[]>(STORAGE_KEYS.ACADEMIC_PROFILES, INITIAL_ACADEMIC_PROFILES);
    const replaced = [profile.sslc10 && '10TH', profile.hsc12 && '12TH', profile.college && 'COLLEGE_SEMESTER'];
    const filtered = all.filter(a => a.Candidate_ID !== candidateId || !replaced.includes(a.Education_Level));
    const now = new Date().toISOString();

    // 10th Standard Record
    if (profile.sslc10) filtered.push({
      Academic_Record_ID: `ACAD_10_${candidateId}`,
      Candidate_ID: candidateId,
      Education_Level: '10TH',
      School_or_College: profile.sslc10.schoolName,
      Board_or_University: profile.sslc10.board,
      Passing_Year: profile.sslc10.passingYear,
      Mathematics_Marks: profile.sslc10.mathsMarks,
      Science_Marks: profile.sslc10.scienceMarks,
      English_Marks: profile.sslc10.englishMarks,
      Total_Marks: profile.sslc10.totalMarks,
      Percentage: profile.sslc10.percentage,
      Created_At: now
    });

    // 12th Standard Record
    if (profile.hsc12) filtered.push({
      Academic_Record_ID: `ACAD_12_${candidateId}`,
      Candidate_ID: candidateId,
      Education_Level: '12TH',
      School_or_College: profile.hsc12.schoolName,
      Board_or_University: profile.hsc12.board,
      Passing_Year: profile.hsc12.passingYear,
      Mathematics_Marks: profile.hsc12.mathsMarks,
      Physics_Marks: profile.hsc12.physicsMarks,
      Chemistry_Marks: profile.hsc12.chemistryMarks,
      English_Marks: profile.hsc12.englishMarks,
      Total_Marks: profile.hsc12.totalMarks,
      Percentage: profile.hsc12.percentage,
      Created_At: now
    });

    // College Semesters Record
    if (profile.college) filtered.push({
      Academic_Record_ID: `ACAD_COL_${candidateId}`,
      Candidate_ID: candidateId,
      Education_Level: 'COLLEGE_SEMESTER',
      School_or_College: profile.college.collegeName,
      Board_or_University: profile.college.department,
      Passing_Year: profile.college.academicYear,
      Overall_CGPA: profile.college.overallCGPA,
      Backlogs: profile.college.backlogs,
      Arrears_History: profile.college.arrearsHistory,
      Semester_Number: profile.college.semesters.length,
      Semester_CGPA: profile.college.semesters[profile.college.semesters.length - 1]?.cgpa,
      Created_At: now
    });

    saveStorage(STORAGE_KEYS.ACADEMIC_PROFILES, filtered);
    if (!sendToSheet) return;
    this.updateCandidate(candidateId, { Profile_Status: 'PROFILE_COMPLETED' });

    this.syncToGas('saveAcademicProfile', { candidateId, profile });
    this.logAudit(candidateId, 'CANDIDATE', 'ACADEMIC_PROFILE_SAVED', 'ACADEMIC_PROFILE', candidateId, 'Saved 10th, 12th, and college academic data');
  },

  // ==========================================
  // DB_3_Candidate_Activities & DB_4_Entrance_Exams
  // ==========================================
  getCandidateActivities(candidateId: string): CandidateActivitiesRecord | undefined {
    const list = loadStorage<CandidateActivitiesRecord[]>(STORAGE_KEYS.ACTIVITIES, INITIAL_CANDIDATE_ACTIVITIES);
    return list.find(a => a.Candidate_ID === candidateId);
  },

  saveCandidateActivities(candidateId: string, activities: Partial<CandidateActivitiesRecord>): void {
    const list = loadStorage<CandidateActivitiesRecord[]>(STORAGE_KEYS.ACTIVITIES, INITIAL_CANDIDATE_ACTIVITIES);
    const index = list.findIndex(a => a.Candidate_ID === candidateId);
    const updated: CandidateActivitiesRecord = {
      Activity_ID: index !== -1 ? list[index].Activity_ID : `ACT_${Date.now()}`,
      Candidate_ID: candidateId,
      NCC_Participation: activities.NCC_Participation || 'No',
      Sports_Activities: activities.Sports_Activities || 'None',
      Extracurricular_Activities: activities.Extracurricular_Activities || 'None',
      Leadership_Activities: activities.Leadership_Activities || 'None',
      Achievements: activities.Achievements || 'None',
      Resume_URL: activities.Resume_URL || '',
      College_ID_URL: activities.College_ID_URL || '',
      Certificates_URL: activities.Certificates_URL || '',
      Created_At: new Date().toISOString()
    };

    if (index !== -1) {
      list[index] = updated;
    } else {
      list.push(updated);
    }
    saveStorage(STORAGE_KEYS.ACTIVITIES, list);
    this.syncToGas('saveCandidateActivities', { candidateId, activities: updated });
  },

  getEntranceExams(candidateId: string): EntranceExamRecord[] {
    const list = loadStorage<EntranceExamRecord[]>(STORAGE_KEYS.ENTRANCE_EXAMS, INITIAL_ENTRANCE_EXAMS);
    return list.filter(e => e.Candidate_ID === candidateId);
  },

  saveEntranceExams(candidateId: string, exams: EntranceExamRecord[], sendToSheet = true): void {
    const list = loadStorage<EntranceExamRecord[]>(STORAGE_KEYS.ENTRANCE_EXAMS, INITIAL_ENTRANCE_EXAMS);
    // The sheet also keeps exams that are not in the list.
    const filtered = list.filter(e => e.Candidate_ID !== candidateId || !exams.some(x => x.Examination_Name === e.Examination_Name));
    filtered.push(...exams);
    saveStorage(STORAGE_KEYS.ENTRANCE_EXAMS, filtered);
    if (sendToSheet) this.syncToGas('saveEntranceExamDetails', { candidateId, exams });
  },

  // ==========================================
  // DB_5_Assessment_Master & DB_6_Question_Bank
  // ==========================================
  getAssessmentMaster(): AssessmentMaster[] {
    // Titles and order come from the shared catalogue, so records cached by an
    // earlier release cannot show an outdated title. Duration and counts stay configurable.
    const catalogue = (id: string) => CONSOLIDATED_ASSESSMENTS.find(c => c.assessmentId === id);
    return loadStorage<AssessmentMaster[]>(STORAGE_KEYS.ASSESSMENTS, INITIAL_ASSESSMENT_MASTER)
      .map(a => ({ ...a, Assessment_Name: catalogue(a.Assessment_ID)?.name || a.Assessment_Name }))
      .sort((a, b) => (catalogue(a.Assessment_ID)?.order ?? 99) - (catalogue(b.Assessment_ID)?.order ?? 99));
  },

  // ==========================================
  // CAMPUS ASSESSMENT LIVE CONTROLLER (ADMIN MASTER SWITCH)
  // ==========================================
  getAssessmentLiveState(): Record<string, boolean> {
    return loadStorage<Record<string, boolean>>(STORAGE_KEYS.ASSESSMENT_LIVE_STATE, {
      'ASM_APTITUDE': true,
      'ASM_COMPREHENSION': true,
      'ASM_EI_SITUATIONAL': true
    });
  },

  setAssessmentLiveState(assessmentId: string, isLive: boolean): Record<string, boolean> {
    const state = this.getAssessmentLiveState();
    state[assessmentId] = isLive;
    saveStorage(STORAGE_KEYS.ASSESSMENT_LIVE_STATE, state);

    // Synchronize assessment master status
    const masters = this.getAssessmentMaster();
    const idx = masters.findIndex(m => m.Assessment_ID === assessmentId);
    if (idx !== -1) {
      masters[idx].Assessment_Status = isLive ? 'ACTIVE' : 'ARCHIVED';
      saveStorage(STORAGE_KEYS.ASSESSMENTS, masters);
    }

    this.syncToGas('updateAssessmentLiveState', { assessmentId, isLive, state });
    this.logAudit(
      'ADM_001',
      'ADMIN',
      isLive ? 'START_CAMPUS_ASSESSMENT' : 'STOP_CAMPUS_ASSESSMENT',
      'ASSESSMENT',
      assessmentId,
      `Assessment ${assessmentId} ${isLive ? 'STARTED & ENABLED FOR ALL CANDIDATES' : 'PAUSED/STOPPED'}`
    );
    return state;
  },

  setAllAssessmentsLive(isLive: boolean): Record<string, boolean> {
    const state = {
      'ASM_APTITUDE': isLive,
      'ASM_COMPREHENSION': isLive,
      'ASM_EI_SITUATIONAL': isLive
    };
    saveStorage(STORAGE_KEYS.ASSESSMENT_LIVE_STATE, state);

    const masters = this.getAssessmentMaster();
    masters.forEach(m => {
      m.Assessment_Status = isLive ? 'ACTIVE' : 'ARCHIVED';
    });
    saveStorage(STORAGE_KEYS.ASSESSMENTS, masters);

    this.syncToGas('updateAllAssessmentsLive', { isLive, state });
    this.logAudit(
      'ADM_001',
      'ADMIN',
      isLive ? 'START_ALL_ASSESSMENTS' : 'STOP_ALL_ASSESSMENTS',
      'ASSESSMENT',
      'ALL_ASSESSMENTS',
      `All 3 assessments ${isLive ? 'STARTED & ENABLED FOR ALL CANDIDATES' : 'PAUSED/STOPPED'}`
    );
    return state;
  },

  isAssessmentLive(assessmentId: string): boolean {
    const state = this.getAssessmentLiveState();
    return state[assessmentId] === true;
  },

  /** Every question that was ever added, including deleted ones, which are only marked. */
  getStoredQuestions(): QuestionBankItem[] {
    const stored = loadStorage<QuestionBankItem[]>(STORAGE_KEYS.QUESTIONS, INITIAL_QUESTION_BANK);
    // Questions delivered with the app are always there, also when an old copy lacks some of them.
    const known = new Set(stored.map(q => q.Question_ID));
    const missing = INITIAL_QUESTION_BANK.filter(q => !known.has(q.Question_ID));
    return missing.length > 0 ? [...stored, ...missing] : stored;
  },

  getQuestionBank(assessmentId?: string, setCode?: QuestionSetCode): QuestionBankItem[] {
    const all = this.getStoredQuestions().filter(q => q.Question_Status !== 'ARCHIVED');
    if (!assessmentId || assessmentId === 'ALL') {
      if (setCode) return all.filter(q => (q.Set_Code || 'SET_A') === setCode);
      return all;
    }
    return all.filter(q => q.Assessment_ID === assessmentId && (q.Set_Code || 'SET_A') === (setCode || 'SET_A'));
  },

  /** The questions a candidate answers, as the set asks for them. Drafts are left out. */
  getTestQuestions(assessmentId: string, setCode?: QuestionSetCode, attemptId?: string): QuestionBankItem[] {
    const published = this.getQuestionBank(assessmentId, setCode).filter(q => q.Question_Status !== 'DRAFT');
    return selectPaper(published, this.getSetConfig(setCode || 'SET_A')[assessmentId], attemptId);
  },

  getSetConfig(setCode: QuestionSetCode): SetConfig {
    return readConfig(this.getAssessmentSets().find(s => s.Set_Code === setCode));
  },

  /** When each candidate signed in, by candidate ID. */
  getLogins(): Record<string, CandidateLogin> {
    return loadStorage<Record<string, CandidateLogin>>(STORAGE_KEYS.LOGINS, {});
  },

  createQuestion(question: QuestionBankItem): QuestionBankItem {
    const questions = this.getStoredQuestions();
    if (questions.some(q => q.Question_ID === question.Question_ID)) throw new Error('A question with this ID already exists.');
    saveStorage(STORAGE_KEYS.QUESTIONS, [...questions, question]);
    this.syncToGas('createQuestion', { question });
    return question;
  },

  updateQuestion(id: string, updates: Partial<QuestionBankItem>): QuestionBankItem {
    const questions = [...this.getStoredQuestions()];
    const index = questions.findIndex(q => q.Question_ID === id);
    if (index === -1) throw new Error('Question not found');
    questions[index] = { ...questions[index], ...updates };
    saveStorage(STORAGE_KEYS.QUESTIONS, questions);
    this.syncToGas('updateQuestion', { question: questions[index] });
    return questions[index];
  },

  deleteQuestion(id: string): void {
    saveStorage(STORAGE_KEYS.QUESTIONS, this.getStoredQuestions().map(q =>
      q.Question_ID === id ? { ...q, Question_Status: 'ARCHIVED' as const } : q));
    this.syncToGas('deleteQuestion', { questionId: id });
  },

  bulkImportQuestions(items: QuestionBankItem[]): { imported: number; errors: string[] } {
    const errors: string[] = [];
    const valid: QuestionBankItem[] = [];

    for (let i = 0; i < items.length; i++) {
      const q = items[i];
      if (!q.Question_Text || !q.Option_A || !q.Option_B || !q.Correct_Answer) {
        errors.push(`Row ${i + 1}: Missing mandatory question text or options.`);
      } else {
        valid.push(q);
      }
    }

    if (valid.length > 0) {
      // A question with a known ID replaces the earlier one.
      const combined = new Map(this.getStoredQuestions().map(q => [q.Question_ID, q]));
      valid.forEach(q => combined.set(q.Question_ID, q));
      saveStorage(STORAGE_KEYS.QUESTIONS, [...combined.values()]);
      // Reading passages are long, so a big file goes in several requests, one after the other.
      const owner = this.getCurrentSession()?.user.User_ID;
      if (owner) {
        const requests: PendingSync[] = [];
        for (let i = 0; i < valid.length; i += 30) {
          requests.push({ owner, body: { action: 'importQuestions', questions: this.sanitizeForGas(valid.slice(i, i + 30)) } });
        }
        changeCount++;
        saveStorage(STORAGE_KEYS.SYNC_QUEUE, [...loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []), ...requests]);
        void this.flushSyncQueue();
      }
    }

    return { imported: valid.length, errors };
  },

  // ==========================================
  // DB_7_Assessment_Assignments: LAB SCHEDULING
  // ==========================================
  getAssignments(): AssessmentAssignment[] {
    return loadStorage<AssessmentAssignment[]>(STORAGE_KEYS.ASSIGNMENTS, INITIAL_ASSIGNMENTS);
  },

  getAssignmentsForCandidate(candidateId: string): AssessmentAssignment[] {
    return this.getAssignments().filter(a => a.Candidate_ID === candidateId);
  },

  getAssessmentSets(): AssessmentSet[] {
    const fallback: AssessmentSet[] = [
      { Set_ID: 'SET_A', Set_Code: 'SET_A', Set_Name: 'Set A', Description: 'Primary assessment package A', Status: 'ACTIVE', Created_At: new Date().toISOString(), Updated_At: new Date().toISOString() },
      { Set_ID: 'SET_B', Set_Code: 'SET_B', Set_Name: 'Set B', Description: 'Primary assessment package B', Status: 'ACTIVE', Created_At: new Date().toISOString(), Updated_At: new Date().toISOString() },
      { Set_ID: 'SET_C', Set_Code: 'SET_C', Set_Name: 'Set C', Description: 'Primary assessment package C', Status: 'ACTIVE', Created_At: new Date().toISOString(), Updated_At: new Date().toISOString() }
    ];
    return loadStorage<AssessmentSet[]>(STORAGE_KEYS.ASSESSMENT_SETS, fallback);
  },

  createAssessmentSet(set: Omit<AssessmentSet, 'Set_ID' | 'Created_At' | 'Updated_At'>): AssessmentSet {
    const sets = this.getAssessmentSets();
    const normalizedCode = set.Set_Code.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    if (sets.some(s => s.Set_Code === normalizedCode)) throw new Error('That assessment set code already exists.');
    const now = new Date().toISOString();
    const created: AssessmentSet = {
      ...set,
      Set_ID: normalizedCode,
      Set_Code: normalizedCode as QuestionSetCode,
      Created_At: now,
      Updated_At: now
    };
    sets.push(created);
    saveStorage(STORAGE_KEYS.ASSESSMENT_SETS, sets);
    this.syncToGas('createAssessmentSet', { set: created });
    return created;
  },

  updateAssessmentSet(setId: string, updates: Partial<AssessmentSet>): AssessmentSet {
    const sets = this.getAssessmentSets();
    const index = sets.findIndex(s => s.Set_ID === setId);
    if (index === -1) throw new Error('Assessment set not found.');
    sets[index] = { ...sets[index], ...updates, Updated_At: new Date().toISOString() };
    saveStorage(STORAGE_KEYS.ASSESSMENT_SETS, sets);
    this.syncToGas('updateAssessmentSet', { set: sets[index] });
    return sets[index];
  },

  getBatches(): AssessmentBatch[] {
    return loadStorage<AssessmentBatch[]>(STORAGE_KEYS.BATCHES, []);
  },

  createBatch(input: Omit<AssessmentBatch, 'Batch_ID' | 'Created_At' | 'Updated_At'>): AssessmentBatch {
    const batches = this.getBatches();
    checkBatch(input);
    const now = new Date().toISOString();
    let stamp = Date.now();
    while (batches.some(b => b.Batch_ID === `B${stamp.toString(36).toUpperCase()}`)) stamp++;
    const batch: AssessmentBatch = {
      ...input,
      Batch_ID: `B${stamp.toString(36).toUpperCase()}`,
      Created_At: now,
      Updated_At: now
    };
    batches.push(batch);
    saveStorage(STORAGE_KEYS.BATCHES, batches);
    this.syncToGas('createBatch', { batch });
    return batch;
  },

  updateBatch(batchId: string, updates: Partial<AssessmentBatch>): AssessmentBatch {
    const batches = this.getBatches();
    const index = batches.findIndex(b => b.Batch_ID === batchId);
    if (index === -1) throw new Error('Batch not found.');
    checkBatch({ ...batches[index], ...updates }, this.getBatchCandidates(batchId).length);
    const previousSet = batches[index].Set_Code;
    batches[index] = { ...batches[index], ...updates, Updated_At: new Date().toISOString() };
    saveStorage(STORAGE_KEYS.BATCHES, batches);
    const isNewSet = Boolean(updates.Set_Code && updates.Set_Code !== previousSet);
    if (isNewSet) {
      saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, this.getBatchCandidates().map(row =>
        row.Batch_ID === batchId ? { ...row, Assigned_Set: batches[index].Set_Code } : row));
    }
    if (updates.Assessment_Date || updates.Start_Time || updates.End_Time || isNewSet) {
      const candidateIds = this.getBatchCandidates(batchId).map(row => row.Candidate_ID);
      const assignments = this.getAssignments();
      const papers = this.getSetConfig(batches[index].Set_Code);
      candidateIds.forEach(candidateId => {
        assignments.forEach((assignment, assignmentIndex) => {
          if (assignment.Candidate_ID === candidateId) {
            assignments[assignmentIndex] = {
              ...assignment,
              Scheduled_Date: batches[index].Assessment_Date,
              Scheduled_Start_Time: batches[index].Start_Time,
              Set_Code: batches[index].Set_Code,
              Duration_Minutes: (isNewSet && papers[assignment.Assessment_ID]?.durationMinutes) || assignment.Duration_Minutes
            };
          }
        });
      });
      saveStorage(STORAGE_KEYS.ASSIGNMENTS, assignments);
    }
    this.syncToGas('updateBatch', { batch: batches[index] });
    return batches[index];
  },

  getBatchCandidates(batchId?: string): BatchCandidate[] {
    const rows = loadStorage<BatchCandidate[]>(STORAGE_KEYS.BATCH_CANDIDATES, []);
    return batchId ? rows.filter(row => row.Batch_ID === batchId) : rows;
  },

  /** With move, people leave the batch they are in now. */
  assignCandidatesToBatch(batchId: string, candidateIds: string[], move = false): AssessmentBatch {
    const batch = this.getBatches().find(b => b.Batch_ID === batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.Status !== 'ACTIVE') throw new Error('Activate the batch before assigning candidates.');

    const uniqueIds = Array.from(new Set(candidateIds));
    if (move && this.getAttempts().some(a => a.Attempt_Status === 'IN_PROGRESS' && uniqueIds.includes(a.Candidate_ID))) {
      throw new Error('One of these candidates is taking an assessment now and cannot be moved.');
    }
    if (this.getCandidates().some(c => uniqueIds.includes(c.Candidate_ID) && c.Account_Status?.toUpperCase() === 'INACTIVE')) {
      throw new Error('One or more of these candidates are deactivated. Activate them first.');
    }
    const existing = this.getBatchCandidates().filter(row => !move || row.Batch_ID === batchId || !uniqueIds.includes(row.Candidate_ID));
    const alreadyAssigned = existing.filter(row =>
      row.Batch_ID !== batchId &&
      uniqueIds.includes(row.Candidate_ID)
    );
    if (alreadyAssigned.length > 0) {
      throw new Error('One or more candidates are already assigned to another batch.');
    }

    const capacityCount = existing.filter(row => row.Batch_ID === batchId).length;
    if (capacityCount + uniqueIds.filter(id => !existing.some(row => row.Batch_ID === batchId && row.Candidate_ID === id)).length > batch.Maximum_Capacity) {
      throw new Error('The selected candidates exceed the batch capacity.');
    }

    const now = new Date().toISOString();
    // People already in the batch stay in it.
    const updated = [...existing];
    uniqueIds.forEach(candidateId => {
      if (!updated.some(row => row.Batch_ID === batchId && row.Candidate_ID === candidateId)) {
        updated.push({
          Batch_Candidate_ID: `BC_${batchId}_${candidateId}`,
          Batch_ID: batchId,
          Candidate_ID: candidateId,
          Assigned_Set: batch.Set_Code,
          Attendance_Status: 'NOT_MARKED',
          Assigned_At: now
        });
      }
    });
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, updated);

    const papers = this.getSetConfig(batch.Set_Code);
    const assignments = this.getAssignments();
    this.getAssessmentMaster().forEach(assessment => {
      uniqueIds.forEach(candidateId => {
        const existingIndex = assignments.findIndex(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessment.Assessment_ID);
        const assignment: AssessmentAssignment = {
          Assignment_ID: existingIndex >= 0 ? assignments[existingIndex].Assignment_ID : `ASN_${batchId}_${candidateId}_${assessment.Assessment_ID}`,
          Candidate_ID: candidateId,
          Assessment_ID: assessment.Assessment_ID,
          Set_Code: batch.Set_Code,
          Scheduled_Date: batch.Assessment_Date,
          Scheduled_Start_Time: batch.Start_Time,
          Duration_Minutes: papers[assessment.Assessment_ID].durationMinutes,
          Assignment_Status: 'SCHEDULED',
          Approved_By: 'ADM_001',
          Attempt_Allowed: 1,
          Retake_Approved: false
        };
        if (existingIndex >= 0) assignments[existingIndex] = assignment;
        else assignments.push(assignment);
      });
    });
    saveStorage(STORAGE_KEYS.ASSIGNMENTS, assignments);
    this.syncToGas('assignCandidatesToBatch', { ...this.assignmentRequest(batch, uniqueIds), ...(move && { move }) });
    return batch;
  },

  assignmentRequest(batch: AssessmentBatch, candidateIds: string[]) {
    const papers = this.getSetConfig(batch.Set_Code);
    const durations = Object.fromEntries(this.getAssessmentMaster().map(a => [a.Assessment_ID, papers[a.Assessment_ID].durationMinutes]));
    return { batchId: batch.Batch_ID, candidateIds, setCode: batch.Set_Code, durations };
  },

  removeCandidateFromBatch(batchId: string, candidateId: string): void {
    if (this.getAttempts().some(a => a.Candidate_ID === candidateId && a.Attempt_Status === 'IN_PROGRESS')) {
      throw new Error('This candidate is taking an assessment now and cannot be removed.');
    }
    const rows = this.getBatchCandidates().filter(row => !(row.Batch_ID === batchId && row.Candidate_ID === candidateId));
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, rows);
    this.syncToGas('removeCandidateFromBatch', { batchId, candidateId });
  },

  markAttendance(batchId: string, candidateIds: string[], status: BatchCandidate['Attendance_Status']): void {
    const rows = this.getBatchCandidates().map(row =>
      row.Batch_ID === batchId && candidateIds.includes(row.Candidate_ID) ? { ...row, Attendance_Status: status } : row);
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, rows);
    this.syncToGas('markCandidateAttendance', { batchId, candidateIds, status });
  },

  getCandidateBatch(candidateId: string): AssessmentBatch | undefined {
    const row = this.getBatchCandidates().find(r => r.Candidate_ID === candidateId);
    return row ? this.getBatches().find(b => b.Batch_ID === row.Batch_ID) : undefined;
  },

  getCandidateAssignedSet(candidateId: string): QuestionSetCode | undefined {
    const batch = this.getCandidateBatch(candidateId);
    if (batch) return batch.Set_Code;
    const assignment = this.getAssignmentsForCandidate(candidateId).find(a => a.Set_Code);
    return assignment?.Set_Code;
  },

  /** The only data the candidate dashboard receives. To be served by the backend from P5. */
  getCandidateDashboard(candidateId: string): CandidateDashboard {
    const batch = this.getCandidateBatch(candidateId);
    const attempts = this.getAttempts().filter(a => a.Candidate_ID === candidateId);
    const now = serverNow();
    const { opens: opensAt, closes: closesAt } = batch ? batchWindow(batch) : { opens: NaN, closes: NaN };
    const isClosed = this.getCandidateById(candidateId)?.Account_Status?.toUpperCase() === 'INACTIVE';
    const assignments = this.getAssignmentsForCandidate(candidateId);

    const assessments = this.getAssessmentMaster().map((assessment, index) => {
      const info = CONSOLIDATED_ASSESSMENTS.find(c => c.assessmentId === assessment.Assessment_ID);
      const attempt = [...attempts].reverse().find(a => a.Assessment_ID === assessment.Assessment_ID);

      let status: CandidateAssessmentStatus = 'LOCKED';
      const assignment = assignments.find(a => a.Assessment_ID === assessment.Assessment_ID);
      if (isFinished(attempt) && !assignment?.Retake_Approved) status = 'COMPLETED';
      else if (attempt?.Attempt_Status === 'IN_PROGRESS') status = 'IN_PROGRESS';
      else if (!isClosed && batch?.Status === 'ACTIVE' && this.isAssessmentLive(assessment.Assessment_ID)) {
        if (now < opensAt) status = 'NOT_STARTED';
        else if (now < closesAt) status = 'AVAILABLE';
      }

      return {
        id: assessment.Assessment_ID,
        order: info?.order ?? index + 1,
        title: info?.shortName || assessment.Assessment_Name,
        description: info?.description || '',
        durationMinutes: assignment?.Duration_Minutes || assessment.Duration_Minutes,
        status
      };
    });

    return {
      isClosed,
      batch: batch && {
        name: batch.Batch_Name,
        laboratory: batch.Laboratory_Name,
        date: batch.Assessment_Date,
        startTime: batch.Start_Time,
        endTime: batch.End_Time,
        endDate: batch.End_Date || batch.Assessment_Date,
        opensInSeconds: Math.round((opensAt - now) / 1000),
        closesInSeconds: Math.round((closesAt - now) / 1000)
      },
      setCode: batch?.Set_Code,
      completedCount: assessments.filter(a => a.status === 'COMPLETED').length,
      assessments
    };
  },

  autoAssignAssessments(candidateId: string): void {
    const existing = this.getAssignmentsForCandidate(candidateId);
    if (existing.length > 0) return;

    const all = this.getAssignments();
    const today = new Date().toISOString().split('T')[0];

    const newAssignments: AssessmentAssignment[] = [
      {
        Assignment_ID: `ASN_${Date.now()}_1`,
        Candidate_ID: candidateId,
        Assessment_ID: 'ASM_APTITUDE',
        Scheduled_Date: today,
        Scheduled_Start_Time: '10:00',
        Duration_Minutes: 30,
        Assignment_Status: 'SCHEDULED',
        Approved_By: 'ADM_001',
        Attempt_Allowed: 1,
        Retake_Approved: false
      },
      {
        Assignment_ID: `ASN_${Date.now()}_2`,
        Candidate_ID: candidateId,
        Assessment_ID: 'ASM_COMPREHENSION',
        Scheduled_Date: today,
        Scheduled_Start_Time: '11:00',
        Duration_Minutes: 30,
        Assignment_Status: 'SCHEDULED',
        Approved_By: 'ADM_001',
        Attempt_Allowed: 1,
        Retake_Approved: false
      },
      {
        Assignment_ID: `ASN_${Date.now()}_3`,
        Candidate_ID: candidateId,
        Assessment_ID: 'ASM_EI_SITUATIONAL',
        Scheduled_Date: today,
        Scheduled_Start_Time: '12:00',
        Duration_Minutes: 30,
        Assignment_Status: 'SCHEDULED',
        Approved_By: 'ADM_001',
        Attempt_Allowed: 1,
        Retake_Approved: false
      }
    ];

    all.push(...newAssignments);
    saveStorage(STORAGE_KEYS.ASSIGNMENTS, all);
  },

  scheduleAssessment(data: {
    candidateIds: string[];
    assessmentId: string;
    scheduledDate: string;
    scheduledStartTime: string;
    durationMinutes: number;
    adminId: string;
  }): void {
    const all = this.getAssignments();

    for (const cid of data.candidateIds) {
      const existingIdx = all.findIndex(a => a.Candidate_ID === cid && a.Assessment_ID === data.assessmentId);
      const assignment: AssessmentAssignment = {
        Assignment_ID: existingIdx !== -1 ? all[existingIdx].Assignment_ID : `ASN_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        Candidate_ID: cid,
        Assessment_ID: data.assessmentId,
        Scheduled_Date: data.scheduledDate,
        Scheduled_Start_Time: data.scheduledStartTime,
        Duration_Minutes: data.durationMinutes,
        Assignment_Status: 'SCHEDULED',
        Approved_By: data.adminId,
        Attempt_Allowed: 1,
        Retake_Approved: false
      };

      if (existingIdx !== -1) {
        all[existingIdx] = assignment;
      } else {
        all.push(assignment);
      }
    }

    saveStorage(STORAGE_KEYS.ASSIGNMENTS, all);
    this.syncToGas('scheduleAssessment', data);
    this.logAudit(data.adminId, 'ADMIN', 'SCHEDULE_ASSESSMENT', 'ASSESSMENT', data.assessmentId, `Scheduled ${data.assessmentId} for ${data.candidateIds.length} candidate(s) on ${data.scheduledDate}`);
  },

  updateAssignment(assignmentId: string, updates: Partial<AssessmentAssignment>): void {
    const all = this.getAssignments();
    const index = all.findIndex(a => a.Assignment_ID === assignmentId);
    if (index !== -1) {
      all[index] = { ...all[index], ...updates };
      saveStorage(STORAGE_KEYS.ASSIGNMENTS, all);
    }
  },

  authorizeRetake(candidateId: string, assessmentId: string, adminId: string, reason: string): void {
    const all = this.getAssignments();
    const index = all.findIndex(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
    if (index !== -1) {
      all[index].Retake_Approved = true;
      all[index].Attempt_Allowed += 1;
      all[index].Assignment_Status = 'SCHEDULED';
      all[index].Retake_Reason = reason;
      saveStorage(STORAGE_KEYS.ASSIGNMENTS, all);
    }

    this.syncToGas('authorizeRetake', { candidateId, assessmentId, adminId, reason });
    this.logAudit(adminId, 'ADMIN', 'RETAKE_AUTHORIZED', 'ASSESSMENT', assessmentId, `Retake authorized for ${candidateId}. Reason: ${reason}`);
  },

  /**
   * Omnipotent Admin Master Controls:
   * Increase assessment duration, increase attempt counts, unlock/reset attempts for any candidate
   */
  adminOverrideAssessment(
    candidateId: string,
    assessmentId: string,
    adminId: string,
    options: {
      durationMinutes?: number;
      attemptsAllowed?: number;
      unlockRetake?: boolean;
      resetAttempt?: boolean;
      reason?: string;
    }
  ): void {
    const assignments = this.getAssignments();
    const assignIdx = assignments.findIndex(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
    if (assignIdx !== -1) {
      if (typeof options.durationMinutes === 'number' && options.durationMinutes > 0) {
        assignments[assignIdx].Duration_Minutes = options.durationMinutes;
      }
      if (typeof options.attemptsAllowed === 'number' && options.attemptsAllowed > 0) {
        assignments[assignIdx].Attempt_Allowed = options.attemptsAllowed;
      }
      if (options.unlockRetake) {
        assignments[assignIdx].Retake_Approved = true;
        assignments[assignIdx].Assignment_Status = 'SCHEDULED';
        if (options.reason) assignments[assignIdx].Retake_Reason = options.reason;
      }
      saveStorage(STORAGE_KEYS.ASSIGNMENTS, assignments);
    }

    if (options.resetAttempt) {
      saveStorage(STORAGE_KEYS.ATTEMPTS, this.getAttempts().map(a =>
        a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId
          ? { ...a, Attempt_Status: 'SCHEDULED' as const, Score: 0 }
          : a));
    }

    // If an attempt is currently IN_PROGRESS and duration was increased, extend End_Timestamp_Deadline
    if (typeof options.durationMinutes === 'number') {
      const attempts = this.getAttempts();
      const activeAtt = attempts.find(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId && a.Attempt_Status === 'IN_PROGRESS');
      if (activeAtt) {
        const startTime = new Date(activeAtt.Start_Timestamp).getTime();
        activeAtt.End_Timestamp_Deadline = new Date(startTime + options.durationMinutes * 60 * 1000).toISOString();
        activeAtt.Duration_Seconds = options.durationMinutes * 60;
        saveStorage(STORAGE_KEYS.ATTEMPTS, attempts);
      }
    }

    this.syncToGas('adminOverrideAssessment', { candidateId, assessmentId, adminId, options });
    this.logAudit(
      adminId,
      'ADMIN',
      'ADMIN_OVERRIDE_ASSESSMENT',
      'ASSESSMENT',
      assessmentId,
      `Admin master override for ${candidateId}: Duration=${options.durationMinutes}m, AttemptsAllowed=${options.attemptsAllowed}, Unlock=${options.unlockRetake}, Reset=${options.resetAttempt}. Reason: ${options.reason || 'Admin master adjustment'}`
    );
  },

  /**
   * Omnipotent Admin Master Update:
   * Update candidate core details, 10th (M/S/E), 12th (MPCE), Semesters, and Entrance Exams (JEE, BITSAT, GATE)
   */
  adminUpdateCandidateMaster(
    adminId: string,
    candidateId: string,
    updates: {
      candidate: Partial<Candidate>;
      academicProfile?: Partial<CandidateFullAcademicProfile>;
      entranceExams?: EntranceExamRecord[];
      activities?: Partial<CandidateActivitiesRecord>;
    }
  ): Candidate {
    // One request at the end carries all of this to the sheet.
    const updated = this.updateCandidate(candidateId, updates.candidate, false);
    if (updates.academicProfile) {
      this.saveFullAcademicProfile(candidateId, updates.academicProfile, false);
    }
    if (updates.entranceExams) {
      this.saveEntranceExams(candidateId, updates.entranceExams, false);
    }
    if (updates.activities) {
      this.saveCandidateActivities(candidateId, updates.activities);
    }

    this.syncToGas('adminUpdateCandidateMaster', { adminId, candidateId, updates });
    this.logAudit(
      adminId,
      'ADMIN',
      'UPDATE_CANDIDATE_MASTER',
      'CANDIDATE',
      candidateId,
      `Admin master updated complete profile (Academic M/S/E, MPCE, Semesters, Entrance Exams) for ${candidateId}`
    );
    return updated;
  },

  /**
   * Master Admin Reset: Purge all candidate records, test attempts & responses
   * (Assessment Master and Question Banks remain 100% intact)
   */
  clearAllCandidateRecords(adminId: string): void {
    saveStorage(STORAGE_KEYS.CANDIDATES, []);
    saveStorage(STORAGE_KEYS.ACADEMIC_PROFILES, []);
    saveStorage(STORAGE_KEYS.ACTIVITIES, []);
    saveStorage(STORAGE_KEYS.ENTRANCE_EXAMS, []);
    saveStorage(STORAGE_KEYS.ASSIGNMENTS, []);
    saveStorage(STORAGE_KEYS.ATTEMPTS, []);
    saveStorage(STORAGE_KEYS.RESPONSES, []);
    saveStorage(STORAGE_KEYS.RESULTS, []);
    saveStorage(STORAGE_KEYS.VIDEOS, []);
    saveStorage(STORAGE_KEYS.CONSENTS, []);
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, []);

    this.syncToGas('clearCandidateRecords', { adminId });
    this.logAudit(
      adminId,
      'ADMIN',
      'PURGE_CANDIDATE_RECORDS',
      'SYSTEM',
      'DATABASE',
      'All candidate profiles, academic records, attempts, and responses purged for clean assessment intake.'
    );
  },

  // ==========================================
  // DB_8_Assessment_Attempts: SERVER TIMER & LIFECYCLE
  // ==========================================
  getAttempts(): AssessmentAttempt[] {
    return loadStorage<AssessmentAttempt[]>(STORAGE_KEYS.ATTEMPTS, INITIAL_ATTEMPTS);
  },

  getAttemptForCandidate(candidateId: string, assessmentId: string): AssessmentAttempt | undefined {
    return [...this.getAttempts()].reverse().find(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
  },

  /**
   * Opens a test and waits for the server to accept it. If the candidate already started it on
   * another computer, that attempt continues here. Throws the reason when the server refuses.
   */
  async openAssessment(
    candidateId: string,
    assessmentId: string,
    durationMinutes: number,
    setCode?: QuestionSetCode
  ): Promise<AssessmentAttempt> {
    const attempt = this.startAssessmentAttempt(candidateId, assessmentId, durationMinutes, setCode);
    const request = startReplies.get(attempt.Attempt_ID);
    // On a slow connection the test opens anyway. A later refusal closes it again.
    const reply = request && (await Promise.race([request, wait(10_000)]));
    startReplies.delete(attempt.Attempt_ID);
    if (!reply || reply.isTemporary || reply.queued) return attempt;
    if (!reply.success) {
      this.discardAttempt(attempt.Attempt_ID);
      throw new Error(reply.message || 'The assessment could not be opened. Please try again.');
    }
    const accepted = reply.data?.attempt as AssessmentAttempt | undefined;
    if (!accepted) return attempt;
    saveStorage(STORAGE_KEYS.ATTEMPTS, byStartTime([
      ...this.getAttempts().filter(a => a.Attempt_ID !== attempt.Attempt_ID && a.Attempt_ID !== accepted.Attempt_ID),
      { ...attempt, ...accepted }
    ]));
    // The answers given on the other computer.
    if (accepted.Attempt_ID !== attempt.Attempt_ID) await this.pullAllFromGas();
    return this.getAttempts().find(a => a.Attempt_ID === accepted.Attempt_ID) || accepted;
  },

  /** Removes an attempt that the server did not accept. */
  discardAttempt(attemptId: string): void {
    saveStorage(STORAGE_KEYS.ATTEMPTS, this.getAttempts().filter(a => a.Attempt_ID !== attemptId));
  },

  /**
   * Starts an attempt in this browser and sends it. Used through openAssessment.
   */
  startAssessmentAttempt(
    candidateId: string,
    assessmentId: string,
    durationMinutes: number = 30,
    setCode?: QuestionSetCode
  ): AssessmentAttempt {
    const assignedSet = this.getCandidateAssignedSet(candidateId);
    if (assignedSet && setCode && setCode !== assignedSet) {
      throw new Error('Unauthorized question paper set. Your assigned set does not match this assessment URL.');
    }
    if (assignedSet && !setCode) {
      setCode = assignedSet;
    }
    // 1. Verify administrator has enabled/started this assessment
    if (!this.isAssessmentLive(assessmentId)) {
      throw new Error('This assessment has not been started by the administrator yet. Access is unlocked once enabled by admin.');
    }

    const attempts = this.getAttempts();
    const candidateAttempts = attempts.filter(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
    const inProgressAttempt = [...candidateAttempts].reverse().find(a => a.Attempt_Status === 'IN_PROGRESS');
    const latestAttempt = candidateAttempts[candidateAttempts.length - 1];

    // Enforce One-Attempt Rule unless retake authorized
    const allAssignments = this.getAssignments();
    let assign = allAssignments.find(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);

    if (inProgressAttempt) {
      // Return existing in-progress attempt to preserve countdown deadline across refreshes
      return inProgressAttempt;
    }

    if (isFinished(latestAttempt) && !assign?.Retake_Approved) {
      throw new Error('This assessment has already been completed. Retakes require administrator authorization.');
    }

    const resolvedSetCode: QuestionSetCode = setCode || assign?.Set_Code || 'SET_A';
    const paperQuestions = this.getTestQuestions(assessmentId, resolvedSetCode);
    const questionCount = paperQuestions.length;
    if (questionCount === 0) {
      throw new Error('This assessment has no questions yet. Please tell your assessment coordinator.');
    }

    // Auto-provision assignment if not yet created so candidate is never blocked
    if (!assign) {
      assign = {
        Assignment_ID: `ASN_${Date.now()}_${Math.random().toString(36).substr(2, 4).toUpperCase()}`,
        Candidate_ID: candidateId,
        Assessment_ID: assessmentId,
        Set_Code: resolvedSetCode,
        Scheduled_Date: new Date().toISOString().split('T')[0],
        Scheduled_Start_Time: '10:00',
        Duration_Minutes: durationMinutes,
        Assignment_Status: 'IN_PROGRESS',
        Approved_By: 'ADM_001',
        Attempt_Allowed: 1,
        Retake_Approved: false
      };
      allAssignments.push(assign);
      saveStorage(STORAGE_KEYS.ASSIGNMENTS, allAssignments);
    }

    const effectiveDuration = assign.Duration_Minutes || durationMinutes;
    const now = new Date(serverNow());
    const deadline = new Date(now.getTime() + effectiveDuration * 60 * 1000);
    const attemptId = `ATT_${Date.now()}_${Math.random().toString(36).substr(2, 5).toUpperCase()}`;

    const newAttempt: AssessmentAttempt = {
      Attempt_ID: attemptId,
      Candidate_ID: candidateId,
      Assessment_ID: assessmentId,
      Set_Code: resolvedSetCode,
      Start_Timestamp: now.toISOString(),
      End_Timestamp_Deadline: deadline.toISOString(),
      Duration_Seconds: effectiveDuration * 60,
      Attempt_Status: 'IN_PROGRESS',
      Total_Questions: questionCount,
      Answered_Questions: 0,
      Score: 0,
      Total_Marks: paperQuestions.reduce((sum, q) => sum + (assessmentId === 'ASM_EI_SITUATIONAL' ? 1 : q.Marks || 1), 0),
      Submission_Type: 'MANUAL',
      Retake_Number: latestAttempt ? (latestAttempt.Retake_Number || 0) + 1 : 0
    };

    attempts.push(newAttempt);
    saveStorage(STORAGE_KEYS.ATTEMPTS, attempts);

    // Mark assignment in progress and persist selected Set_Code
    if (assign) {
      this.updateAssignment(assign.Assignment_ID, {
        Assignment_Status: 'IN_PROGRESS',
        Retake_Approved: false,
        Set_Code: resolvedSetCode
      });
    }

    const candidate = this.getCandidateById(candidateId);
    const assessment = this.getAssessmentMaster().find(a => a.Assessment_ID === assessmentId);
    const assessmentName = assessment?.Assessment_Name || assessmentId;
    const setLabel = resolvedSetCode.replace('_', ' ');

    startReplies.set(attemptId, this.syncToGas('startAssessment', {
      attempt: newAttempt,
      candidate,
      assessmentId,
      assessmentName,
      assessmentType: assessment?.Assessment_Type || '',
      setCode: resolvedSetCode,
      setLabel,
      durationMinutes: effectiveDuration,
      alertEmail: ADMIN_ALERT_EMAIL,
      sendAlert: true
    }));

    this.recordEmailAlert({
      Alert_Type: 'EXAM_STARTED',
      Candidate_ID: candidateId,
      Candidate_Name: candidate?.Full_Name || candidateId,
      Candidate_Email: candidate?.Primary_Email || candidate?.Email || '',
      Assessment_ID: assessmentId,
      Assessment_Name: assessmentName,
      Set_Code: resolvedSetCode,
      Subject: `[TRUSTGRID.AI] Exam Started Alert: ${candidate?.Full_Name || candidateId} — ${assessmentName} (${setLabel})`,
      Details: `Started ${assessmentName} (${setLabel}) • Duration: ${effectiveDuration} mins • Attempt: ${newAttempt.Retake_Number > 0 ? `Retake #${newAttempt.Retake_Number}` : 'Attempt 1'}`
    });

    this.logAudit(candidateId, 'CANDIDATE', 'ASSESSMENT_STARTED', 'ATTEMPT', attemptId, `Candidate started ${assessmentName} (${setLabel})`);

    return newAttempt;
  },

  // ==========================================
  // DB_9_Assessment_Responses: AUTOSAVE & PERSISTENCE
  // ==========================================
  getResponsesForAttempt(attemptId: string): AssessmentResponse[] {
    const all = loadStorage<AssessmentResponse[]>(STORAGE_KEYS.RESPONSES, []);
    return all.filter(r => r.Attempt_ID === attemptId);
  },

  saveResponse(data: {
    attemptId: string;
    candidateId: string;
    assessmentId: string;
    questionId: string;
    selectedAnswer: 'A' | 'B' | 'C' | 'D' | '';
  }): void {
    const responses = loadStorage<AssessmentResponse[]>(STORAGE_KEYS.RESPONSES, []);
    const existingIdx = responses.findIndex(r => r.Attempt_ID === data.attemptId && r.Question_ID === data.questionId);

    const record: AssessmentResponse = {
      Response_ID: existingIdx !== -1 ? responses[existingIdx].Response_ID : `RSP_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      Attempt_ID: data.attemptId,
      Candidate_ID: data.candidateId,
      Assessment_ID: data.assessmentId,
      Question_ID: data.questionId,
      Selected_Answer: data.selectedAnswer,
      Marks_Awarded: 0,
      Answer_Timestamp: new Date().toISOString()
    };

    if (existingIdx !== -1) {
      responses[existingIdx] = record;
    } else {
      responses.push(record);
    }

    saveStorage(STORAGE_KEYS.RESPONSES, responses);
    if (savesSingleAnswers) this.syncToGas('saveAssessmentResponse', { response: record });
    else this.scheduleAnswerSave(data.attemptId);
  },

  /** Answers are in this browser at once. The server gets them soon after, and then about once a minute. */
  scheduleAnswerSave(attemptId: string): void {
    const previous = answerSaves.get(attemptId);
    if (previous?.timer) return;
    const sinceLast = Date.now() - (previous?.lastSent || 0);
    const delay = Math.max(FIRST_SAVE_MS, previous?.lastSent ? nextSaveMs() - sinceLast : 0);
    answerSaves.set(attemptId, {
      timer: setTimeout(() => void this.sendAnswers(attemptId), delay),
      lastSent: previous?.lastSent || 0
    });
  },

  /** Sends all answers of an attempt now, for example when the page closes. */
  async sendAnswers(attemptId: string): Promise<void> {
    const pending = answerSaves.get(attemptId);
    const attempt = this.getAttempts().find(a => a.Attempt_ID === attemptId);
    if (!pending?.timer || attempt?.Attempt_Status !== 'IN_PROGRESS') return;
    clearTimeout(pending.timer);
    answerSaves.set(attemptId, { timer: 0 as any, lastSent: Date.now() });
    const rows = this.getResponsesForAttempt(attemptId);
    const reply = await this.syncToGas('saveAssessmentResponses', {
      attemptId,
      candidateId: attempt.Candidate_ID,
      assessmentId: attempt.Assessment_ID,
      answers: Object.fromEntries(rows.map(row => [row.Question_ID, row.Selected_Answer])),
      savedAt: new Date(serverNow()).toISOString()
    });
    if (reply?.error === 'INVALID_ACTION') {
      savesSingleAnswers = true;
      rows.forEach(response => this.syncToGas('saveAssessmentResponse', { response }));
    }
  },

  /** The question on screen and the questions marked for review, kept for a page refresh. */
  getTestView(attemptId: string): { index: number; marked: string[]; warnings: number } {
    const view = loadStorage<any>(STORAGE_KEYS.TEST_VIEW, null);
    return view?.attemptId === attemptId ? view : { index: 0, marked: [], warnings: 0 };
  },

  saveTestView(attemptId: string, view: { index: number; marked: string[]; warnings: number }): void {
    saveStorage(STORAGE_KEYS.TEST_VIEW, { attemptId, ...view });
  },

  /** What the server said about a submission, or undefined while it is on its way. */
  getSubmissionReply(attemptId: string): Promise<CentralReply | undefined> | undefined {
    return submitReplies.get(attemptId);
  },

  // ==========================================
  // DB_10_Assessment_Results: SUBMISSION & SERVER SCORING
  // ==========================================
  submitAssessmentAttempt(
    attemptId: string,
    submissionType: 'MANUAL' | 'AUTO_TIME_EXPIRED' | 'ADMIN_FORCE' = 'MANUAL',
    meta?: { tabSwitchWarnings?: number }
  ): { attempt: AssessmentAttempt; calculation: any } {
    const attempts = this.getAttempts();
    const index = attempts.findIndex(a => a.Attempt_ID === attemptId);
    if (index === -1) throw new Error('Attempt record not found');

    const attempt = attempts[index];
    const candidateId = attempt.Candidate_ID;
    const assessmentId = attempt.Assessment_ID;
    const activeSet: QuestionSetCode = attempt.Set_Code || 'SET_A';
    const setLabel = activeSet.replace('_', ' ');

    // Load responses
    const responsesList = this.getResponsesForAttempt(attemptId);
    const respMap: Record<string, { selectedAnswer: 'A' | 'B' | 'C' | 'D' | '' }> = {};
    responsesList.forEach(r => {
      respMap[r.Question_ID] = { selectedAnswer: r.Selected_Answer };
    });

    // Load official questions for the EXACT paper set taken (SET_A, SET_B, or SET_C)
    const questions = this.getTestQuestions(assessmentId, activeSet, attemptId);

    // Run authoritative scoring engine
    const calculation = ScoringEngine.calculateAssessmentScore(
      attemptId,
      candidateId,
      assessmentId,
      questions,
      respMap
    );

    // Guard against duplicate submission / duplicate email alerts
    if (isFinished(attempt)) {
      return { attempt, calculation };
    }
    // The submission carries every answer, so the waiting save is not needed.
    clearTimeout(answerSaves.get(attemptId)?.timer);
    answerSaves.delete(attemptId);

    const endIso = new Date(serverNow()).toISOString();
    const startMs = new Date(attempt.Start_Timestamp).getTime();
    const endMs = new Date(endIso).getTime();
    const timeTakenSeconds = Number.isFinite(startMs) ? Math.max(0, Math.floor((endMs - startMs) / 1000)) : 0;
    const answeredCount = Object.keys(respMap).filter(k => respMap[k].selectedAnswer).length;
    const unansweredCount = Math.max(0, questions.length - answeredCount);

    // Update attempt
    attempt.Set_Code = activeSet;
    attempt.End_Timestamp = endIso;
    attempt.Attempt_Status = submissionType === 'AUTO_TIME_EXPIRED' ? 'TIME_EXPIRED' : 'COMPLETED';
    attempt.Total_Questions = questions.length;
    attempt.Total_Marks = calculation.totalPossible;
    attempt.Answered_Questions = answeredCount;
    attempt.Score = calculation.totalScore;
    attempt.Submission_Type = submissionType;
    attempts[index] = attempt;
    saveStorage(STORAGE_KEYS.ATTEMPTS, attempts);

    // Save Section Results to DB_10_Assessment_Results
    const allResults = loadStorage<AssessmentResult[]>(STORAGE_KEYS.RESULTS, []);
    calculation.sectionResults.forEach(s => {
      const resItem: AssessmentResult = {
        Result_ID: `RES_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        Candidate_ID: candidateId,
        Assessment_ID: assessmentId,
        Attempt_ID: attemptId,
        Set_Code: activeSet,
        Section_Name: s.sectionName,
        Total_Questions: s.totalQuestions,
        Correct_Answers: s.correctAnswers,
        Score: s.score,
        Total_Marks: s.totalMarks,
        Percentage: s.totalMarks > 0 ? Math.round((s.score / s.totalMarks) * 100) : 0,
        Result_Status: 'VERIFIED'
      };
      allResults.push(resItem);
    });
    saveStorage(STORAGE_KEYS.RESULTS, allResults);

    // Update Assignment Status to COMPLETED
    const assignments = this.getAssignmentsForCandidate(candidateId);
    const assign = assignments.find(a => a.Assessment_ID === assessmentId);
    if (assign) {
      this.updateAssignment(assign.Assignment_ID, { Assignment_Status: 'COMPLETED', Set_Code: activeSet });
    }

    // Build complete question-by-question evaluation audit for the coordinator email
    const questionBreakdown = questions.map((q, idx) => {
      const selected = respMap[q.Question_ID]?.selectedAnswer || '';
      let marksAwarded = 0;
      let isCorrect = false;
      if (assessmentId === 'ASM_EI_SITUATIONAL') {
        if (selected && q.Option_Weights) {
          const weight = q.Option_Weights[selected] || 1;
          marksAwarded = weight >= 4 ? 1 : weight >= 3 ? 0.75 : weight >= 2 ? 0.5 : 0.25;
          isCorrect = weight >= 4;
        } else if (selected && selected === q.Correct_Answer) {
          marksAwarded = 1;
          isCorrect = true;
        }
      } else if (selected && selected === q.Correct_Answer) {
        marksAwarded = q.Marks || 1;
        isCorrect = true;
      }
      return {
        number: idx + 1,
        questionId: q.Question_ID,
        sectionName: q.Section_Name || 'General',
        selectedAnswer: selected || '-',
        correctAnswer: q.Correct_Answer,
        marks: assessmentId === 'ASM_EI_SITUATIONAL' ? 1 : q.Marks || 1,
        isCorrect,
        marksAwarded
      };
    });

    // Build cross-module summary across all 3 assessments for this candidate
    const assessmentMasters = this.getAssessmentMaster();
    const currentAssessment = assessmentMasters.find(a => a.Assessment_ID === assessmentId);
    const assessmentName = currentAssessment?.Assessment_Name || assessmentId;
    const candidate = this.getCandidateById(candidateId);

    const allModulesSummary = assessmentMasters.map(asm => {
      const candAsmtAttempts = attempts.filter(
        a => a.Candidate_ID === candidateId &&
             a.Assessment_ID === asm.Assessment_ID &&
             isFinished(a)
      );
      const latest = candAsmtAttempts[candAsmtAttempts.length - 1];
      return {
        assessmentId: asm.Assessment_ID,
        assessmentName: asm.Assessment_Name,
        status: latest ? latest.Attempt_Status : 'NOT_TAKEN',
        setCode: latest?.Set_Code || '-',
        score: latest ? latest.Score : null,
        totalMarks: latest?.Total_Marks || asm.Total_Marks || 30,
        percentage: latest ? Math.round((latest.Score / (latest.Total_Marks || 30)) * 100) : null
      };
    });

    submitReplies.set(attemptId, this.syncToGas('submitAssessment', {
      attemptId,
      candidateId,
      candidate,
      assessmentId,
      assessmentName,
      assessmentType: currentAssessment?.Assessment_Type || '',
      setCode: activeSet,
      setLabel,
      retakeNumber: attempt.Retake_Number || 0,
      submissionType,
      startTimestamp: attempt.Start_Timestamp,
      endTimestamp: endIso,
      durationMinutes: Math.round((attempt.Duration_Seconds || 1800) / 60),
      timeTakenSeconds,
      totalQuestions: questions.length,
      answeredQuestions: answeredCount,
      unansweredQuestions: unansweredCount,
      score: calculation.totalScore,
      totalMarks: calculation.totalPossible,
      percentageScore: calculation.percentageScore,
      sectionResults: calculation.sectionResults,
      traitScores: calculation.traitScores,
      strengths: calculation.strengths,
      developmentAreas: calculation.developmentAreas,
      questionBreakdown,
      allModulesSummary,
      tabSwitchWarnings: meta?.tabSwitchWarnings || 0,
      alertEmail: ADMIN_ALERT_EMAIL,
      sendAlert: true
    }));

    this.recordEmailAlert({
      Alert_Type: 'EVALUATION_COMPLETED',
      Candidate_ID: candidateId,
      Candidate_Name: candidate?.Full_Name || candidateId,
      Candidate_Email: candidate?.Primary_Email || candidate?.Email || '',
      Assessment_ID: assessmentId,
      Assessment_Name: assessmentName,
      Set_Code: activeSet,
      Score_Summary: `${calculation.totalScore}/${calculation.totalPossible} (${calculation.percentageScore}%)`,
      Subject: `[TRUSTGRID.AI] Test Completed & Evaluated: ${candidate?.Full_Name || candidateId} — ${assessmentName} (${setLabel}) — ${calculation.totalScore}/${calculation.totalPossible} (${calculation.percentageScore}%)`,
      Details: `Score: ${calculation.totalScore}/${calculation.totalPossible} (${calculation.percentageScore}%) • Paper: ${setLabel} • Answered: ${answeredCount}/${questions.length} • Submission: ${submissionType}`
    });

    this.logAudit(
      candidateId,
      'CANDIDATE',
      'ASSESSMENT_SUBMITTED',
      'ATTEMPT',
      attemptId,
      `Submitted ${assessmentName} (${setLabel}). Score: ${calculation.totalScore}/${calculation.totalPossible} (${calculation.percentageScore}%)`
    );

    return { attempt, calculation };
  },

  getAllResults(): AssessmentResult[] {
    return loadStorage<AssessmentResult[]>(STORAGE_KEYS.RESULTS, []);
  },

  getAssessmentResults(candidateId: string): AssessmentResult[] {
    return this.getAllResults().filter(r => r.Candidate_ID === candidateId);
  },

  // ==========================================
  // DB_11_Video_Profiles: VIDEO PROFILES & REVIEW
  // ==========================================
  getVideoProfiles(candidateId?: string): CandidateVideoProfile[] {
    const list = loadStorage<CandidateVideoProfile[]>(STORAGE_KEYS.VIDEOS, []);
    if (!candidateId) return list;
    return list.filter(v => v.Candidate_ID === candidateId);
  },

  submitVideoProfile(data: {
    candidateId: string;
    videoUrl: string;
    videoTitle?: string;
    durationSeconds?: number;
    driveFileId?: string;
  }): CandidateVideoProfile {
    const list = loadStorage<CandidateVideoProfile[]>(STORAGE_KEYS.VIDEOS, []);
    const video: CandidateVideoProfile = {
      Video_ID: `VID_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      Candidate_ID: data.candidateId,
      Video_URL: data.videoUrl,
      Drive_File_ID: data.driveFileId || '',
      Submission_Date: new Date().toISOString(),
      Review_Status: 'PENDING',
      Duration_Seconds: data.durationSeconds || 120,
      Video_Title: data.videoTitle || 'Candidate Technical Profile Video'
    };

    list.unshift(video);
    saveStorage(STORAGE_KEYS.VIDEOS, list);
    const candidate = this.getCandidateById(data.candidateId);
    this.syncToGas('submitVideoProfile', {
      video,
      candidate,
      alertEmail: ADMIN_ALERT_EMAIL,
      sendAlert: true
    });
    this.recordEmailAlert({
      Alert_Type: 'VIDEO_EVALUATION',
      Candidate_ID: data.candidateId,
      Candidate_Name: candidate?.Full_Name || data.candidateId,
      Candidate_Email: candidate?.Primary_Email || candidate?.Email || '',
      Assessment_Name: 'AI Video Profile Submission',
      Subject: `[TRUSTGRID.AI] Video Submission Ready for Evaluation: ${candidate?.Full_Name || data.candidateId}`,
      Details: `Submitted "${video.Video_Title}" (${video.Video_URL})`
    });
    this.logAudit(data.candidateId, 'CANDIDATE', 'VIDEO_PROFILE_SUBMITTED', 'VIDEO', video.Video_ID, `Submitted profile video`);

    return video;
  },

  reviewVideoProfile(videoId: string, status: 'REVIEWED' | 'REJECTED', comments: string, adminId: string): void {
    const list = loadStorage<CandidateVideoProfile[]>(STORAGE_KEYS.VIDEOS, []);
    const index = list.findIndex(v => v.Video_ID === videoId);
    if (index !== -1) {
      list[index].Review_Status = status;
      list[index].Reviewed_By = adminId;
      list[index].Review_Comments = comments;
      saveStorage(STORAGE_KEYS.VIDEOS, list);
      const video = list[index];
      const candidate = this.getCandidateById(video.Candidate_ID);
      this.syncToGas('reviewVideoProfile', {
        videoId,
        status,
        comments,
        adminId,
        reviewedBy: adminId,
        video,
        candidate,
        alertEmail: ADMIN_ALERT_EMAIL,
        sendAlert: true
      });
      this.recordEmailAlert({
        Alert_Type: 'VIDEO_EVALUATION',
        Candidate_ID: video.Candidate_ID,
        Candidate_Name: candidate?.Full_Name || video.Candidate_ID,
        Candidate_Email: candidate?.Primary_Email || candidate?.Email || '',
        Assessment_Name: `Video Evaluation: ${video.Video_Title || 'Video Profile'}`,
        Score_Summary: status,
        Subject: `[TRUSTGRID.AI] Evaluation Alert: ${candidate?.Full_Name || video.Candidate_ID} — Video ${status}`,
        Details: `Reviewed by ${adminId} • Status: ${status} • Comments: ${comments || 'N/A'}`
      });
      this.logAudit(adminId, 'ADMIN', 'VIDEO_PROFILE_REVIEWED', 'VIDEO', videoId, `Video marked as ${status} with comments: ${comments}`);
    }
  },

  // ==========================================
  // COMPATIBILITY HELPERS FOR UI & REPORTS
  // ==========================================
  getTemplates(): any[] {
    return this.getAssessmentMaster().map(a => ({
      Template_ID: a.Assessment_ID,
      Organization_ID: 'ORG_000001',
      Title: a.Assessment_Name,
      Categories: [a.Assessment_Type],
      Time_Limit_Minutes: a.Duration_Minutes,
      Passing_Score: 18,
      Total_Marks: a.Total_Marks,
      Adaptive_Enabled: false,
      Status: 'ACTIVE',
      Created_At: a.Created_Date
    }));
  },

  getQuestions(): Question[] {
    return INITIAL_QUESTIONS;
  },

  getScores(candidateId: string): ScoreRecord[] {
    const attempts = this.getAttempts().filter(a => a.Candidate_ID === candidateId && isFinished(a));
    const records: ScoreRecord[] = [];
    attempts.forEach(att => {
      const results = this.getAssessmentResults(candidateId).filter(r => r.Attempt_ID === att.Attempt_ID);
      results.forEach(r => {
        records.push({
          Score_ID: r.Result_ID,
          Attempt_ID: r.Attempt_ID,
          Candidate_ID: candidateId,
          Category: att.Assessment_ID as any,
          Trait_Name: r.Section_Name,
          Raw_Score: r.Score,
          Normalized_Score: r.Percentage,
          Sten_Score: Math.min(10, Math.max(1, Math.round((r.Percentage / 100) * 9 + 1))),
          Interpretation: `Scored ${r.Score}/${r.Total_Questions} (${r.Percentage}%)`,
          Percentile: Math.min(99, Math.max(1, r.Percentage)),
          Created_At: att.End_Timestamp || new Date().toISOString()
        });
      });
    });
    return records;
  },

  getReports(candidateId: string): FinalReport[] {
    const attempts = this.getAttempts().filter(a => a.Candidate_ID === candidateId && isFinished(a));
    if (attempts.length === 0) return [];

    const percent = (list: AssessmentAttempt[]) => {
      const possible = list.reduce((sum, a) => sum + (a.Total_Marks || 30), 0);
      return possible > 0 ? Math.round((list.reduce((sum, a) => sum + a.Score, 0) / possible) * 100) : 0;
    };
    const sections = this.getAssessmentResults(candidateId)
      .filter(r => attempts.some(a => a.Attempt_ID === r.Attempt_ID))
      .sort((a, b) => b.Percentage - a.Percentage);
    const describe = (r: AssessmentResult) => `${r.Section_Name}: ${r.Score}/${r.Total_Marks} (${r.Percentage}%)`;

    return [
      {
        Report_ID: `RPT_${candidateId}`,
        Candidate_ID: candidateId,
        Report_Type: 'PSYCHOMETRIC',
        Composite_Score: percent(attempts),
        Aptitude_Score: percent(attempts.filter(a => a.Assessment_ID === 'ASM_APTITUDE')),
        Strengths: sections.filter(r => r.Percentage >= 70).slice(0, 3).map(describe),
        Development_Areas: sections.filter(r => r.Percentage < 50).slice(-3).reverse().map(describe),
        Created_At: new Date().toISOString()
      }
    ];
  },

  saveConsent(consent: VoluntaryDisclosureConsent): void {
    const consents = loadStorage<VoluntaryDisclosureConsent[]>(STORAGE_KEYS.CONSENTS, []);
    consents.push(consent);
    saveStorage(STORAGE_KEYS.CONSENTS, consents);
    this.syncToGas('saveConsent', consent);
  }
};
