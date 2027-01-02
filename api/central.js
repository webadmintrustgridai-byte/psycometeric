import { CentralAuthError, createCentralAuth } from './_central/core.js';
import { answerWith, checkAnswers, describeAi, generateQuestions } from './_ai/questions.js';

/** The existing assessment record of a candidate, matched by email, or a new one. */
async function openAssessmentRecord(candidate, helpers) {
  // A local copy without a connected Google Sheet has no list to look in and adds nobody to it.
  const isLocalOnly = !process.env.APPS_SCRIPT_URL && process.env.NODE_ENV !== 'production';
  let rows = isLocalOnly ? [] : null;
  if (!isLocalOnly) {
    try {
      const reply = await (await helpers.readFromAppsScript({ action: 'getCandidates' })).json();
      if (reply.success && Array.isArray(reply.data)) rows = reply.data;
    } catch (error) {
      console.warn('[central] Candidate list could not be read.', error);
    }
  }

  const isEmail = row => String(row.Primary_Email || '').trim().toLowerCase() === candidate.email;
  let record =
    rows?.find(row => row.Candidate_ID === candidate.appRecordId) ?? rows?.find(isEmail);
  if (!record) {
    if (!rows && !candidate.appRecordId) {
      throw new Error('The candidate may already have a record, so none was created.');
    }
    record = {
      Candidate_ID:
        candidate.appRecordId ||
        `CAN_${candidate.candidateId.replace(/-/g, '').slice(0, 12).toUpperCase()}`,
      Full_Name: candidate.fullName,
      Primary_Email: candidate.email,
      Mobile_Number: candidate.mobileNumber,
      ...(candidate.dateOfBirth && { Date_of_Birth: candidate.dateOfBirth })
    };
    if (rows && !isLocalOnly) {
      await helpers.syncRecord({
        recordType: 'registerCandidate',
        recordKey: record.Candidate_ID,
        candidateId: candidate.candidateId,
        actorAuthUserId: candidate.authUserId,
        payload: { action: 'registerCandidate', candidate: record, sendAlert: false }
      });
    }
  }
  if (record.Candidate_ID !== candidate.appRecordId) {
    if (!(await helpers.saveAppRecordId(candidate.candidateId, record.Candidate_ID))) {
      throw new Error('The assessment ID could not be linked to the candidate.');
    }
    candidate.appRecordId = record.Candidate_ID;
  }
  return { candidate: record };
}

/** Lets a candidate write only under their own assessment ID, whatever the browser sent. */
function asCandidate(payload, { candidate, admin }) {
  if (admin) return {};
  const ownId = candidate.appRecordId;
  if (!ownId) throw new CentralAuthError('Please sign in again.', 401);
  const ids = [
    payload,
    payload.candidate,
    payload.attempt,
    payload.response,
    payload.video,
    payload.activities,
    ...(Array.isArray(payload.exams) ? payload.exams : [])
  ].flatMap(item => [item?.Candidate_ID, item?.candidateId]);
  if (ids.some(id => id !== undefined && id !== ownId)) {
    throw new CentralAuthError('You can change only your own records.', 403);
  }
  // Alerts go to the administrator address from the settings, never to one from the browser.
  const { alertEmail, recipientEmail, ...rest } = payload;
  const adminEmail = process.env.VITE_ADMIN_ALERT_EMAIL;
  return { payload: { ...rest, candidateId: ownId, ...(adminEmail && { alertEmail: adminEmail }) } };
}

/** The server, not the browser, says when a test started or ended and that the rules apply. */
function underExamRules(payload, context) {
  const checked = asCandidate(payload, context);
  if (context.admin) return checked;
  return {
    payload: {
      ...checked.payload,
      enforceRules: true,
      serverReceivedAt: new Date().toISOString()
    }
  };
}

const candidateAction = (key, extra = {}) => ({
  access: 'candidate',
  key,
  prepare: asCandidate,
  ...extra
});
const adminAction = key => ({ access: 'admin', key });
/** Decisions are recorded under the signed-in administrator, not under a name from the browser. */
const adminDecision = key => ({
  access: 'admin',
  key,
  prepare: (payload, { admin }) => ({ payload: { ...payload, adminId: admin.email || 'ADM_001' } })
});

/** Opens a sign-in account for each imported candidate. People who have one are left unchanged. */
async function openAccounts(payload, { helpers }) {
  const people = Array.isArray(payload.candidates) ? payload.candidates : [];
  if (people.length > 25) throw new CentralAuthError('Send at most 25 candidates at a time.', 400);
  const accounts = {};
  const candidates = await Promise.all(
    people.map(async person => {
      const email = String(person?.Primary_Email || '').trim().toLowerCase();
      const { candidateId, status } = await helpers.openAccount({
        email,
        fullName: person?.Full_Name,
        mobileNumber: person?.Mobile_Number,
        dateOfBirth: person?.Date_of_Birth
      });
      accounts[email] = status;
      return { ...person, Primary_Email: email, ...(candidateId && { centralCandidateId: candidateId }) };
    })
  );
  return { payload: { ...payload, candidates, accounts } };
}
const attemptOf = attemptId => ({ recordType: 'startAssessment', recordKey: attemptId });

const central = createCentralAuth({
  applicationId: 'online_testing',
  cookiePrefix: 'tgtest',
  // The administrator signs in with the email and password alone, by the owner's decision.
  requireAdminMfa: false,
  // Reviewers sign in here, but can use only /api/workspace. Every action below refuses them.
  allowReviewers: true,
  allowSignUp: false,
  sessionCacheMs: 15_000,
  onCandidateSignIn: openAssessmentRecord,
  actions: {
    getCandidates: {
      access: 'candidate',
      read: true,
      filter: (reply, { candidate }) => ({
        ...reply,
        data: (reply.data || []).filter(row => row.Candidate_ID === candidate.appRecordId)
      })
    },
    getEmailAlerts: { access: 'admin', read: true },
    getAdminSnapshot: { access: 'admin', read: true },
    getCandidateRecord: { access: 'admin', read: true },
    getItemStatistics: { access: 'admin', read: true },
    checkDatabaseHealth: { access: 'admin', read: true },
    getAutomationData: { access: 'admin', read: true },
    getScoreCheck: { access: 'admin', read: true },
    // These are answered here. The key of the AI service never leaves the server.
    getAiStatus: { access: 'admin', read: true, answer: () => ({ success: true, data: describeAi() }) },
    generateQuestions: { access: 'admin', read: true, answer: payload => answerWith(() => generateQuestions(payload)) },
    checkAnswers: { access: 'admin', read: true, answer: payload => answerWith(() => checkAnswers(payload)) },
    // A candidate always receives their own batch and attempts, whatever ID the browser sent.
    getCandidatePortal: {
      access: 'candidate',
      read: true,
      prepare: (payload, { candidate, admin }) => {
        if (admin) return {};
        if (!candidate.appRecordId) throw new CentralAuthError('Please sign in again.', 401);
        return { payload: { action: 'getCandidatePortal', candidateId: candidate.appRecordId } };
      }
    },
    testEmailAlert: { access: 'admin', read: true },
    sendAllTestEmails: { access: 'admin', read: true },

    logAuditEvent: {
      access: 'candidate',
      key: p => p.Log_ID,
      prepare: (payload, { candidate, admin }) =>
        admin
          ? {}
          : { payload: { ...payload, User_ID: candidate.appRecordId, User_Role: 'CANDIDATE' } }
    },
    updateCandidateProfile: candidateAction(p => p.candidate?.Candidate_ID, {
      prepare: (payload, context) => {
        const checked = asCandidate(payload, context);
        if (context.admin) return checked;
        // Approval and the sign-in email are decided by the administrator.
        const { Registration_Status, Verification_Status, Approval_Date, Approved_By, ...own } =
          checked.payload.candidate || {};
        return {
          payload: {
            ...checked.payload,
            candidate: {
              ...own,
              Candidate_ID: context.candidate.appRecordId,
              Primary_Email: context.candidate.email
            }
          }
        };
      }
    }),
    saveAcademicProfile: candidateAction(p => p.candidateId),
    saveCandidateActivities: candidateAction(p => p.candidateId),
    saveEntranceExamDetails: candidateAction(p => p.candidateId),
    startAssessment: candidateAction(p => p.attempt?.Attempt_ID, { prepare: underExamRules }),
    saveAssessmentResponses: candidateAction(p => p.attemptId, {
      belongsTo: p => attemptOf(p.attemptId)
    }),
    saveAssessmentResponse: candidateAction(
      p => `${p.response?.Attempt_ID}:${p.response?.Question_ID}`,
      { belongsTo: p => attemptOf(p.response?.Attempt_ID) }
    ),
    submitAssessment: candidateAction(p => p.attemptId, {
      prepare: underExamRules,
      belongsTo: p => attemptOf(p.attemptId)
    }),
    submitVideoProfile: candidateAction(p => p.video?.Video_ID),
    saveConsent: candidateAction(),

    registerCandidate: {
      access: 'admin',
      key: p => p.candidate?.Candidate_ID,
      // A candidate the administrator adds gets the account that opens all the portals.
      prepare: async ({ candidate }, { helpers }) => {
        const { candidateId } = await helpers.openAccount({
          email: candidate?.Primary_Email,
          fullName: candidate?.Full_Name,
          mobileNumber: candidate?.Mobile_Number,
          dateOfBirth: candidate?.Date_of_Birth
        });
        return { candidateId };
      }
    },
    importCandidates: { access: 'admin', key: p => p.importId, prepare: openAccounts },
    setCandidateStatus: adminAction(),
    adminUpdateCandidateMaster: adminAction(),
    adminOverrideAssessment: adminAction(),
    authorizeRetake: adminAction(),
    clearCandidateRecords: adminAction(),
    scheduleAssessment: adminAction(),
    reviewVideoProfile: adminAction(),
    updateAssessmentLiveState: adminAction(p => p.assessmentId),
    updateAllAssessmentsLive: adminAction(() => 'all'),
    createQuestion: adminAction(p => p.question?.Question_ID),
    updateQuestion: adminAction(p => p.question?.Question_ID),
    deleteQuestion: adminAction(p => p.questionId),
    importQuestions: adminAction(),
    createAssessmentSet: adminAction(p => p.set?.Set_ID),
    updateAssessmentSet: adminAction(p => p.set?.Set_ID),
    saveSetVersion: adminDecision(),
    saveQuestionDrafts: adminAction(),
    reviewQuestionDraft: adminDecision(),
    saveAgent: adminDecision(p => p.agentId),
    saveAgentRun: adminAction(p => p.run?.Run_ID),
    reviewAgentRun: adminDecision(p => p.runId),
    prepareMessages: adminAction(),
    reviewMessages: adminDecision(),
    sendMessages: adminDecision(),
    saveMessageSettings: adminDecision(),
    createBatch: adminAction(p => p.batch?.Batch_ID),
    updateBatch: adminAction(p => p.batch?.Batch_ID),
    assignCandidatesToBatch: adminAction(),
    removeCandidateFromBatch: adminAction(),
    markCandidateAttendance: adminAction()
  }
});

export const GET = central.handleRequest;
export const POST = central.handleRequest;
