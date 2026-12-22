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
import { AuthenticatorSetup, centralAuth, CentralStepName, CentralUser } from './central-client';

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

function loadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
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
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.error('Failed saving storage for key: ' + key, e);
  }
}

type PendingSync = { owner: string; body: Record<string, any> };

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
  async syncToGas(action: string, payload: any): Promise<void> {
    const owner = this.getCurrentSession()?.user.User_ID;
    if (!owner) return;
    const body = { action, ...this.sanitizeForGas(payload) };
    const reply = await centralAuth.sheet(body);
    if (reply.isTemporary) {
      const queue = loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []);
      saveStorage(STORAGE_KEYS.SYNC_QUEUE, [...queue, { owner, body }].slice(-500));
    } else {
      if (!reply.success) console.warn(`[Sync] ${action} was refused:`, reply.message);
      await this.flushSyncQueue();
    }
  },

  /** Sends again what could not be sent while the connection was down. */
  async flushSyncQueue(): Promise<void> {
    const owner = this.getCurrentSession()?.user.User_ID;
    const queue = loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []);
    if (!owner || !queue.some(item => item.owner === owner)) return;
    saveStorage(STORAGE_KEYS.SYNC_QUEUE, queue.filter(item => item.owner !== owner));
    const mine = queue.filter(item => item.owner === owner);
    for (let i = 0; i < mine.length; i++) {
      const reply = await centralAuth.sheet(mine[i].body);
      if (reply.isTemporary) {
        const added = loadStorage<PendingSync[]>(STORAGE_KEYS.SYNC_QUEUE, []);
        saveStorage(STORAGE_KEYS.SYNC_QUEUE, [...mine.slice(i), ...added]);
        return;
      }
    }
  },

  /** A candidate receives only their own record; the administrator receives all of them. */
  async pullAllFromGas(): Promise<{ success: boolean; count: number }> {
    if (typeof window === 'undefined' || !this.getCurrentSession()) return { success: false, count: 0 };
    await this.flushSyncQueue();

    const json = await centralAuth.sheet({ action: 'getCandidates' });
    if (!json.success || !Array.isArray(json.data)) return { success: false, count: 0 };
    this.mergeCandidates(json.data);
    return { success: true, count: json.data.length };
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
    const candidateId = `CAN_${new Date().getFullYear()}_${String(candidates.length + 1).padStart(3, '0')}`;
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

  updateCandidate(id: string, updates: Partial<Candidate>): Candidate {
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

    this.syncToGas('updateCandidateProfile', { candidate: updated });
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

  saveFullAcademicProfile(candidateId: string, profile: CandidateFullAcademicProfile): void {
    const all = loadStorage<AcademicProfileRecord[]>(STORAGE_KEYS.ACADEMIC_PROFILES, INITIAL_ACADEMIC_PROFILES);
    const filtered = all.filter(a => a.Candidate_ID !== candidateId);
    const now = new Date().toISOString();

    // 10th Standard Record
    const rec10: AcademicProfileRecord = {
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
    };
    filtered.push(rec10);

    // 12th Standard Record
    const rec12: AcademicProfileRecord = {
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
    };
    filtered.push(rec12);

    // College Semesters Record
    const recCollege: AcademicProfileRecord = {
      Academic_Record_ID: `ACAD_COL_${candidateId}`,
      Candidate_ID: candidateId,
      Education_Level: 'COLLEGE_SEMESTER',
      School_or_College: profile.college.collegeName,
      Board_or_University: 'Campus Affiliated University',
      Passing_Year: '2026',
      Overall_CGPA: profile.college.overallCGPA,
      Backlogs: profile.college.backlogs,
      Arrears_History: profile.college.arrearsHistory,
      Semester_Number: profile.college.semesters.length,
      Semester_CGPA: profile.college.semesters.length > 0 ? profile.college.semesters[profile.college.semesters.length - 1].cgpa : 0,
      Created_At: now
    };
    filtered.push(recCollege);

    saveStorage(STORAGE_KEYS.ACADEMIC_PROFILES, filtered);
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

  saveEntranceExams(candidateId: string, exams: EntranceExamRecord[]): void {
    const list = loadStorage<EntranceExamRecord[]>(STORAGE_KEYS.ENTRANCE_EXAMS, INITIAL_ENTRANCE_EXAMS);
    const filtered = list.filter(e => e.Candidate_ID !== candidateId);
    filtered.push(...exams);
    saveStorage(STORAGE_KEYS.ENTRANCE_EXAMS, filtered);
    this.syncToGas('saveEntranceExamDetails', { candidateId, exams });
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

  getQuestionBank(assessmentId?: string, setCode?: QuestionSetCode): QuestionBankItem[] {
    let all = loadStorage<QuestionBankItem[]>(STORAGE_KEYS.QUESTIONS, INITIAL_QUESTION_BANK);
    // Ensure all 270 questions across SET_A, SET_B, and SET_C are always loaded
    if (!all || all.length < INITIAL_QUESTION_BANK.length || !all.some(q => q.Set_Code === 'SET_B') || !all.some(q => q.Set_Code === 'SET_C')) {
      all = INITIAL_QUESTION_BANK;
      saveStorage(STORAGE_KEYS.QUESTIONS, INITIAL_QUESTION_BANK);
    }
    const targetSet = setCode || 'SET_A';
    if (!assessmentId || assessmentId === 'ALL') {
      if (setCode) return all.filter(q => (q.Set_Code || 'SET_A') === setCode);
      return all;
    }
    const filtered = all.filter(q => {
      const matchAsm = q.Assessment_ID === assessmentId;
      if (!matchAsm) return false;
      return (q.Set_Code || 'SET_A') === targetSet;
    });
    return filtered;
  },

  createQuestion(question: QuestionBankItem): QuestionBankItem {
    const questions = this.getQuestionBank();
    questions.push(question);
    saveStorage(STORAGE_KEYS.QUESTIONS, questions);
    this.syncToGas('createQuestion', { question });
    return question;
  },

  updateQuestion(id: string, updates: Partial<QuestionBankItem>): QuestionBankItem {
    const questions = this.getQuestionBank();
    const index = questions.findIndex(q => q.Question_ID === id);
    if (index === -1) throw new Error('Question not found');
    questions[index] = { ...questions[index], ...updates };
    saveStorage(STORAGE_KEYS.QUESTIONS, questions);
    this.syncToGas('updateQuestion', { question: questions[index] });
    return questions[index];
  },

  deleteQuestion(id: string): void {
    const questions = this.getQuestionBank().filter(q => q.Question_ID !== id);
    saveStorage(STORAGE_KEYS.QUESTIONS, questions);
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
      const existing = this.getQuestionBank();
      const combined = [...existing, ...valid];
      saveStorage(STORAGE_KEYS.QUESTIONS, combined);
      this.syncToGas('importQuestions', { questions: valid });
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
    if (input.Maximum_Capacity < 1) throw new Error('Maximum capacity must be at least 1.');
    const now = new Date().toISOString();
    const batch: AssessmentBatch = {
      ...input,
      Batch_ID: `B${String(Date.now()).slice(-6)}`,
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
    batches[index] = { ...batches[index], ...updates, Updated_At: new Date().toISOString() };
    saveStorage(STORAGE_KEYS.BATCHES, batches);
    if (updates.Assessment_Date || updates.Start_Time || updates.End_Time) {
      const candidateIds = this.getBatchCandidates(batchId).map(row => row.Candidate_ID);
      const assignments = this.getAssignments();
      candidateIds.forEach(candidateId => {
        assignments.forEach((assignment, assignmentIndex) => {
          if (assignment.Candidate_ID === candidateId) {
            assignments[assignmentIndex] = {
              ...assignment,
              Scheduled_Date: batches[index].Assessment_Date,
              Scheduled_Start_Time: batches[index].Start_Time,
              Duration_Minutes: assignment.Duration_Minutes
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

  assignCandidatesToBatch(batchId: string, candidateIds: string[]): AssessmentBatch {
    const batch = this.getBatches().find(b => b.Batch_ID === batchId);
    if (!batch) throw new Error('Batch not found.');
    if (batch.Status !== 'ACTIVE') throw new Error('Activate the batch before assigning candidates.');

    const existing = this.getBatchCandidates();
    const uniqueIds = Array.from(new Set(candidateIds));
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
    const updated = existing.filter(row => !(row.Batch_ID === batchId && !uniqueIds.includes(row.Candidate_ID)));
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
          Duration_Minutes: assessment.Duration_Minutes,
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
    this.syncToGas('assignCandidatesToBatch', { batchId, candidateIds: uniqueIds, setCode: batch.Set_Code });
    return batch;
  },

  removeCandidateFromBatch(batchId: string, candidateId: string): void {
    const rows = this.getBatchCandidates().filter(row => !(row.Batch_ID === batchId && row.Candidate_ID === candidateId));
    saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, rows);
  },

  markCandidateAttendance(batchId: string, candidateId: string, status: 'PRESENT' | 'ABSENT'): void {
    const rows = this.getBatchCandidates();
    const row = rows.find(r => r.Batch_ID === batchId && r.Candidate_ID === candidateId);
    if (row) {
      row.Attendance_Status = status;
      saveStorage(STORAGE_KEYS.BATCH_CANDIDATES, rows);
      this.syncToGas('markCandidateAttendance', { batchId, candidateId, status });
    }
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
    const now = Date.now();
    const opensAt = batch ? new Date(`${batch.Assessment_Date}T${batch.Start_Time}`).getTime() : NaN;
    const closesAt = batch ? new Date(`${batch.Assessment_Date}T${batch.End_Time}`).getTime() : NaN;

    const assessments = this.getAssessmentMaster().map((assessment, index) => {
      const info = CONSOLIDATED_ASSESSMENTS.find(c => c.assessmentId === assessment.Assessment_ID);
      const attempt = [...attempts].reverse().find(a => a.Assessment_ID === assessment.Assessment_ID);

      let status: CandidateAssessmentStatus = 'LOCKED';
      if (attempt?.Attempt_Status === 'COMPLETED' || attempt?.Attempt_Status === 'TIME_EXPIRED') status = 'COMPLETED';
      else if (attempt?.Attempt_Status === 'IN_PROGRESS') status = 'IN_PROGRESS';
      else if (batch?.Status === 'ACTIVE' && this.isAssessmentLive(assessment.Assessment_ID)) {
        if (now < opensAt) status = 'NOT_STARTED';
        else if (now < closesAt) status = 'AVAILABLE';
      }

      return {
        id: assessment.Assessment_ID,
        order: info?.order ?? index + 1,
        title: info?.shortName || assessment.Assessment_Name,
        description: info?.description || '',
        durationMinutes: assessment.Duration_Minutes,
        status
      };
    });

    return {
      batch: batch && { name: batch.Batch_Name, date: batch.Assessment_Date, startTime: batch.Start_Time, endTime: batch.End_Time },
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

    // If resetAttempt requested, unlock completed attempt so candidate can retake
    if (options.resetAttempt) {
      const attempts = this.getAttempts();
      const attIdx = attempts.findIndex(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
      if (attIdx !== -1) {
        attempts[attIdx].Attempt_Status = 'SCHEDULED' as any;
        attempts[attIdx].Score = 0;
        saveStorage(STORAGE_KEYS.ATTEMPTS, attempts);
      }
    }

    // If an attempt is currently IN_PROGRESS and duration was increased, extend End_Timestamp_Deadline
    if (typeof options.durationMinutes === 'number') {
      const attempts = this.getAttempts();
      const activeAtt = attempts.find(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId && a.Attempt_Status === 'IN_PROGRESS');
      if (activeAtt) {
        const startTime = new Date(activeAtt.Start_Timestamp).getTime();
        activeAtt.End_Timestamp_Deadline = new Date(startTime + options.durationMinutes * 60 * 1000).toISOString();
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
      academicProfile?: CandidateFullAcademicProfile;
      entranceExams?: EntranceExamRecord[];
      activities?: Partial<CandidateActivitiesRecord>;
    }
  ): Candidate {
    const updated = this.updateCandidate(candidateId, updates.candidate);
    if (updates.academicProfile) {
      this.saveFullAcademicProfile(candidateId, updates.academicProfile);
    }
    if (updates.entranceExams) {
      this.saveEntranceExams(candidateId, updates.entranceExams);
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
    return this.getAttempts().find(a => a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId);
  },

  /**
   * Server-authoritative start attempt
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

    if (latestAttempt && (latestAttempt.Attempt_Status === 'COMPLETED' || latestAttempt.Attempt_Status === 'TIME_EXPIRED') && !assign?.Retake_Approved) {
      throw new Error('This assessment has already been completed. Retakes require administrator authorization.');
    }

    const resolvedSetCode: QuestionSetCode = setCode || assign?.Set_Code || 'SET_A';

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
    const now = new Date();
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
      Total_Questions: 30,
      Answered_Questions: 0,
      Score: 0,
      Total_Marks: 30,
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

    this.syncToGas('startAssessment', {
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
    });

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
    this.syncToGas('saveAssessmentResponse', { response: record });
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
    const questions = this.getQuestionBank(assessmentId, activeSet);

    // Run authoritative scoring engine
    const calculation = ScoringEngine.calculateAssessmentScore(
      attemptId,
      candidateId,
      assessmentId,
      questions,
      respMap
    );

    // Guard against duplicate submission / duplicate email alerts
    if (attempt.Attempt_Status === 'COMPLETED' || attempt.Attempt_Status === 'TIME_EXPIRED') {
      return { attempt, calculation };
    }

    const endIso = new Date().toISOString();
    const startMs = new Date(attempt.Start_Timestamp).getTime();
    const endMs = new Date(endIso).getTime();
    const timeTakenSeconds = Number.isFinite(startMs) ? Math.max(0, Math.floor((endMs - startMs) / 1000)) : 0;
    const answeredCount = Object.keys(respMap).filter(k => respMap[k].selectedAnswer).length;
    const unansweredCount = Math.max(0, calculation.totalPossible - answeredCount);

    // Update attempt
    attempt.Set_Code = activeSet;
    attempt.End_Timestamp = endIso;
    attempt.Attempt_Status = submissionType === 'AUTO_TIME_EXPIRED' ? 'TIME_EXPIRED' : 'COMPLETED';
    attempt.Total_Questions = calculation.totalPossible;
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
        Total_Marks: s.totalQuestions,
        Percentage: s.totalQuestions > 0 ? Math.round((s.score / s.totalQuestions) * 100) : 0,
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
             (a.Attempt_Status === 'COMPLETED' || a.Attempt_Status === 'TIME_EXPIRED')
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

    this.syncToGas('submitAssessment', {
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
      totalQuestions: calculation.totalPossible,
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
    });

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
      Details: `Score: ${calculation.totalScore}/${calculation.totalPossible} (${calculation.percentageScore}%) • Paper: ${setLabel} • Answered: ${answeredCount}/${calculation.totalPossible} • Submission: ${submissionType}`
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

  getAssessmentResults(candidateId: string): AssessmentResult[] {
    const list = loadStorage<AssessmentResult[]>(STORAGE_KEYS.RESULTS, []);
    return list.filter(r => r.Candidate_ID === candidateId);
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
    const attempts = this.getAttempts().filter(a => a.Candidate_ID === candidateId && a.Attempt_Status === 'COMPLETED');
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
    const attempts = this.getAttempts().filter(a => a.Candidate_ID === candidateId && a.Attempt_Status === 'COMPLETED');
    if (attempts.length === 0) return [];

    const totalEarned = attempts.reduce((acc, curr) => acc + curr.Score, 0);
    const totalPossible = attempts.length * 30;
    const compositePct = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;

    return [
      {
        Report_ID: `RPT_${candidateId}`,
        Candidate_ID: candidateId,
        Report_Type: 'PSYCHOMETRIC',
        Composite_Score: compositePct,
        Aptitude_Score: Math.round(((attempts.find(a => a.Assessment_ID === 'ASM_APTITUDE')?.Score || 0) / 30) * 100),
        Strengths: [
          'High quantitative precision and logical induction',
          'Sound reading comprehension and critical inference under timed conditions',
          'Collaborative conflict de-escalation and ethical responsibility'
        ],
        Development_Areas: [
          'Further refine speed on non-linear data interpretation matrices',
          'Continue expanding asynchronous documentation practices'
        ],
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
