/**
 * TRUSTGRID.AI - STANDARDIZED CAMPUS PSYCHOMETRIC & VIDEO ASSESSMENT DATABASE
 * Fresh Deduplication-Safe Google Apps Script Backend (14 Standardized Relational Sheets)
 * Concurrency Safety with LockService • Atomic Upserts • Server-Authoritative Timers & Scoring
 * 
 * Target Spreadsheet ID: 16F6thCNBYdceto8Sxvf0t3Ldi9ao4lBokUGoOf8D0sI
 * Master Admin Alert Email: poojasri.trustgrid@gmail.com
 *
 * Instructions:
 * 1. Open Google Sheets (https://docs.google.com/spreadsheets/d/16F6thCNBYdceto8Sxvf0t3Ldi9ao4lBokUGoOf8D0sI).
 * 2. Click Extensions > Apps Script.
 * 3. Replace all existing code in Code.gs with this entire script.
 * 4. Click 'Save' (Ctrl+S / Cmd+S).
 * 5. Run setupMasterDatabase() once to automatically provision every sheet (including DB_0_Admin_Dashboard, DB_16_User_Test_Results & DB_18_Batches) with headers (idempotent, no duplicates).
 * 6. Run testAdminEmailAlerts() once to authorize MailApp email permissions and verify delivery to poojasri.trustgrid@gmail.com.
 * 7. (Optional) Run refreshAdminDashboard() anytime to rebuild the DB_0_Admin_Dashboard summary & per-user score matrix.
 * 8. (Optional) Run syncUserTestResultsSheet() anytime to backfill existing attempts into DB_16_User_Test_Results.
 * 9. (Optional) Run deduplicateDatabase() if there are existing duplicated rows to cleanly purge them.
 * 10. Click Deploy > Manage Deployments > Edit > New Version > Deploy.
 * 11. Open <WEB_APP_URL>?action=dashboard in any browser for the live interactive Apps Script Web Dashboard!
 * 12. Ensure Web App execution is set to:
 *    - Execute as: 'Me'
 *    - Who has access: 'Anyone'
 */

var ADMIN_ALERT_EMAIL = 'poojasri.trustgrid@gmail.com';

var DB_TABS = {
  ADMIN_DASHBOARD: 'DB_0_Admin_Dashboard',
  CANDIDATES: 'DB_1_Candidates',
  ACADEMIC_PROFILE: 'DB_2_Academic_Profile',
  ACTIVITIES: 'DB_3_Candidate_Activities',
  ENTRANCE_EXAMS: 'DB_4_Entrance_Exams',
  ASSESSMENT_MASTER: 'DB_5_Assessment_Master',
  QUESTION_BANK: 'DB_6_Question_Bank',
  ASSIGNMENTS: 'DB_7_Assessment_Assignments',
  ATTEMPTS: 'DB_8_Assessment_Attempts',
  RESPONSES: 'DB_9_Assessment_Responses',
  RESULTS: 'DB_10_Assessment_Results',
  VIDEO_PROFILES: 'DB_11_Video_Profiles',
  ADMIN_USERS: 'DB_12_Admin_Users',
  CONFIG: 'DB_13_System_Configuration',
  AUDIT_LOG: 'DB_14_Audit_Log',
  EMAIL_ALERTS: 'DB_15_Email_Alerts',
  USER_TEST_RESULTS: 'DB_16_User_Test_Results',
  ASSESSMENT_SETS: 'DB_17_Assessment_Sets',
  BATCHES: 'DB_18_Batches',
  BATCH_CANDIDATES: 'DB_19_Batch_Candidates',
  ANSWER_DRAFTS: 'DB_20_Answer_Drafts',
  SET_VERSIONS: 'DB_21_Set_Versions',
  QUESTION_DRAFTS: 'DB_22_AI_Question_Drafts',
  AI_AGENTS: 'DB_23_AI_Agents',
  AGENT_RUNS: 'DB_24_AI_Agent_Runs',
  COMMUNICATIONS: 'DB_25_Communications'
};

var SCRIPT_VERSION = '6.1.0';

/** The titles and order that candidates see in the app. */
var ASSESSMENT_TITLES = {
  ASM_COMPREHENSION: 'Assessment 1 – Communication, English & Comprehension',
  ASM_APTITUDE: 'Assessment 2 – Aptitude & Reasoning',
  ASM_EI_SITUATIONAL: 'Assessment 3 – Basic Psychometric Assessment'
};

/** These only read, so they do not wait for the lock that writes take. */
var READ_ACTIONS = [
  'healthCheck', 'getQuestions', 'getEmailAlerts', 'getCandidates', 'getAssignments', 'getAttempts',
  'getCandidateAttempts', 'getResults', 'getUserTestResults', 'getDashboardData', 'getVideoProfiles',
  'getAcademicProfiles', 'getEntranceExams', 'getAuditLogs', 'getAdminSnapshot', 'getCandidatePortal',
  'getCandidateRecord', 'getItemStatistics', 'checkDatabaseHealth', 'getAutomationData', 'getScoreCheck'
];

var SCHEMAS = {
  DB_1_Candidates: [
    'Candidate_ID', 'Registration_Date', 'Full_Name', 'Primary_Email', 'Secondary_Email',
    'Mobile_Number', 'WhatsApp_Number', 'Date_of_Birth', 'College_Name', 'Department',
    'Degree', 'Academic_Year', 'Current_Semester', 'College_ID_Number', 'Photograph_URL',
    'Registration_Status', 'Profile_Status', 'Approval_Date', 'Approved_By',
    'Account_Status', 'Application_Status', 'Last_Updated'
  ],
  DB_2_Academic_Profile: [
    'Academic_Record_ID', 'Candidate_ID', 'Education_Level', 'School_or_College', 'Board_or_University',
    'Passing_Year', 'Mathematics_Marks', 'Science_Marks', 'Physics_Marks', 'Chemistry_Marks',
    'English_Marks', 'Total_Marks', 'Percentage', 'Semester_Number', 'Semester_Marks',
    'Semester_CGPA', 'Overall_CGPA', 'Backlogs'
  ],
  DB_3_Candidate_Activities: [
    'Activity_ID', 'Candidate_ID', 'NCC_Participation', 'Sports_Activities', 'Extracurricular_Activities',
    'Achievements', 'Resume_URL', 'College_ID_URL', 'Certificates_URL'
  ],
  DB_4_Entrance_Exams: [
    'Exam_Record_ID', 'Candidate_ID', 'Examination_Name', 'Examination_Year', 'Score',
    'Percentile', 'Rank', 'Scorecard_URL'
  ],
  DB_5_Assessment_Master: [
    'Assessment_ID', 'Assessment_Name', 'Assessment_Type', 'Duration_Minutes', 'Total_Questions',
    'Total_Marks', 'Negative_Marking', 'Assessment_Status', 'Created_Date', 'Created_By'
  ],
  DB_6_Question_Bank: [
    'Question_ID', 'Assessment_ID', 'Section_Name', 'Question_Text', 'Option_A',
    'Option_B', 'Option_C', 'Option_D', 'Correct_Answer', 'Marks',
    'Difficulty_Level', 'Explanation', 'Question_Status',
    'Set_Code', 'Passage_ID', 'Passage_Text', 'Situation_ID', 'Situation_Text', 'Option_Weights',
    'Topic_Tags', 'Language', 'Source'
  ],
  DB_7_Assessment_Assignments: [
    'Assignment_ID', 'Candidate_ID', 'Assessment_ID', 'Scheduled_Date', 'Scheduled_Start_Time',
    'Assignment_Status', 'Approved_By', 'Attempt_Allowed', 'Retake_Approved', 'Duration_Minutes', 'Retake_Reason', 'Set_Code'
  ],
  DB_8_Assessment_Attempts: [
    'Attempt_ID', 'Candidate_ID', 'Assessment_ID', 'Start_Timestamp', 'End_Timestamp',
    'End_Timestamp_Deadline', 'Duration_Seconds', 'Attempt_Status', 'Total_Questions', 'Answered_Questions',
    'Score', 'Total_Marks', 'Submission_Type', 'Retake_Number', 'Set_Code',
    'Tab_Switch_Warnings', 'Late_Seconds', 'Server_Started_At', 'Set_Version'
  ],
  DB_9_Assessment_Responses: [
    'Response_ID', 'Attempt_ID', 'Candidate_ID', 'Assessment_ID', 'Question_ID',
    'Selected_Answer', 'Marks_Awarded', 'Answer_Timestamp'
  ],
  DB_10_Assessment_Results: [
    'Result_ID', 'Candidate_ID', 'Assessment_ID', 'Attempt_ID', 'Section_Name',
    'Total_Questions', 'Correct_Answers', 'Score', 'Total_Marks', 'Percentage',
    'Result_Status', 'Set_Code'
  ],
  DB_11_Video_Profiles: [
    'Video_ID', 'Candidate_ID', 'Video_Title', 'Video_URL', 'Drive_File_ID', 'Duration_Seconds',
    'Submission_Date', 'Review_Status', 'Reviewed_By', 'Review_Comments'
  ],
  DB_12_Admin_Users: [
    'Admin_ID', 'Admin_Name', 'Email', 'Role', 'Password_Hash',
    'Account_Status', 'Created_Date', 'Last_Login'
  ],
  DB_13_System_Configuration: [
    'Config_ID', 'Config_Name', 'Config_Value', 'Updated_By', 'Updated_Date'
  ],
  DB_14_Audit_Log: [
    'Log_ID', 'User_ID', 'User_Role', 'Action', 'Entity_Type',
    'Entity_ID', 'Timestamp', 'IP_Address', 'Details'
  ],
  DB_15_Email_Alerts: [
    'Alert_ID', 'Timestamp_IST', 'Alert_Type', 'Recipient_Email',
    'Candidate_ID', 'Candidate_Name', 'Candidate_Email',
    'Assessment_ID', 'Assessment_Name', 'Set_Code',
    'Score', 'Total_Marks', 'Percentage',
    'Subject', 'Delivery_Status', 'Details'
  ],
  DB_16_User_Test_Results: [
    'Record_ID', 'Attempt_ID', 'Candidate_ID', 'User_Name', 'User_Email',
    'Mobile_Number', 'College_Name', 'Department', 'Roll_Number',
    'Assessment_ID', 'Test_Name', 'Paper_Set', 'Test_Status',
    'Marks_Scored', 'Total_Marks', 'Score_Display', 'Percentage',
    'Performance_Band', 'Questions_Answered', 'Section_Wise_Marks',
    'Cumulative_Score_All_Tests', 'Tab_Switch_Warnings', 'Submission_Type',
    'Started_At_IST', 'Completed_At_IST', 'Time_Taken', 'Retake_Number'
  ],
  DB_17_Assessment_Sets: [
    'Set_ID', 'Set_Code', 'Set_Name', 'Description', 'Status', 'Created_At', 'Updated_At',
    'Version', 'Available_From', 'Available_To', 'Config_JSON'
  ],
  DB_18_Batches: [
    'Batch_ID', 'Batch_Name', 'Laboratory_Name', 'Maximum_Capacity', 'Set_Code', 'Assessment_Date',
    'Start_Time', 'End_Time', 'Status', 'Created_At', 'Updated_At', 'End_Date'
  ],
  DB_19_Batch_Candidates: [
    'Batch_Candidate_ID', 'Batch_ID', 'Candidate_ID', 'Assigned_Set', 'Attendance_Status', 'Assigned_At'
  ],
  DB_20_Answer_Drafts: [
    'Attempt_ID', 'Candidate_ID', 'Assessment_ID', 'Answers_JSON', 'Answered_Count', 'Saved_At'
  ],
  DB_21_Set_Versions: [
    'Version_ID', 'Set_Code', 'Version', 'Note', 'Config_JSON', 'Questions_JSON', 'Saved_By', 'Saved_At'
  ],
  DB_22_AI_Question_Drafts: [
    'Draft_ID', 'Run_ID', 'Assessment_ID', 'Set_Code', 'Status', 'Question_JSON', 'Check_JSON',
    'Question_ID', 'Reviewed_By', 'Reviewed_At', 'Review_Note', 'Expert_Reviewer', 'Created_At', 'Updated_At'
  ],
  DB_23_AI_Agents: [
    'Agent_ID', 'Status', 'Settings_JSON', 'Updated_By', 'Updated_At'
  ],
  DB_24_AI_Agent_Runs: [
    'Run_ID', 'Agent_ID', 'Started_At', 'Finished_At', 'Status', 'Summary', 'Error', 'Provider', 'Model',
    'API_Calls', 'Input_Tokens', 'Output_Tokens', 'Items', 'Approval_Status', 'Approved_By', 'Approved_At'
  ],
  DB_25_Communications: [
    'Message_ID', 'Message_Type', 'Batch_ID', 'Candidate_ID', 'Recipient_Email', 'Subject', 'Body', 'Status',
    'Send_After', 'Prepared_At', 'Approved_By', 'Approved_At', 'Sent_At', 'Error'
  ]
};

// ==========================================
// HTTP REQUEST ROUTING & CORS
// ==========================================
function appDoGet_(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  if (params.action === 'dashboard' || params.view === 'dashboard') {
    return renderAdminDashboardWebPage();
  }
  return handleRequest(e, 'GET');
}

function appDoPost_(e) {
  return handleRequest(e, 'POST');
}

function handleRequest(e, method) {
  var params = (e && e.parameter) ? e.parameter : {};
  var postData = {};

  if (method === 'POST' && e && e.postData && e.postData.contents) {
    try {
      postData = JSON.parse(e.postData.contents);
    } catch (err) {}
  }

  var action = params.action || postData.action || 'healthCheck';
  var payload = Object.assign({}, params, postData);
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureDatabaseSheets(ss);

  // Acquire exclusive ScriptLock to enforce serial write isolation & prevent race condition duplicates
  var lock = LockService.getScriptLock();
  var hasLock = false;

  try {
    var isRead = READ_ACTIONS.indexOf(action) !== -1;
    hasLock = !isRead && lock.tryLock(30000);
    if (!isRead && !hasLock) {
      return jsonResponse(false, 'Database busy. Concurrency lock acquisition timeout.', null, 'LOCK_TIMEOUT');
    }

    var responseData = null;

    switch (action) {
      case 'healthCheck':
        responseData = {
          status: 'HEALTHY',
          version: SCRIPT_VERSION,
          database: 'TRUSTGRID.AI Psychometric & Video Platform',
          spreadsheetId: ss.getId(),
          alertEmail: getAdminAlertEmail(payload),
          dashboardTab: DB_TABS.ADMIN_DASHBOARD,
          userTestResultsTab: DB_TABS.USER_TEST_RESULTS,
          alertsEnabled: ['REGISTRATION', 'EXAM_STARTED', 'EVALUATION_COMPLETED', 'VIDEO_EVALUATION'],
          timestamp: new Date().toISOString()
        };
        break;

      case 'setupDatabase':
        responseData = setupMasterDatabase();
        break;

      case 'deduplicateDatabase':
        responseData = deduplicateDatabase(ss);
        break;

      case 'clearCandidateRecords':
      case 'clearAllCandidateRecords':
        responseData = clearAllCandidateRecords(ss);
        break;

      case 'updateAssessmentLiveState':
      case 'updateAllAssessmentsLive':
        responseData = updateAssessmentLiveStateRecord(ss, payload);
        break;

      // --- CANDIDATE OPERATIONS (DEDUPLICATION-SAFE) ---
      case 'syncCandidate':
        responseData = syncCentralCandidateRecord(ss, payload.candidate || payload, payload);
        break;

      case 'createCandidate':
      case 'saveCandidate':
      case 'registerCandidate':
        responseData = saveCandidateRecord(ss, payload.candidate || payload, payload);
        break;

      case 'updateCandidate':
      case 'updateCandidateProfile':
        responseData = updateCandidateRecord(ss, payload.candidate || payload);
        break;

      case 'approveRegistration':
        responseData = approveRegistrationRecord(ss, payload.candidateId, payload.adminId);
        break;

      case 'importCandidates':
        responseData = importCandidatesRecord(ss, payload);
        break;

      case 'setCandidateStatus':
        responseData = setCandidateStatusRecord(ss, payload);
        break;

      case 'rejectRegistration':
        responseData = rejectRegistrationRecord(ss, payload.candidateId, payload.adminId);
        break;

      case 'saveAcademicProfiles':
      case 'saveAcademicProfile':
        responseData = saveAcademicProfileRecords(ss, payload);
        break;

      case 'saveEntranceExams':
      case 'saveEntranceExamDetails':
        responseData = saveEntranceExamRecords(ss, payload);
        break;

      case 'saveCandidateActivities':
        responseData = saveCandidateActivitiesRecord(ss, payload);
        break;

      // --- ADMIN OMNIPOTENT MASTER CONTROL OPERATIONS ---
      case 'adminUpdateCandidateMaster':
        responseData = adminUpdateCandidateMasterRecord(ss, payload);
        break;

      case 'adminOverrideAssessment':
        responseData = adminOverrideAssessmentRecord(ss, payload);
        break;

      // --- QUESTION BANK OPERATIONS ---
      case 'getQuestions':
        responseData = getSanitizedQuestions(ss, payload.assessmentId);
        break;

      case 'createQuestion':
        responseData = createQuestionRecord(ss, payload.question || payload);
        break;

      case 'updateQuestion':
        responseData = updateQuestionRecord(ss, payload.question || payload);
        break;

      case 'deleteQuestion':
        responseData = deleteQuestionRecord(ss, payload.questionId);
        break;

      case 'bulkImportQuestions':
      case 'importQuestions':
        responseData = bulkImportQuestionsRecord(ss, payload.questions || []);
        break;

      // --- ASSIGNMENTS & ATTEMPTS (DEDUPLICATION-SAFE) ---
      case 'scheduleAssessment':
        responseData = scheduleAssessmentRecord(ss, payload);
        break;

      case 'authorizeRetake':
        responseData = authorizeRetakeRecord(ss, payload);
        break;

      case 'startAssessmentAttempt':
      case 'startAssessment':
        responseData = startAssessmentAttemptRecord(ss, payload.attempt || payload, payload);
        break;

      case 'saveResponse':
      case 'saveAssessmentResponse':
        responseData = saveAssessmentResponseRecord(ss, payload.response || payload);
        break;

      case 'saveAssessmentResponses':
        responseData = saveAnswerDraftRecord(ss, payload);
        break;

      case 'submitAssessment':
        responseData = submitAssessmentRecord(ss, payload);
        break;

      // --- SETS & BATCHES ---
      case 'createAssessmentSet':
      case 'updateAssessmentSet':
        responseData = saveAssessmentSetRecord(ss, payload.set || {});
        break;

      case 'saveSetVersion':
        responseData = saveSetVersionRecord(ss, payload);
        break;

      case 'createBatch':
      case 'updateBatch':
        responseData = saveBatchRecord(ss, payload.batch || {});
        break;

      case 'assignCandidatesToBatch':
        responseData = assignCandidatesToBatchRecord(ss, payload);
        break;

      case 'removeCandidateFromBatch':
        responseData = removeCandidateFromBatchRecord(ss, payload);
        break;

      case 'markCandidateAttendance':
        responseData = markCandidateAttendanceRecord(ss, payload);
        break;

      // --- COMBINED READS FOR THE APP ---
      case 'getAdminSnapshot':
        responseData = getAdminSnapshotRecord(ss);
        break;

      case 'getCandidatePortal':
        responseData = getCandidatePortalRecord(ss, payload.candidateId);
        break;

      case 'getCandidateRecord':
        responseData = getCandidateRecordDetails(ss, payload.candidateId);
        break;

      case 'getItemStatistics':
        responseData = getItemStatisticsRecord(ss);
        break;

      case 'checkDatabaseHealth':
        responseData = checkDatabaseHealth(ss);
        break;

      // --- AI QUESTIONS, AGENTS & CANDIDATE MESSAGES ---
      case 'getAutomationData':
        responseData = getAutomationDataRecord(ss);
        break;

      case 'getScoreCheck':
        responseData = getScoreCheckRecord(ss);
        break;

      case 'saveQuestionDrafts':
        responseData = saveQuestionDraftsRecord(ss, payload);
        break;

      case 'reviewQuestionDraft':
        responseData = reviewQuestionDraftRecord(ss, payload);
        break;

      case 'saveAgent':
        responseData = saveAgentRecord(ss, payload);
        break;

      case 'saveAgentRun':
        responseData = saveAgentRunRecord(ss, payload.run || {});
        break;

      case 'reviewAgentRun':
        responseData = reviewAgentRunRecord(ss, payload);
        break;

      case 'prepareMessages':
        responseData = prepareMessagesRecord(ss, payload);
        break;

      case 'reviewMessages':
        responseData = reviewMessagesRecord(ss, payload);
        break;

      case 'sendMessages':
        responseData = sendMessagesRecord(ss, payload);
        break;

      case 'saveMessageSettings':
        responseData = saveMessageSettingsRecord(ss, payload);
        break;

      // --- VIDEO PROFILES ---
      case 'submitVideoProfile':
        responseData = submitVideoProfileRecord(ss, payload.video || payload, payload);
        break;

      case 'reviewVideoProfile':
        responseData = reviewVideoProfileRecord(ss, payload);
        break;

      // --- EMAIL ALERTS & NOTIFICATIONS ---
      case 'testEmailAlert':
        responseData = sendTestAdminEmailAlert(ss, payload.recipientEmail || payload.alertEmail);
        break;

      case 'sendAllTestEmails':
        responseData = sendAllTestAdminEmails(ss, payload.recipientEmail || payload.alertEmail);
        break;

      case 'sendEvaluationAlert':
        responseData = sendCustomEvaluationAlertEmail(ss, payload);
        break;

      case 'getEmailAlerts':
        responseData = getSheetDataAsObjects(ss, DB_TABS.EMAIL_ALERTS);
        break;

      // --- DATA RETRIEVAL (GETTERS) ---
      case 'getCandidates':
        responseData = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES);
        break;

      case 'getAssignments':
        responseData = getSheetDataAsObjects(ss, DB_TABS.ASSIGNMENTS);
        break;

      case 'getAttempts':
        responseData = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS);
        break;
      // New endpoint: returns attempts with candidate name, assessment name, set, and score
      case 'getCandidateAttempts':
        responseData = getCandidateAttempts(ss, payload.candidateId);
        break;

      case 'getResults':
        responseData = getSheetDataAsObjects(ss, DB_TABS.RESULTS);
        break;

      case 'getUserTestResults':
        responseData = getUserTestResultsRecords(ss, payload);
        break;

      case 'syncUserTestResults':
        responseData = syncUserTestResultsSheet(ss);
        break;

      case 'getDashboardData':
        responseData = buildDashboardData(ss);
        break;

      case 'refreshDashboard':
        responseData = refreshAdminDashboard(ss);
        break;

      case 'getVideoProfiles':
        responseData = getSheetDataAsObjects(ss, DB_TABS.VIDEO_PROFILES);
        break;

      case 'getAcademicProfiles':
        responseData = getSheetDataAsObjects(ss, DB_TABS.ACADEMIC_PROFILE);
        break;

      case 'getEntranceExams':
        responseData = getSheetDataAsObjects(ss, DB_TABS.ENTRANCE_EXAMS);
        break;

      case 'getAuditLogs':
        responseData = getSheetDataAsObjects(ss, DB_TABS.AUDIT_LOG);
        break;

      case 'logAudit':
      case 'logAuditEvent':
        responseData = appendRowToSheet(ss, DB_TABS.AUDIT_LOG, payload);
        break;

      default:
        return jsonResponse(false, 'Unsupported API action: ' + action, null, 'INVALID_ACTION');
    }

    return jsonResponse(true, 'Operation executed successfully.', responseData);

  } catch (err) {
    // A refusal is an answer for the person using the app, not a fault.
    if (err && err.isRefusal) return jsonResponse(false, err.message, null, 'REFUSED');
    return jsonResponse(false, 'Error executing Apps Script backend: ' + err.message, null, err.stack);
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function jsonResponse(success, message, data, error) {
  var output = {
    success: success,
    message: message,
    data: data || null,
    error: error || null,
    timestamp: new Date().toISOString()
  };
  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================
// DATABASE PROVISIONING & SCHEMAS
// ==========================================
function setupMasterDatabase() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureDatabaseSheets(ss, true);
  seedDefaultAdminAndAssessments(ss);
  var synced = syncUserTestResultsSheet(ss);
  var dash = refreshAdminDashboard(ss);
  return {
    status: 'DATABASE_SETUP_COMPLETE',
    sheetsCreated: Object.keys(DB_TABS).length,
    userTestResultsSynced: synced.syncedCount,
    dashboardUsers: dash.summary.totalUsers
  };
}

function ensureDatabaseSheets(ss, force) {
  var cacheKey = 'TG_SCHEMA_VERIFIED_V61';
  if (!force) {
    try {
      var cache = CacheService.getScriptCache();
      if (cache && cache.get(cacheKey) === '1') {
        return;
      }
    } catch (e) {}
  }

  for (var key in DB_TABS) {
    var tabName = DB_TABS[key];
    var sheet = ss.getSheetByName(tabName);
    var headers = SCHEMAS[tabName] || [];

    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      if (tabName === DB_TABS.ADMIN_DASHBOARD) {
        try {
          ss.setActiveSheet(sheet);
          ss.moveActiveSheet(1);
        } catch (moveErr) {}
      }
      if (headers.length > 0) {
        sheet.appendRow(headers);
        formatHeaderRow(sheet, headers.length);
      }
    } else {
      if (sheet.getLastRow() === 0 && headers.length > 0) {
        sheet.appendRow(headers);
        formatHeaderRow(sheet, headers.length);
      } else if (headers.length > 0) {
        var currentColCount = Math.max(sheet.getLastColumn(), 1);
        var existingHeaders = sheet.getRange(1, 1, 1, currentColCount).getValues()[0].map(function (h) {
          return String(h || '').trim();
        });
        var missingHeaders = [];
        for (var hIdx = 0; hIdx < headers.length; hIdx++) {
          if (existingHeaders.indexOf(headers[hIdx]) === -1) {
            missingHeaders.push(headers[hIdx]);
          }
        }
        if (missingHeaders.length > 0) {
          sheet.getRange(1, currentColCount + 1, 1, missingHeaders.length).setValues([missingHeaders]);
          formatHeaderRow(sheet, currentColCount + missingHeaders.length);
        }
      }
    }
  }

  try {
    var cacheAfter = CacheService.getScriptCache();
    if (cacheAfter) cacheAfter.put(cacheKey, '1', 21600);
  } catch (e) {}
}

function formatHeaderRow(sheet, numCols) {
  var headerRange = sheet.getRange(1, 1, 1, numCols);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#1e293b');
  headerRange.setFontColor('#ffffff');
  sheet.setFrozenRows(1);
}

function seedDefaultAdminAndAssessments(ss) {
  // 1. Seed Master Admin if not exists
  var adminSheet = ss.getSheetByName(DB_TABS.ADMIN_USERS);
  var adminData = adminSheet.getDataRange().getValues();
  var adminExists = false;
  for (var i = 1; i < adminData.length; i++) {
    if (adminData[i][2] && String(adminData[i][2]).toLowerCase() === 'poojasri@trustgrid.ai') {
      adminExists = true;
      break;
    }
  }

  if (!adminExists) {
    adminSheet.appendRow([
      'ADM_001', 'Poojasri (System Master Admin)', 'poojasri@trustgrid.ai', 'SUPER_ADMIN',
      '', 'ACTIVE', new Date().toISOString(), ''
    ]);
  }

  // 2. Seed Default 3 Assessments if not exists
  var asmSheet = ss.getSheetByName(DB_TABS.ASSESSMENT_MASTER);
  var asmData = asmSheet.getDataRange().getValues();
  var existingAsms = {};
  for (var j = 1; j < asmData.length; j++) {
    if (asmData[j][0]) existingAsms[asmData[j][0]] = true;
  }

  if (!existingAsms['ASM_APTITUDE']) {
    asmSheet.appendRow([
      'ASM_APTITUDE', ASSESSMENT_TITLES.ASM_APTITUDE, 'APTITUDE', 30, 30, 30, false, 'ACTIVE',
      new Date().toISOString(), 'ADM_001'
    ]);
  }
  if (!existingAsms['ASM_COMPREHENSION']) {
    asmSheet.appendRow([
      'ASM_COMPREHENSION', ASSESSMENT_TITLES.ASM_COMPREHENSION, 'COMPREHENSION', 30, 30, 30, false, 'ACTIVE',
      new Date().toISOString(), 'ADM_001'
    ]);
  }
  if (!existingAsms['ASM_EI_SITUATIONAL']) {
    asmSheet.appendRow([
      'ASM_EI_SITUATIONAL', ASSESSMENT_TITLES.ASM_EI_SITUATIONAL, 'EI_SITUATIONAL', 30, 30, 30, false, 'ACTIVE',
      new Date().toISOString(), 'ADM_001'
    ]);
  }

  // 3. Seed Sets A, B and C if there are none
  var setSheet = ss.getSheetByName(DB_TABS.ASSESSMENT_SETS);
  if (setSheet && setSheet.getLastRow() < 2) {
    ['A', 'B', 'C'].forEach(function (letter) {
      saveAssessmentSetRecord(ss, { Set_ID: 'SET_' + letter, Set_Code: 'SET_' + letter, Set_Name: 'Set ' + letter, Status: 'ACTIVE' });
    });
  }
}

// ==========================================
// DEDUPLICATION CORE HELPERS (ATOMIC UPSERTS)
// ==========================================

/**
 * Upsert a row in a sheet based on a single key column index (0-indexed).
 * If a row with keyValue exists, update that row in place!
 * If not found, append row.
 */
function upsertRowByKey(sheet, keyColIndex, keyValue, rowArray) {
  rowArray = rowArray.map(safeText_);
  var data = sheet.getDataRange().getValues();
  var matchStr = String(keyValue || '').trim().toLowerCase();

  for (var i = 1; i < data.length; i++) {
    var cellStr = String(data[i][keyColIndex] || '').trim().toLowerCase();
    if (cellStr === matchStr) {
      sheet.getRange(i + 1, 1, 1, rowArray.length).setValues([rowArray]);
      return { action: 'UPDATED', rowIndex: i + 1 };
    }
  }

  sheet.appendRow(rowArray);
  return { action: 'INSERTED', rowIndex: sheet.getLastRow() };
}

/**
 * Upsert a row in a sheet based on composite key column indices (0-indexed).
 * If a row matching all composite key values exists, update that row in place!
 * If not found, append row.
 */
function upsertRowByCompositeKeys(sheet, keyColIndices, keyValues, rowArray) {
  rowArray = rowArray.map(safeText_);
  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    var allMatched = true;
    for (var k = 0; k < keyColIndices.length; k++) {
      var colIdx = keyColIndices[k];
      var expectedVal = String(keyValues[k] || '').trim().toLowerCase();
      var cellVal = String(data[i][colIdx] || '').trim().toLowerCase();
      if (cellVal !== expectedVal) {
        allMatched = false;
        break;
      }
    }

    if (allMatched) {
      sheet.getRange(i + 1, 1, 1, rowArray.length).setValues([rowArray]);
      return { action: 'UPDATED', rowIndex: i + 1 };
    }
  }

  sheet.appendRow(rowArray);
  return { action: 'INSERTED', rowIndex: sheet.getLastRow() };
}

// ==========================================
// CORE RECORD OPERATIONS (ZERO DUPLICATES)
// ==========================================

function isValidEmailAddress_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function getHeaderIndexMap_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var name = String(headerRow[i] || '').trim();
    if (name) map[name] = i;
  }
  return { headers: headerRow, map: map };
}

/** Stops text that a person typed from running as a spreadsheet formula. */
function safeText_(value) {
  return typeof value === 'string' && /^[=+\-@]/.test(value) ? "'" + value : value;
}

/** Text that Sheets would turn into a date, time or number stays text when its row is written back. */
function keepText_(value) {
  return typeof value === 'string' && /^([=+\-@]|\d[\d\s:\/.,-]*$)/.test(value) ? "'" + value : value;
}

/** An answer such as "this batch is full", shown to the person as it is. */
function refuse_(message) {
  var error = new Error(message);
  error.isRefusal = true;
  return error;
}

/** Updates the row whose columns match every key, or adds one. Fields not given keep their value. */
function upsertObject_(sheet, keyHeaders, fields) {
  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(String);
  var columns = keyHeaders.map(function (name) { return headers.indexOf(name); });
  var rowIndex = -1;
  for (var i = 1; i < data.length && rowIndex === -1; i++) {
    var isMatch = columns.every(function (column, k) {
      return String(data[i][column]).trim() === String(fields[keyHeaders[k]]).trim();
    });
    if (isMatch) rowIndex = i + 1;
  }
  applyFieldsByHeader_(sheet, rowIndex, fields);
  return { action: rowIndex === -1 ? 'INSERTED' : 'UPDATED' };
}

function applyFieldsByHeader_(sheet, rowIndex, fieldValues) {
  var meta = getHeaderIndexMap_(sheet);
  var width = meta.headers.length;
  var existingRow = rowIndex > 0
    ? sheet.getRange(rowIndex, 1, 1, width).getValues()[0].map(keepText_)
    : new Array(width).fill('');
  for (var key in fieldValues) {
    if (!Object.prototype.hasOwnProperty.call(fieldValues, key)) continue;
    var idx = meta.map[key];
    if (idx !== undefined && idx >= 0) {
      existingRow[idx] = safeText_(fieldValues[key]);
    }
  }
  if (rowIndex > 0) {
    sheet.getRange(rowIndex, 1, 1, width).setValues([existingRow]);
  } else {
    sheet.appendRow(existingRow);
  }
}

function syncCentralCandidateRecord(ss, candidate, fullPayload) {
  var src = candidate || {};
  var cleanEmail = String(src.Primary_Email || src.Email || src.email || '').trim().toLowerCase();
  if (!isValidEmailAddress_(cleanEmail)) {
    throw new Error('Invalid or missing email address for syncCandidate.');
  }
  var fullName = String(src.Full_Name || src.fullName || src.name || '').trim();
  var incomingId = String(src.Candidate_ID || src.candidateId || '').trim();
  var centralId = String((fullPayload && fullPayload.centralCandidateId) || src.centralCandidateId || incomingId || '').trim();
  var mobile = String(src.Mobile_Number || src.mobileNumber || src.mobile || '').trim();
  var dob = String(src.Date_of_Birth || src.dateOfBirth || src.dob || '').trim();
  var regDate = String(src.Registration_Date || src.registrationDate || '').trim() || new Date().toISOString();
  var accountStatus = String(src.Account_Status || src.accountStatus || 'ACTIVE').trim();
  var appStatus = String(src.Application_Status || src.applicationStatus || 'REGISTERED').trim();
  var lastUpdated = String(src.Last_Updated || src.lastUpdated || new Date().toISOString()).trim();

  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var meta = getHeaderIndexMap_(sheet);
  var centralColIdx = meta.map['Central Candidate ID'];
  var data = sheet.getDataRange().getValues();
  var targetRow = -1;
  var existingCandidateId = '';

  for (var i = 1; i < data.length; i++) {
    var rowId = String(data[i][0] || '').trim();
    var rowEmail = String(data[i][3] || '').trim().toLowerCase();
    var rowCentralId = centralColIdx !== undefined ? String(data[i][centralColIdx] || '').trim() : '';

    if ((centralId && rowCentralId === centralId) || (incomingId && rowId === incomingId) || (cleanEmail && rowEmail === cleanEmail)) {
      targetRow = i + 1;
      existingCandidateId = rowId;
      break;
    }
  }

  var candidateId = existingCandidateId || incomingId || ('CAN_' + new Date().getFullYear() + '_' + String(data.length).padStart(3, '0'));
  var updates = {
    Candidate_ID: candidateId,
    Primary_Email: cleanEmail,
    Last_Updated: lastUpdated
  };
  // The shortlist and a deactivated account are decided here, so another app's sync leaves them alone.
  if (targetRow === -1) {
    updates.Account_Status = accountStatus;
    updates.Application_Status = appStatus;
  }

  if (fullName) updates.Full_Name = safeCellValue(fullName);
  if (mobile) {
    updates.Mobile_Number = safeCellValue(mobile);
    if (targetRow === -1) updates.WhatsApp_Number = safeCellValue(mobile);
  }
  if (dob) updates.Date_of_Birth = safeCellValue(dob);
  if (targetRow === -1) {
    updates.Registration_Date = regDate;
    updates.Registration_Status = String(src.Registration_Status || 'APPROVED');
    updates.Profile_Status = String(src.Profile_Status || 'REGISTERED');
    updates.Approval_Date = new Date().toISOString();
    updates.Approved_By = String(src.Approved_By || 'CENTRAL_AUTH');
  }
  if (centralColIdx !== undefined && centralId) {
    updates['Central Candidate ID'] = centralId;
  }

  applyFieldsByHeader_(sheet, targetRow, updates);
  refreshAdminDashboardSafe(ss);
  return {
    Candidate_ID: candidateId,
    centralCandidateId: centralId || candidateId,
    email: cleanEmail,
    status: targetRow !== -1 ? 'UPDATED' : 'CREATED'
  };
}

function saveCandidateRecord(ss, candidate, fullPayload) {
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var src = candidate || {};
  var cleanEmail = String(src.Primary_Email || src.Email || src.email || '').trim().toLowerCase();
  if (!isValidEmailAddress_(cleanEmail)) {
    throw new Error('Valid candidate email address is required.');
  }
  var candidateId = String(src.Candidate_ID || src.candidateId || '').trim();

  var meta = getHeaderIndexMap_(sheet);
  var centralColIdx = meta.map['Central Candidate ID'];
  var data = sheet.getDataRange().getValues();
  var targetRow = -1;

  for (var i = 1; i < data.length; i++) {
    var existingId = String(data[i][0] || '').trim();
    var existingEmail = String(data[i][3] || '').trim().toLowerCase();
    var existingCentral = centralColIdx !== undefined ? String(data[i][centralColIdx] || '').trim() : '';

    if (candidateId && (existingId === candidateId || existingCentral === candidateId)) {
      targetRow = i + 1;
      break;
    }
    // The same email counts only when no row has the ID.
    if (targetRow === -1 && existingEmail === cleanEmail) targetRow = i + 1;
  }
  if (targetRow !== -1) candidateId = String(data[targetRow - 1][0] || '').trim() || candidateId;

  if (!candidateId) {
    candidateId = 'CAN_' + new Date().getFullYear() + '_' + String(data.length).padStart(3, '0');
  }

  var regDate = src.Registration_Date || src.registrationDate || new Date().toISOString();
  var nowIso = new Date().toISOString();
  var safePhotoUrl = safeCellValue(src.Photograph_URL || '');
  var fields = {
    Candidate_ID: candidateId,
    Registration_Date: regDate,
    Full_Name: safeCellValue(src.Full_Name || src.fullName || ''),
    Primary_Email: cleanEmail,
    Secondary_Email: safeCellValue(src.Secondary_Email || ''),
    Mobile_Number: safeCellValue(src.Mobile_Number || src.mobileNumber || ''),
    WhatsApp_Number: safeCellValue(src.WhatsApp_Number || src.Mobile_Number || src.mobileNumber || ''),
    Date_of_Birth: src.Date_of_Birth || src.dateOfBirth || '',
    College_Name: safeCellValue(src.College_Name || ''),
    Department: safeCellValue(src.Department || ''),
    Degree: safeCellValue(src.Degree || 'B.Tech'),
    Academic_Year: safeCellValue(src.Academic_Year || '4th Year'),
    Current_Semester: safeCellValue(src.Current_Semester || 'Semester 7'),
    College_ID_Number: safeCellValue(src.College_ID_Number || ''),
    Photograph_URL: safePhotoUrl,
    Registration_Status: src.Registration_Status || 'APPROVED',
    Profile_Status: src.Profile_Status || 'PROFILE_COMPLETED',
    Approval_Date: src.Approval_Date || nowIso,
    Approved_By: src.Approved_By || 'ADM_001',
    Account_Status: src.Account_Status || src.accountStatus || 'ACTIVE',
    Application_Status: src.Application_Status || src.applicationStatus || src.Profile_Status || 'PROFILE_COMPLETED',
    Last_Updated: src.Last_Updated || src.lastUpdated || nowIso
  };
  if (centralColIdx !== undefined && ((fullPayload && fullPayload.centralCandidateId) || src.centralCandidateId)) {
    fields['Central Candidate ID'] = String((fullPayload && fullPayload.centralCandidateId) || src.centralCandidateId).trim();
  }

  var savedObj = Object.assign({}, src, {
    Candidate_ID: candidateId,
    Registration_Date: regDate,
    Primary_Email: cleanEmail,
    Email: cleanEmail,
    Photograph_URL: safePhotoUrl
  });

  if (targetRow !== -1) {
    // An update carries only some fields. The defaults above are for new records.
    var sent = { Candidate_ID: true, Primary_Email: true, Last_Updated: true, 'Central Candidate ID': true };
    if (src.fullName) sent.Full_Name = true;
    if (src.mobileNumber) sent.Mobile_Number = true;
    if (src.dateOfBirth) sent.Date_of_Birth = true;
    if (src.accountStatus) sent.Account_Status = true;
    if (src.applicationStatus) sent.Application_Status = true;
    Object.keys(fields).forEach(function (name) {
      if (!sent[name] && (src[name] === undefined || src[name] === null || src[name] === '')) delete fields[name];
    });
    applyFieldsByHeader_(sheet, targetRow, fields);
    // Still dispatch Registration Alert when explicitly triggered from a Registration form (never on admin updates where sendAlert === false)
    if (fullPayload && fullPayload.sendAlert === true) {
      sendRegistrationAlertEmail(ss, savedObj, fullPayload);
    }
    refreshAdminDashboardSafe(ss);
    return { Candidate_ID: candidateId, status: 'UPDATED' };
  } else {
    applyFieldsByHeader_(sheet, -1, fields);
    // Dispatch Registration Alert Email to Master Admin on brand new registration
    if (!fullPayload || fullPayload.sendAlert !== false) {
      sendRegistrationAlertEmail(ss, savedObj, fullPayload || {});
    }
    refreshAdminDashboardSafe(ss);
    return { Candidate_ID: candidateId, status: 'CREATED' };
  }
}

function updateCandidateRecord(ss, candidate) {
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var data = sheet.getDataRange().getValues();
  var editable = [
    'Full_Name', 'Primary_Email', 'Secondary_Email', 'Mobile_Number', 'WhatsApp_Number', 'Date_of_Birth',
    'College_Name', 'Department', 'Degree', 'Academic_Year', 'Current_Semester', 'College_ID_Number',
    'Photograph_URL', 'Registration_Status', 'Profile_Status', 'Approval_Date', 'Approved_By'
  ];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) !== String(candidate.Candidate_ID)) continue;
    var fields = { Last_Updated: new Date().toISOString() };
    editable.forEach(function (name) {
      if (candidate[name]) fields[name] = safeCellValue(candidate[name]);
    });
    applyFieldsByHeader_(sheet, i + 1, fields);
    return { Candidate_ID: candidate.Candidate_ID, status: 'UPDATED' };
  }
  return { status: 'NOT_FOUND' };
}

function approveRegistrationRecord(ss, candidateId, adminId) {
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === candidateId) {
      sheet.getRange(i + 1, 16).setValue('APPROVED');
      sheet.getRange(i + 1, 18).setValue(new Date().toISOString());
      sheet.getRange(i + 1, 19).setValue(adminId || 'ADM_001');
      return { Candidate_ID: candidateId, Registration_Status: 'APPROVED' };
    }
  }
  return { status: 'NOT_FOUND' };
}

function rejectRegistrationRecord(ss, candidateId, adminId) {
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === candidateId) {
      sheet.getRange(i + 1, 16).setValue('REJECTED');
      sheet.getRange(i + 1, 18).setValue(new Date().toISOString());
      sheet.getRange(i + 1, 19).setValue(adminId || 'ADM_001');
      return { Candidate_ID: candidateId, Registration_Status: 'REJECTED' };
    }
  }
  return { status: 'NOT_FOUND' };
}

/** A missing mark stays empty. It is not a zero. */
function numberOrBlank_(value) {
  return value === undefined || value === null || value === '' || isNaN(Number(value)) ? '' : Number(value);
}

function saveAcademicProfileRecords(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.ACADEMIC_PROFILE);
  var profile = payload.profile || {};
  var candidateId = payload.candidateId;

  // 1. 10th Standard Records
  if (profile.sslc10) {
    var row10 = [
      'ACAD_10_' + candidateId, candidateId, '10TH', profile.sslc10.schoolName || '', profile.sslc10.board || '',
      profile.sslc10.passingYear || '', numberOrBlank_(profile.sslc10.mathsMarks), numberOrBlank_(profile.sslc10.scienceMarks), '', '',
      numberOrBlank_(profile.sslc10.englishMarks), numberOrBlank_(profile.sslc10.totalMarks), numberOrBlank_(profile.sslc10.percentage), '', '', '', '', ''
    ];
    upsertRowByCompositeKeys(sheet, [1, 2], [candidateId, '10TH'], row10);
  }

  // 2. 12th Standard Records
  if (profile.hsc12) {
    var row12 = [
      'ACAD_12_' + candidateId, candidateId, '12TH', profile.hsc12.schoolName || '', profile.hsc12.board || '',
      profile.hsc12.passingYear || '', numberOrBlank_(profile.hsc12.mathsMarks), '', numberOrBlank_(profile.hsc12.physicsMarks), numberOrBlank_(profile.hsc12.chemistryMarks),
      numberOrBlank_(profile.hsc12.englishMarks), numberOrBlank_(profile.hsc12.totalMarks), numberOrBlank_(profile.hsc12.percentage), '', '', '', '', ''
    ];
    upsertRowByCompositeKeys(sheet, [1, 2], [candidateId, '12TH'], row12);
  }

  // 3. College Semesters & CGPA
  if (profile.college) {
    var rowCol = [
      'ACAD_COL_' + candidateId, candidateId, 'COLLEGE_SEMESTER', profile.college.collegeName || '', profile.college.department || '',
      profile.college.academicYear || '', '', '', '', '', '', '', '', '', '',
      numberOrBlank_(profile.college.overallCGPA), numberOrBlank_(profile.college.overallCGPA), numberOrBlank_(profile.college.backlogs)
    ];
    upsertRowByCompositeKeys(sheet, [1, 2], [candidateId, 'COLLEGE_SEMESTER'], rowCol);
  }

  return { status: 'ACADEMIC_RECORDS_SAVED' };
}

function saveEntranceExamRecords(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.ENTRANCE_EXAMS);
  var exams = payload.exams || [];
  var candidateId = payload.candidateId;

  for (var i = 0; i < exams.length; i++) {
    var ex = exams[i];
    var row = [
      ex.Exam_Record_ID || ('ENT_' + ex.Examination_Name + '_' + candidateId),
      candidateId,
      ex.Examination_Name,
      ex.Examination_Year || '',
      numberOrBlank_(ex.Score),
      numberOrBlank_(ex.Percentile),
      numberOrBlank_(ex.Rank),
      ex.Scorecard_URL || ''
    ];
    // Composite key: Candidate_ID (col 1) + Examination_Name (col 2)
    upsertRowByCompositeKeys(sheet, [1, 2], [candidateId, ex.Examination_Name], row);
  }
  return { status: 'ENTRANCE_EXAMS_SAVED' };
}

function saveCandidateActivitiesRecord(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.ACTIVITIES);
  var act = payload.activities || {};
  var candidateId = payload.candidateId;

  var row = [
    act.Activity_ID || ('ACT_' + candidateId),
    candidateId,
    act.NCC_Participation || 'No',
    act.Sports_Activities || '',
    act.Extracurricular_Activities || '',
    act.Achievements || '',
    act.Resume_URL || '',
    act.College_ID_URL || '',
    act.Certificates_URL || ''
  ];
  // Upsert by Candidate_ID (col 1)
  upsertRowByKey(sheet, 1, candidateId, row);
  return { status: 'ACTIVITIES_SAVED' };
}

// --- ADMIN OMNIPOTENT MASTER CONTROL HANDLERS ---
function adminUpdateCandidateMasterRecord(ss, payload) {
  var candidateId = payload.candidateId;
  var updates = payload.updates || {};

  if (updates.candidate) {
    var all = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES);
    var own = all.filter(function (row) { return String(row.Candidate_ID) === String(candidateId); })[0];
    if (!own) throw new Error('This candidate is not in the Google Sheet.');
    var ownEmail = String(own.Primary_Email || '').trim().toLowerCase();
    var email = String(updates.candidate.Primary_Email || ownEmail).trim().toLowerCase();
    var isTaken = email !== ownEmail && all.some(function (row) {
      return String(row.Primary_Email || '').trim().toLowerCase() === email;
    });
    if (isTaken) throw new Error('Another candidate already has this email address.');
    var isChanged = email !== ownEmail || Object.keys(updates.candidate).some(function (name) {
      return ['Candidate_ID', 'Primary_Email', 'Email'].indexOf(name) === -1;
    });
    if (isChanged) {
      saveCandidateRecord(ss, Object.assign({}, updates.candidate, { Candidate_ID: candidateId, Primary_Email: email }), { sendAlert: false });
    }
  }
  if (updates.academicProfile) {
    saveAcademicProfileRecords(ss, { candidateId: candidateId, profile: updates.academicProfile });
  }
  if (updates.entranceExams) {
    saveEntranceExamRecords(ss, { candidateId: candidateId, exams: updates.entranceExams });
  }
  if (updates.activities) {
    saveCandidateActivitiesRecord(ss, { candidateId: candidateId, activities: updates.activities });
  }

  return { status: 'ADMIN_MASTER_UPDATED', candidateId: candidateId };
}

function adminOverrideAssessmentRecord(ss, payload) {
  var candidateId = payload.candidateId;
  var assessmentId = payload.assessmentId;
  var options = payload.options || {};

  // Update DB_7_Assessment_Assignments
  var assignSheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
  var assignData = assignSheet.getDataRange().getValues();

  var foundAssign = false;
  for (var i = 1; i < assignData.length; i++) {
    if (String(assignData[i][1]) === candidateId && String(assignData[i][2]) === assessmentId) {
      if (typeof options.durationMinutes === 'number') assignSheet.getRange(i + 1, 10).setValue(options.durationMinutes);
      if (typeof options.attemptsAllowed === 'number') assignSheet.getRange(i + 1, 8).setValue(options.attemptsAllowed);
      if (options.unlockRetake) {
        assignSheet.getRange(i + 1, 6).setValue('SCHEDULED');
        assignSheet.getRange(i + 1, 9).setValue(true);
        if (options.reason) assignSheet.getRange(i + 1, 11).setValue(options.reason);
      }
      foundAssign = true;
      break;
    }
  }

  if (!foundAssign) {
    assignSheet.appendRow([
      'ASN_' + candidateId + '_' + assessmentId, candidateId, assessmentId,
      new Date().toISOString().split('T')[0], '10:00', 'SCHEDULED', 'ADM_001',
      options.attemptsAllowed || 1, Boolean(options.unlockRetake), options.durationMinutes || 30, options.reason || ''
    ]);
  }

  // Update active attempts in DB_8_Assessment_Attempts
  if (options.resetAttempt || options.durationMinutes) {
    var attSheet = ss.getSheetByName(DB_TABS.ATTEMPTS);
    var attData = attSheet.getDataRange().getValues();

    for (var j = 1; j < attData.length; j++) {
      if (String(attData[j][1]) === candidateId && String(attData[j][2]) === assessmentId) {
        if (options.resetAttempt) {
          attSheet.getRange(j + 1, 8).setValue('SCHEDULED');
          attSheet.getRange(j + 1, 11).setValue(0);
          forgetAttempt_(ss, String(attData[j][0]));
        }
        if (typeof options.durationMinutes === 'number' && String(attData[j][7]) === 'IN_PROGRESS') {
          var start = new Date(attData[j][3]).getTime();
          var newDeadline = new Date(start + options.durationMinutes * 60 * 1000).toISOString();
          attSheet.getRange(j + 1, 6).setValue(newDeadline);
          attSheet.getRange(j + 1, 7).setValue(options.durationMinutes * 60);
        }
      }
    }
  }

  refreshAdminDashboardSafe(ss);
  return { status: 'ADMIN_OVERRIDE_SAVED', candidateId: candidateId, assessmentId: assessmentId };
}

// --- QUESTIONS ---
function getSanitizedQuestions(ss, assessmentId) {
  var all = getSheetDataAsObjects(ss, DB_TABS.QUESTION_BANK);
  if (!assessmentId || assessmentId === 'ALL') return all;
  return all.filter(function(q) {
    return q.Assessment_ID === assessmentId && q.Question_Status === 'PUBLISHED';
  });
}

function createQuestionRecord(ss, question) {
  if (!question.Question_ID) throw refuse_('The question has no ID.');
  var sheet = ss.getSheetByName(DB_TABS.QUESTION_BANK);
  var fields = {};
  SCHEMAS.DB_6_Question_Bank.forEach(function (name) {
    if (question[name] !== undefined && question[name] !== null) fields[name] = safeCellValue(question[name]);
  });
  fields.Marks = Number(question.Marks) || 1;
  fields.Set_Code = question.Set_Code || 'SET_A';
  fields.Question_Status = question.Question_Status || 'PUBLISHED';
  if (question.Option_Weights) fields.Option_Weights = JSON.stringify(question.Option_Weights);
  // Options such as "7" or "10:30" must stay exactly as the author wrote them.
  ['Option_A', 'Option_B', 'Option_C', 'Option_D'].forEach(function (name) {
    if (fields[name]) fields[name] = "'" + fields[name];
  });
  var result = upsertObject_(sheet, ['Question_ID'], fields);
  return { Question_ID: question.Question_ID, status: result.action };
}

function updateQuestionRecord(ss, question) {
  return createQuestionRecord(ss, question);
}

/** The row is kept and marked, so that the app also hides a question it was delivered with. */
function deleteQuestionRecord(ss, questionId) {
  if (!questionId) return { status: 'NOT_FOUND' };
  upsertObject_(ss.getSheetByName(DB_TABS.QUESTION_BANK), ['Question_ID'], {
    Question_ID: questionId,
    Question_Status: 'ARCHIVED'
  });
  return { status: 'ARCHIVED', Question_ID: questionId };
}

function getCandidateAttempts(ss, candidateId) {
  // Load required sheets
  var candidateSheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var attemptSheet = ss.getSheetByName(DB_TABS.ATTEMPTS);
  var assessmentSheet = ss.getSheetByName(DB_TABS.ASSESSMENT_MASTER);

  // Convert sheets to objects for easy lookup
  var candidates = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES);
  var attempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS);
  var assessments = getSheetDataAsObjects(ss, DB_TABS.ASSESSMENT_MASTER);

  // Find candidate name
  var candidateName = '';
  for (var i = 0; i < candidates.length; i++) {
    if (String(candidates[i].Candidate_ID) === String(candidateId)) {
      candidateName = candidates[i].Full_Name || '';
      break;
    }
  }

  // Helper to map assessment id to name
  var assessmentMap = {};
  for (var j = 0; j < assessments.length; j++) {
    var aid = assessments[j].Assessment_ID;
    assessmentMap[aid] = assessments[j].Assessment_Name || aid;
  }

  // Filter attempts for this candidate and enrich data
  var result = [];
  for (var k = 0; k < attempts.length; k++) {
    var att = attempts[k];
    if (String(att.Candidate_ID) !== String(candidateId)) continue;
    var totalMarks = Number(att.Total_Marks) || 30;
    var scoreNum = Number(att.Score) || 0;
    result.push({
      Candidate_ID: att.Candidate_ID,
      Candidate_Name: candidateName,
      Assessment_ID: att.Assessment_ID,
      Assessment_Name: assessmentMap[att.Assessment_ID] || resolveAssessmentName(ss, att.Assessment_ID),
      Attempt_ID: att.Attempt_ID,
      Set: att.Set_Code || 'SET_A',
      Set_Code: att.Set_Code || 'SET_A',
      Retake_Number: att.Retake_Number || 0,
      Attempt_Status: att.Attempt_Status || '',
      Score: scoreNum,
      Total_Marks: totalMarks,
      Percentage: totalMarks > 0 ? Math.round((scoreNum / totalMarks) * 100) : 0,
      Start_Timestamp: att.Start_Timestamp || '',
      End_Timestamp: att.End_Timestamp || ''
    });
  }
  return result;
}

function bulkImportQuestionsRecord(ss, questions) {
  var count = 0;
  for (var i = 0; i < questions.length; i++) {
    var q = questions[i];
    if (q.Question_ID && q.Question_Text && q.Option_A && q.Option_B && q.Correct_Answer) {
      createQuestionRecord(ss, q);
      count++;
    }
  }
  return { status: 'BULK_IMPORT_SUCCESS', importedCount: count };
}

// --- ATTEMPTS & RESPONSES (CRITICAL ANTI-DUPLICATION) ---
function scheduleAssessmentRecord(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
  var candidateIds = payload.candidateIds || [payload.candidateId];

  for (var i = 0; i < candidateIds.length; i++) {
    var cid = candidateIds[i];
    var row = [
      'ASN_' + cid + '_' + payload.assessmentId,
      cid,
      payload.assessmentId,
      payload.scheduledDate || new Date().toISOString().split('T')[0],
      payload.scheduledStartTime || payload.scheduledTime || '10:00',
      'SCHEDULED',
      payload.adminId || 'ADM_001',
      1,
      false,
      payload.durationMinutes || 30,
      ''
    ];
    // Composite key: Candidate_ID (col 1) + Assessment_ID (col 2)
    upsertRowByCompositeKeys(sheet, [1, 2], [cid, payload.assessmentId], row);
  }
  return { status: 'ASSESSMENTS_SCHEDULED' };
}

function authorizeRetakeRecord(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (data[i][1] === payload.candidateId && data[i][2] === payload.assessmentId) {
      sheet.getRange(i + 1, 6).setValue('SCHEDULED');
      sheet.getRange(i + 1, 8).setValue((Number(data[i][7]) || 1) + 1);
      sheet.getRange(i + 1, 9).setValue(true);
      sheet.getRange(i + 1, 11).setValue(payload.reason || 'Admin authorized retake');
      return { status: 'RETAKE_AUTHORIZED' };
    }
  }
  return { status: 'NOT_FOUND' };
}

function startAssessmentAttemptRecord(ss, attempt, fullPayload) {
  var sheet = ss.getSheetByName(DB_TABS.ATTEMPTS);
  var setCode = attempt.Set_Code || (fullPayload && fullPayload.setCode) || 'SET_A';
  var known = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS);

  // A repeated start must never reopen an attempt or clear its score.
  var same = known.filter(function (row) { return String(row.Attempt_ID) === String(attempt.Attempt_ID); })[0];
  if (same) return { status: 'ATTEMPT_ALREADY_STARTED', Attempt_ID: attempt.Attempt_ID, attempt: publicAttempt_(same) };

  // The app's server sets this for candidates. The browser cannot remove it.
  if (fullPayload && fullPayload.enforceRules) {
    var decision = decideStart_(ss, attempt, known, receivedAt_(fullPayload));
    if (decision.resume) {
      return { status: 'ATTEMPT_RESUMED', Attempt_ID: decision.resume.Attempt_ID, attempt: publicAttempt_(decision.resume) };
    }
    setCode = decision.setCode;
    attempt = Object.assign({}, attempt, { Set_Code: setCode });
    if (decision.durationMinutes) {
      attempt.Duration_Seconds = decision.durationMinutes * 60;
      var startedAt = new Date(attempt.Start_Timestamp || Date.now()).getTime();
      attempt.End_Timestamp_Deadline = new Date(startedAt + attempt.Duration_Seconds * 1000).toISOString();
    }
  }
  var row = [
    attempt.Attempt_ID,
    attempt.Candidate_ID,
    attempt.Assessment_ID,
    attempt.Start_Timestamp || new Date().toISOString(),
    attempt.End_Timestamp || '',
    attempt.End_Timestamp_Deadline || '',
    attempt.Duration_Seconds || 1800,
    'IN_PROGRESS',
    attempt.Total_Questions || 30,
    0,
    0,
    attempt.Total_Marks || 30,
    'MANUAL',
    attempt.Retake_Number || 0,
    setCode
  ];
  // Upsert by Attempt_ID (col 0)
  var upsertRes = upsertRowByKey(sheet, 0, attempt.Attempt_ID, row);
  upsertObject_(sheet, ['Attempt_ID'], {
    Attempt_ID: attempt.Attempt_ID,
    Tab_Switch_Warnings: 0,
    Late_Seconds: 0,
    Server_Started_At: receivedAt_(fullPayload).toISOString(),
    Set_Version: (getSets_(ss).filter(function (item) { return item.Set_Code === setCode; })[0] || {}).Version || ''
  });
  markPresentOnStart_(ss, attempt.Candidate_ID);

  // Also reflect IN_PROGRESS + Set_Code on DB_7_Assessment_Assignments if row exists
  try {
    var assignSheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
    if (assignSheet) {
      var assignData = assignSheet.getDataRange().getValues();
      for (var i = 1; i < assignData.length; i++) {
        if (String(assignData[i][1]) === String(attempt.Candidate_ID) && String(assignData[i][2]) === String(attempt.Assessment_ID)) {
          assignSheet.getRange(i + 1, 6).setValue('IN_PROGRESS');
          assignSheet.getRange(i + 1, 9).setValue(false);
          assignSheet.getRange(i + 1, 12).setValue(setCode);
          break;
        }
      }
    }
  } catch (e) {}

  // Record live "IN_PROGRESS" row in dedicated DB_16_User_Test_Results tracker tab
  upsertUserTestResultRow(ss, {
    attemptId: attempt.Attempt_ID,
    candidateId: attempt.Candidate_ID,
    candidate: fullPayload && fullPayload.candidate,
    assessmentId: attempt.Assessment_ID,
    assessmentName: fullPayload && fullPayload.assessmentName,
    setCode: setCode,
    status: 'IN_PROGRESS',
    marksScored: '',
    totalMarks: attempt.Total_Marks || 30,
    totalQuestions: attempt.Total_Questions || 30,
    answeredQuestions: 0,
    percentage: '',
    sectionResults: [],
    tabSwitchWarnings: 0,
    submissionType: '',
    startTimestamp: attempt.Start_Timestamp || new Date().toISOString(),
    endTimestamp: '',
    timeTakenSeconds: '',
    retakeNumber: attempt.Retake_Number || 0
  });

  // Send Exam Taking Alert Email on brand-new attempt start
  if (upsertRes.action === 'INSERTED' && (!fullPayload || fullPayload.sendAlert !== false)) {
    sendExamStartedAlertEmail(ss, Object.assign({}, attempt, { Set_Code: setCode }), fullPayload || {});
  }

  refreshAdminDashboardSafe(ss);
  return {
    status: 'ATTEMPT_STARTED',
    Attempt_ID: attempt.Attempt_ID,
    Set_Code: setCode,
    attempt: publicAttempt_(Object.assign({}, attempt, { Attempt_Status: 'IN_PROGRESS' }))
  };
}

/**
 * CRITICAL: Save question response without duplicates!
 * During an assessment, answers autosave repeatedly.
 * We MUST match Attempt_ID + Question_ID and update the row in place!
 */
function saveAssessmentResponseRecord(ss, response) {
  var sheet = ss.getSheetByName(DB_TABS.RESPONSES);
  var responseId = response.Response_ID || ('RSP_' + response.Attempt_ID + '_' + response.Question_ID);

  var row = [
    responseId,
    response.Attempt_ID,
    response.Candidate_ID,
    response.Assessment_ID,
    response.Question_ID,
    response.Selected_Answer,
    response.Marks_Awarded || 0,
    response.Answer_Timestamp || new Date().toISOString()
  ];

  // Composite key: Attempt_ID (col 1) + Question_ID (col 4)
  var res = upsertRowByCompositeKeys(sheet, [1, 4], [response.Attempt_ID, response.Question_ID], row);
  return { status: 'RESPONSE_SAVED', action: res.action };
}

function submitAssessmentRecord(ss, payload) {
  payload = scoreOnServer_(ss, payload);
  var sheet = ss.getSheetByName(DB_TABS.ATTEMPTS);
  var data = sheet.getDataRange().getValues();
  var nowIso = payload.endTimestamp || new Date().toISOString();
  var finalStatus = payload.submissionType === 'AUTO_TIME_EXPIRED' ? 'TIME_EXPIRED' : 'COMPLETED';
  var totalQuestions = Number(payload.totalQuestions) || 30;
  var totalMarks = Number(payload.totalMarks) || totalQuestions || 30;
  var answeredQuestions = payload.answeredQuestions !== undefined ? Number(payload.answeredQuestions) : totalQuestions;
  var scoreNum = Math.min(Math.max(Number(payload.score) || 0, 0), totalMarks);
  var pctScore = payload.percentageScore !== undefined
    ? Number(payload.percentageScore)
    : (totalMarks > 0 ? Math.round((scoreNum / totalMarks) * 100) : 0);

  var resolvedSetCode = payload.setCode || 'SET_A';
  var foundAttemptRow = -1;

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.attemptId)) {
      foundAttemptRow = i + 1;
      var existingStatus = String(data[i][7] || '');
      if (existingStatus === 'COMPLETED' || existingStatus === 'TIME_EXPIRED') {
        // The first submission stands. A repeat cannot change the score.
        return {
          status: 'ALREADY_SUBMITTED',
          score: Number(data[i][10]) || 0,
          totalMarks: Number(data[i][11]) || totalMarks,
          setCode: String(data[i][14] || resolvedSetCode)
        };
      }
      if (existingStatus === 'SCHEDULED') return { status: 'ATTEMPT_WAS_RESET' };
      if (!payload.setCode && data[i][14]) {
        resolvedSetCode = String(data[i][14]);
      }
      sheet.getRange(foundAttemptRow, 5).setValue(nowIso);
      sheet.getRange(foundAttemptRow, 8).setValue(finalStatus);
      sheet.getRange(foundAttemptRow, 9).setValue(totalQuestions);
      sheet.getRange(foundAttemptRow, 10).setValue(answeredQuestions);
      sheet.getRange(foundAttemptRow, 11).setValue(scoreNum);
      sheet.getRange(foundAttemptRow, 12).setValue(totalMarks);
      sheet.getRange(foundAttemptRow, 13).setValue(payload.submissionType || 'MANUAL');
      sheet.getRange(foundAttemptRow, 15).setValue(resolvedSetCode);
      break;
    }
  }

  // Fallback insert if startAssessment request didn't land prior to submitAssessment
  if (foundAttemptRow === -1) {
    var isRepeat = payload.enforceRules && data.some(function (row) {
      return String(row[1]) === String(payload.candidateId) && String(row[2]) === String(payload.assessmentId) &&
        (String(row[7]) === 'COMPLETED' || String(row[7]) === 'TIME_EXPIRED');
    });
    if (isRepeat) throw refuse_('This assessment has already been completed.');
    var fallbackRow = [
      payload.attemptId || ('ATT_' + Date.now()),
      payload.candidateId || '',
      payload.assessmentId || '',
      payload.startTimestamp || nowIso,
      nowIso,
      nowIso,
      (Number(payload.durationMinutes) || 30) * 60,
      finalStatus,
      totalQuestions,
      answeredQuestions,
      scoreNum,
      totalMarks,
      payload.submissionType || 'MANUAL',
      payload.retakeNumber || 0,
      resolvedSetCode
    ];
    sheet.appendRow(fallbackRow);
  }

  var stored = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).filter(function (row) {
    return String(row.Attempt_ID) === String(payload.attemptId);
  })[0] || {};
  var serverStart = new Date(stored.Server_Started_At || '').getTime();
  var allowedMs = (Number(stored.Duration_Seconds) || 1800) * 1000;
  var lateSeconds = isNaN(serverStart)
    ? 0
    : Math.max(0, Math.round((receivedAt_(payload).getTime() - serverStart - allowedMs) / 1000));
  upsertObject_(sheet, ['Attempt_ID'], {
    Attempt_ID: payload.attemptId,
    Tab_Switch_Warnings: Number(payload.tabSwitchWarnings) || 0,
    Late_Seconds: lateSeconds
  });
  storeFinalAnswers_(ss, payload);

  // Update Assignment status to COMPLETED + Set_Code
  try {
    var assignSheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
    if (assignSheet) {
      var assignData = assignSheet.getDataRange().getValues();
      for (var aIdx = 1; aIdx < assignData.length; aIdx++) {
        if (String(assignData[aIdx][1]) === String(payload.candidateId) && String(assignData[aIdx][2]) === String(payload.assessmentId)) {
          assignSheet.getRange(aIdx + 1, 6).setValue('COMPLETED');
          assignSheet.getRange(aIdx + 1, 12).setValue(resolvedSetCode);
          break;
        }
      }
    }
  } catch (e) {}

  // Record summary result in DB_10_Assessment_Results (Upsert by Attempt_ID + Section_Name)
  var resSheet = ss.getSheetByName(DB_TABS.RESULTS);
  var resRow = [
    'RES_' + payload.attemptId,
    payload.candidateId,
    payload.assessmentId,
    payload.attemptId,
    'Overall Composite',
    totalQuestions,
    scoreNum,
    scoreNum,
    totalMarks,
    pctScore,
    'VERIFIED',
    resolvedSetCode
  ];
  upsertRowByCompositeKeys(resSheet, [3, 4], [payload.attemptId, 'Overall Composite'], resRow);

  // Also persist section-by-section evaluation rows in DB_10_Assessment_Results
  var sections = payload.sectionResults || [];
  for (var s = 0; s < sections.length; s++) {
    var sec = sections[s];
    var secTotal = Number(sec.totalQuestions) || 0;
    var secScore = Number(sec.score) || 0;
    var secMarks = Number(sec.totalMarks) || secTotal;
    var secPct = secMarks > 0 ? Math.round((secScore / secMarks) * 100) : 0;
    var secRow = [
      'RES_' + payload.attemptId + '_S' + (s + 1),
      payload.candidateId,
      payload.assessmentId,
      payload.attemptId,
      sec.sectionName || ('Section ' + (s + 1)),
      secTotal,
      Number(sec.correctAnswers) || 0,
      secScore,
      secMarks,
      secPct,
      'VERIFIED',
      resolvedSetCode
    ];
    upsertRowByCompositeKeys(resSheet, [3, 4], [payload.attemptId, sec.sectionName || ('Section ' + (s + 1))], secRow);
  }

  // Update dedicated DB_16_User_Test_Results tracker tab with final marks, set, percentage & breakdown
  upsertUserTestResultRow(ss, {
    attemptId: payload.attemptId,
    candidateId: payload.candidateId,
    candidate: payload.candidate,
    assessmentId: payload.assessmentId,
    assessmentName: payload.assessmentName,
    setCode: resolvedSetCode,
    status: finalStatus,
    marksScored: scoreNum,
    totalMarks: totalMarks,
    totalQuestions: totalQuestions,
    answeredQuestions: answeredQuestions,
    percentage: pctScore,
    sectionResults: sections,
    allModulesSummary: payload.allModulesSummary,
    tabSwitchWarnings: payload.tabSwitchWarnings || 0,
    submissionType: payload.submissionType || 'MANUAL',
    startTimestamp: payload.startTimestamp || '',
    endTimestamp: nowIso,
    timeTakenSeconds: payload.timeTakenSeconds,
    retakeNumber: payload.retakeNumber || 0
  });

  // Send Complete Evaluation & Score Alert Email to Master Admin once completed
  if (payload.sendAlert !== false) {
    var enrichedPayload = Object.assign({}, payload, {
      setCode: resolvedSetCode,
      score: scoreNum,
      totalMarks: totalMarks,
      totalQuestions: totalQuestions,
      answeredQuestions: answeredQuestions,
      percentageScore: pctScore,
      endTimestamp: nowIso,
      attemptStatus: finalStatus
    });
    sendExamCompletedEvaluationAlertEmail(ss, enrichedPayload);
  }

  refreshAdminDashboardSafe(ss);
  return {
    status: 'ASSESSMENT_SUBMITTED',
    score: scoreNum,
    totalMarks: totalMarks,
    percentageScore: pctScore,
    setCode: resolvedSetCode
  };
}

function submitVideoProfileRecord(ss, video, fullPayload) {
  var sheet = ss.getSheetByName(DB_TABS.VIDEO_PROFILES);
  var videoId = video.Video_ID || ('VID_' + video.Candidate_ID + '_' + Date.now());

  var row = [
    videoId,
    video.Candidate_ID,
    video.Video_Title || 'Technical Presentation',
    video.Video_URL || '',
    video.Drive_File_ID || '',
    video.Duration_Seconds || 120,
    video.Submission_Date || new Date().toISOString(),
    'SUBMITTED',
    '',
    ''
  ];

  // Upsert by Candidate_ID (col 1) + Video_Title (col 2)
  var res = upsertRowByCompositeKeys(sheet, [1, 2], [video.Candidate_ID, video.Video_Title || 'Technical Presentation'], row);

  if (res.action === 'INSERTED' && (!fullPayload || fullPayload.sendAlert !== false)) {
    sendVideoEvaluationAlertEmail(ss, {
      mode: 'SUBMITTED',
      candidateId: video.Candidate_ID,
      candidate: fullPayload && fullPayload.candidate,
      videoId: videoId,
      videoTitle: video.Video_Title || 'Candidate Video Profile',
      videoUrl: video.Video_URL || '',
      status: 'SUBMITTED (PENDING EVALUATION)',
      reviewedBy: '',
      comments: 'Candidate submitted a new video profile ready for evaluation.',
      alertEmail: fullPayload && fullPayload.alertEmail
    });
  }

  return { status: 'VIDEO_SUBMITTED', Video_ID: videoId };
}

function reviewVideoProfileRecord(ss, payload) {
  var sheet = ss.getSheetByName(DB_TABS.VIDEO_PROFILES);
  var data = sheet.getDataRange().getValues();
  var candidateId = (payload.video && payload.video.Candidate_ID) || payload.candidateId || '';
  var videoTitle = (payload.video && payload.video.Video_Title) || 'Candidate Video Profile';
  var videoUrl = (payload.video && payload.video.Video_URL) || '';
  var reviewer = payload.reviewedBy || payload.adminId || 'ADM_001';

  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.videoId)) {
      candidateId = candidateId || String(data[i][1] || '');
      videoTitle = String(data[i][2] || videoTitle);
      videoUrl = String(data[i][3] || videoUrl);
      sheet.getRange(i + 1, 8).setValue(payload.status);
      sheet.getRange(i + 1, 9).setValue(reviewer);
      sheet.getRange(i + 1, 10).setValue(payload.comments || '');
      updated = true;
      break;
    }
  }

  if (payload.sendAlert !== false) {
    sendVideoEvaluationAlertEmail(ss, {
      mode: 'EVALUATED',
      candidateId: candidateId,
      candidate: payload.candidate,
      videoId: payload.videoId,
      videoTitle: videoTitle,
      videoUrl: videoUrl,
      status: payload.status || 'REVIEWED',
      reviewedBy: reviewer,
      comments: payload.comments || '',
      alertEmail: payload.alertEmail
    });
  }

  return updated ? { status: 'VIDEO_REVIEW_SAVED' } : { status: 'NOT_FOUND_ALERT_DISPATCHED' };
}

function appendRowToSheet(ss, sheetName, rowObject) {
  var sheet = ss.getSheetByName(sheetName);
  var headers = SCHEMAS[sheetName] || [];
  var row = [];

  for (var i = 0; i < headers.length; i++) {
    row.push(rowObject[headers[i]] !== undefined ? rowObject[headers[i]] : '');
  }

  sheet.appendRow(row.map(safeText_));
  return { status: 'ROW_APPENDED', sheet: sheetName };
}

function getSheetDataAsObjects(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  var headers = data[0];
  var result = [];

  for (var i = 1; i < data.length; i++) {
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = data[i][j];
    }
    result.push(obj);
  }

  return result;
}

// ==========================================
// DEDUPLICATION MAINTENANCE PURGE UTILITY
// ==========================================
/**
 * Run this function once from the Apps Script editor to clean up any past duplicates
 * that were accumulated across all 14 sheets!
 */
function deduplicateDatabase(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();

  var report = {};

  // Primary key mapping for each table
  var keyRules = {
    DB_1_Candidates: [0], // Candidate_ID
    DB_2_Academic_Profile: [1, 2], // Candidate_ID + Education_Level
    DB_3_Candidate_Activities: [1], // Candidate_ID
    DB_4_Entrance_Exams: [1, 2], // Candidate_ID + Examination_Name
    DB_5_Assessment_Master: [0], // Assessment_ID
    DB_6_Question_Bank: [0], // Question_ID
    DB_7_Assessment_Assignments: [1, 2], // Candidate_ID + Assessment_ID
    DB_8_Assessment_Attempts: [0], // Attempt_ID
    DB_9_Assessment_Responses: [1, 4], // Attempt_ID + Question_ID
    DB_10_Assessment_Results: [3, 4], // Attempt_ID + Section_Name
    DB_11_Video_Profiles: [0], // Video_ID
    DB_12_Admin_Users: [2], // Email
    DB_16_User_Test_Results: [1], // Attempt_ID
    DB_17_Assessment_Sets: [0], // Set_ID
    DB_18_Batches: [0], // Batch_ID
    DB_19_Batch_Candidates: [2], // Candidate_ID
    DB_20_Answer_Drafts: [0] // Attempt_ID
  };

  for (var tab in keyRules) {
    var sheet = ss.getSheetByName(tab);
    if (!sheet) continue;

    var data = sheet.getDataRange().getValues();
    if (data.length <= 2) continue;

    var keyCols = keyRules[tab];
    var seen = {};
    var rowsToKeep = [data[0]]; // keep header
    var purgedCount = 0;

    for (var r = 1; r < data.length; r++) {
      var row = data[r];
      var keyParts = [];
      for (var k = 0; k < keyCols.length; k++) {
        keyParts.push(String(row[keyCols[k]] || '').trim().toLowerCase());
      }
      var compositeKey = keyParts.join('___');

      if (!seen[compositeKey]) {
        seen[compositeKey] = true;
        rowsToKeep.push(row);
      } else {
        purgedCount++;
      }
    }

    if (purgedCount > 0) {
      sheet.clearContents();
      sheet.getRange(1, 1, rowsToKeep.length, rowsToKeep[0].length).setValues(rowsToKeep.map(function (kept) { return kept.map(keepText_); }));
      formatHeaderRow(sheet, rowsToKeep[0].length);
    }

    report[tab] = { totalRows: data.length - 1, purgedDuplicates: purgedCount, remainingRows: rowsToKeep.length - 1 };
  }

  return { status: 'DEDUPLICATION_COMPLETE', report: report };
}

// ==========================================
// PURGE CANDIDATE RECORDS (CLEAN SLATE UTILITY)
// ==========================================
/**
 * Run this function from the Apps Script editor to clear all dummy/test candidate
 * rows from Google Sheets, leaving table headers and Assessment/Question banks intact!
 */
function clearAllCandidateRecords(ss) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();

  var candidateTabs = [
    DB_TABS.CANDIDATES,
    DB_TABS.ACADEMIC_PROFILE,
    DB_TABS.ACTIVITIES,
    DB_TABS.ENTRANCE_EXAMS,
    DB_TABS.ASSIGNMENTS,
    DB_TABS.ATTEMPTS,
    DB_TABS.RESPONSES,
    DB_TABS.RESULTS,
    DB_TABS.VIDEO_PROFILES,
    DB_TABS.USER_TEST_RESULTS,
    DB_TABS.BATCH_CANDIDATES,
    DB_TABS.ANSWER_DRAFTS,
    DB_TABS.COMMUNICATIONS
  ];

  var cleared = {};

  for (var i = 0; i < candidateTabs.length; i++) {
    var tabName = candidateTabs[i];
    var sheet = ss.getSheetByName(tabName);
    if (!sheet) continue;

    var numRows = sheet.getLastRow();
    if (numRows > 1) {
      sheet.deleteRows(2, numRows - 1);
      cleared[tabName] = (numRows - 1) + ' rows purged';
    } else {
      cleared[tabName] = '0 rows (already clean)';
    }
  }

  refreshAdminDashboardSafe(ss);
  return { status: 'CANDIDATE_RECORDS_PURGED', details: cleared };
}

// ==========================================
// ASSESSMENT LIVE STATE (ADMIN MASTER SWITCH)
// ==========================================
function updateAssessmentLiveStateRecord(ss, payload) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(DB_TABS.ASSESSMENT_MASTER);
  if (!sheet) return { status: 'ASSESSMENT_MASTER_TAB_NOT_FOUND' };

  var data = sheet.getDataRange().getValues();

  if (payload.assessmentId) {
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] == payload.assessmentId) {
        sheet.getRange(i + 1, 8).setValue(payload.isLive ? 'ACTIVE' : 'ARCHIVED');
        break;
      }
    }
  } else if (payload.state) {
    for (var i = 1; i < data.length; i++) {
      var asmId = data[i][0];
      if (payload.state[asmId] !== undefined) {
        sheet.getRange(i + 1, 8).setValue(payload.state[asmId] ? 'ACTIVE' : 'ARCHIVED');
      }
    }
  }

  return { status: 'ASSESSMENT_LIVE_STATE_UPDATED', payload: payload };
}

// =========================================================================
// AUTOMATED ADMIN EMAIL ALERT ENGINE (poojasri.trustgrid@gmail.com)
// 1. Registration Alert
// 2. Exam Taking Alert (Test Started + Test Name + Paper Set)
// 3. Evaluation & Completion Alert (Full Score, Test, Set, Section Breakdown & Answers)
// 4. Video Profile & Evaluation Review Alerts
// =========================================================================

function safeCellValue(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  if (s.indexOf('data:') === 0 && s.length > 1000) {
    return '[Uploaded File Attached Locally]';
  }
  if (s.length > 48000) {
    return s.substring(0, 48000) + '... [truncated]';
  }
  return s;
}

function getAdminAlertEmail(payload) {
  if (payload && payload.alertEmail && String(payload.alertEmail).indexOf('@') !== -1) {
    return String(payload.alertEmail).trim();
  }
  try {
    var propEmail = PropertiesService.getScriptProperties().getProperty('ADMIN_ALERT_EMAIL');
    if (propEmail && String(propEmail).indexOf('@') !== -1) {
      return String(propEmail).trim();
    }
  } catch (e) {}
  return ADMIN_ALERT_EMAIL;
}

function escapeHtml(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatIstTimestamp(isoInput) {
  try {
    var d = isoInput ? new Date(isoInput) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    return Utilities.formatDate(d, 'Asia/Kolkata', 'dd MMM yyyy, hh:mm:ss a') + ' IST';
  } catch (e) {
    return new Date().toISOString();
  }
}

function formatSetLabel(setCode) {
  var s = String(setCode || 'SET_A').trim().toUpperCase();
  if (s === 'SET_A' || s === 'A') return 'SET A';
  if (s === 'SET_B' || s === 'B') return 'SET B';
  if (s === 'SET_C' || s === 'C') return 'SET C';
  return s.replace(/_/g, ' ');
}

function formatDurationSeconds(sec) {
  var total = Math.max(0, Math.round(Number(sec) || 0));
  var mins = Math.floor(total / 60);
  var remSecs = total % 60;
  return mins + 'm ' + (remSecs < 10 ? '0' : '') + remSecs + 's';
}

function getPerformanceBand(pct) {
  var p = Number(pct) || 0;
  if (p >= 85) return { label: 'Exemplary (Top Decile)', color: '#065f46', bg: '#d1fae5' };
  if (p >= 70) return { label: 'Proficient (Above Benchmark)', color: '#1e3a8a', bg: '#dbeafe' };
  if (p >= 50) return { label: 'Competent (Meets Benchmark)', color: '#92400e', bg: '#fef3c7' };
  return { label: 'Developing (Needs Review)', color: '#9f1239', bg: '#ffe4e6' };
}

function resolveAssessmentName(ss, assessmentId, fallbackName) {
  if (fallbackName) return String(fallbackName);
  if (ASSESSMENT_TITLES[assessmentId]) return ASSESSMENT_TITLES[assessmentId];
  try {
    var masters = getSheetDataAsObjects(ss, DB_TABS.ASSESSMENT_MASTER);
    for (var i = 0; i < masters.length; i++) {
      if (String(masters[i].Assessment_ID) === String(assessmentId) && masters[i].Assessment_Name) {
        return String(masters[i].Assessment_Name);
      }
    }
  } catch (e) {}
  return String(assessmentId || 'Psychometric Assessment');
}

function resolveCandidateForAlert(ss, candidateId, fallbackCandidate) {
  var merged = {};
  try {
    var candidates = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES);
    for (var i = 0; i < candidates.length; i++) {
      if (String(candidates[i].Candidate_ID) === String(candidateId)) {
        merged = Object.assign({}, candidates[i]);
        break;
      }
    }
  } catch (e) {}
  if (fallbackCandidate && typeof fallbackCandidate === 'object') {
    for (var key in fallbackCandidate) {
      if (fallbackCandidate[key] !== undefined && fallbackCandidate[key] !== '' && !merged[key]) {
        merged[key] = fallbackCandidate[key];
      }
    }
  }
  merged.Candidate_ID = merged.Candidate_ID || candidateId || 'UNKNOWN';
  merged.Full_Name = merged.Full_Name || 'Candidate';
  merged.Primary_Email = merged.Primary_Email || merged.Email || 'N/A';
  merged.Mobile_Number = merged.Mobile_Number || merged.Phone_Number || 'N/A';
  merged.College_Name = merged.College_Name || merged.University || 'N/A';
  merged.Department = merged.Department || 'N/A';
  merged.Degree = merged.Degree || 'N/A';
  merged.College_ID_Number = merged.College_ID_Number || 'N/A';
  return merged;
}

function logEmailAlertRecord(ss, record) {
  try {
    var sheet = ss.getSheetByName(DB_TABS.EMAIL_ALERTS);
    if (!sheet) return;
    var alertId = 'ALR_' + Date.now() + '_' + Math.floor(Math.random() * 900 + 100);
    sheet.appendRow([
      alertId,
      formatIstTimestamp(new Date()),
      record.alertType || 'ALERT',
      record.recipientEmail || ADMIN_ALERT_EMAIL,
      record.candidateId || '',
      record.candidateName || '',
      record.candidateEmail || '',
      record.assessmentId || '',
      record.assessmentName || '',
      record.setCode || '',
      record.score !== undefined && record.score !== null ? record.score : '',
      record.totalMarks !== undefined && record.totalMarks !== null ? record.totalMarks : '',
      record.percentage !== undefined && record.percentage !== null ? record.percentage : '',
      record.subject || '',
      record.deliveryStatus || 'SENT',
      record.details || ''
    ]);
  } catch (e) {
    Logger.log('Failed logging email alert: ' + e.message);
  }
}

/**
 * Script Property EMAIL_ALERT_MODE saves the daily Gmail limit when many candidates take tests:
 *   ALL (default), RESULTS_ONLY (no "exam started" emails) or OFF (only test emails).
 */
function isAlertSkipped_(alertType) {
  var mode = 'ALL';
  try {
    mode = String(PropertiesService.getScriptProperties().getProperty('EMAIL_ALERT_MODE') || 'ALL').toUpperCase();
  } catch (e) {}
  if (mode === 'OFF') return alertType !== 'TEST_ALERT';
  return mode === 'RESULTS_ONLY' && alertType === 'EXAM_STARTED';
}

function dispatchAdminEmail(ss, spec) {
  var recipient = getAdminAlertEmail(spec);
  var status = 'SENT';
  var errorMsg = '';
  var isSkipped = isAlertSkipped_(spec.alertType);

  if (isSkipped) status = 'SKIPPED';
  else try {
    MailApp.sendEmail({
      to: recipient,
      subject: spec.subject,
      body: spec.plainBody,
      htmlBody: spec.htmlBody,
      name: 'TRUSTGRID.AI Assessment Alerts'
    });
  } catch (err) {
    status = 'FAILED';
    errorMsg = err && err.message ? err.message : String(err);
    Logger.log('[TRUSTGRID Email Alert FAILED] ' + spec.subject + ' -> ' + errorMsg);
  }

  logEmailAlertRecord(ss, {
    alertType: spec.alertType,
    recipientEmail: recipient,
    candidateId: spec.candidateId,
    candidateName: spec.candidateName,
    candidateEmail: spec.candidateEmail,
    assessmentId: spec.assessmentId,
    assessmentName: spec.assessmentName,
    setCode: spec.setCode,
    score: spec.score,
    totalMarks: spec.totalMarks,
    percentage: spec.percentage,
    subject: spec.subject,
    deliveryStatus: status,
    details: errorMsg ? ('ERROR: ' + errorMsg) : isSkipped ? 'Not sent because of the EMAIL_ALERT_MODE setting' : (spec.details || 'Delivered via Google Apps Script MailApp')
  });

  return {
    recipient: recipient,
    deliveryStatus: status,
    error: errorMsg || null
  };
}

function buildEmailWrapper(headerBg, badgeText, titleText, subtitleText, bodyHtml, spreadsheetUrl) {
  return '' +
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Arial, sans-serif; background:#f1f5f9; padding:24px 12px; color:#0f172a;">' +
    '  <div style="max-width:680px; margin:0 auto; background:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #e2e8f0; box-shadow:0 4px 16px rgba(15,23,42,0.06);">' +
    '    <div style="background:' + headerBg + '; padding:24px 28px; color:#ffffff;">' +
    '      <div style="display:inline-block; background:rgba(255,255,255,0.18); border:1px solid rgba(255,255,255,0.3); border-radius:999px; padding:4px 12px; font-size:11px; font-weight:700; letter-spacing:0.8px; text-transform:uppercase;">' + escapeHtml(badgeText) + '</div>' +
    '      <h1 style="margin:12px 0 4px; font-size:21px; line-height:1.3; font-weight:800;">' + escapeHtml(titleText) + '</h1>' +
    '      <p style="margin:0; font-size:13px; opacity:0.9;">' + escapeHtml(subtitleText) + '</p>' +
    '    </div>' +
    '    <div style="padding:24px 28px;">' +
           bodyHtml +
    '      <div style="margin-top:24px; padding-top:16px; border-top:1px solid #e2e8f0; text-align:center;">' +
    '        <a href="' + escapeHtml(spreadsheetUrl) + '" style="display:inline-block; background:#001A9C; color:#ffffff; text-decoration:none; padding:11px 22px; border-radius:10px; font-size:13px; font-weight:700;">Open Master Google Sheet Database</a>' +
    '      </div>' +
    '    </div>' +
    '    <div style="background:#f8fafc; padding:14px 24px; border-top:1px solid #e2e8f0; text-align:center; font-size:11px; color:#64748b;">' +
    '      TRUSTGRID.AI Automated Assessment Alert Engine &bull; Sent to ' + escapeHtml(ADMIN_ALERT_EMAIL) + ' &bull; ' + escapeHtml(formatIstTimestamp(new Date())) +
    '    </div>' +
    '  </div>' +
    '</div>';
}

function buildKeyValueRows(rows) {
  var html = '<table style="width:100%; border-collapse:collapse; font-size:13px; margin-bottom:16px;">';
  for (var i = 0; i < rows.length; i++) {
    var bg = i % 2 === 0 ? '#f8fafc' : '#ffffff';
    html += '<tr style="background:' + bg + ';">' +
      '<td style="padding:8px 12px; border:1px solid #e2e8f0; font-weight:700; color:#475569; width:38%;">' + escapeHtml(rows[i][0]) + '</td>' +
      '<td style="padding:8px 12px; border:1px solid #e2e8f0; color:#0f172a; font-weight:600;">' + rows[i][1] + '</td>' +
      '</tr>';
  }
  html += '</table>';
  return html;
}

function getDefaultSampleCandidate() {
  var nowIso = new Date().toISOString();
  return {
    Candidate_ID: 'CAN_SAMPLE_001',
    Registration_Date: nowIso,
    Full_Name: 'Aarav Sharma (Sample Test Alert)',
    Primary_Email: 'aarav.sharma.sample@college.edu',
    Secondary_Email: 'aarav.alt@gmail.com',
    Email: 'aarav.sharma.sample@college.edu',
    Mobile_Number: '+91 98765 43210',
    WhatsApp_Number: '+91 98765 43210',
    Date_of_Birth: '2004-05-14',
    Gender: 'MALE',
    College_Name: 'National Institute of Technology',
    Department: 'Computer Science & Engineering',
    Degree: 'B.Tech',
    Academic_Year: '4th Year',
    Current_Semester: 'Semester 7',
    College_ID_Number: 'NIT-2022-CS-041',
    Registration_Status: 'APPROVED',
    Profile_Status: 'PROFILE_COMPLETED'
  };
}

/**
 * ALERT 1: CANDIDATE REGISTRATION ALERT
 * Safe to invoke directly from Apps Script editor (uses sample candidate if called with no args).
 */
function sendRegistrationAlertEmail(ss, candidate, fullPayload) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  if (!candidate || typeof candidate !== 'object') {
    candidate = getDefaultSampleCandidate();
    fullPayload = fullPayload || {
      registrationSource: 'APPS_SCRIPT_MANUAL_TEST',
      academicSummary: {
        overallCGPA: 9.14,
        percentage10th: 95, maths10th: 98, science10th: 94, english10th: 92,
        percentage12th: 94, maths12th: 97, physics12th: 95, chemistry12th: 91, english12th: 90
      },
      entranceExams: [
        { Examination_Name: 'JEE_MAIN', Examination_Year: '2022', Percentile: 99.12, Rank: 8420 },
        { Examination_Name: 'GATE', Examination_Year: '2026', Score: 815, Percentile: 99.45, Rank: 218 }
      ]
    };
  }
  var cand = resolveCandidateForAlert(ss, candidate.Candidate_ID, candidate);
  var regTimeIst = formatIstTimestamp(cand.Registration_Date);
  var source = (fullPayload && fullPayload.registrationSource) || 'CANDIDATE_PORTAL_SIGNUP';
  var subject = '[TRUSTGRID.AI] New Registration Alert: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ')';

  var bodyHtml = '<h3 style="margin:0 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">1. Candidate Identity & Contact</h3>' +
    buildKeyValueRows([
      ['Full Name', escapeHtml(cand.Full_Name)],
      ['Candidate ID', '<code>' + escapeHtml(cand.Candidate_ID) + '</code>'],
      ['Primary Email', escapeHtml(cand.Primary_Email)],
      ['Secondary Email', escapeHtml(cand.Secondary_Email || 'N/A')],
      ['Mobile / WhatsApp', escapeHtml(cand.Mobile_Number) + (cand.WhatsApp_Number && cand.WhatsApp_Number !== cand.Mobile_Number ? (' / ' + escapeHtml(cand.WhatsApp_Number)) : '')],
      ['Date of Birth / Gender', escapeHtml(cand.Date_of_Birth || 'N/A') + ' &bull; ' + escapeHtml(cand.Gender || 'N/A')],
      ['Registration Status', '<span style="background:#d1fae5; color:#065f46; padding:2px 8px; border-radius:6px; font-weight:700;">' + escapeHtml(cand.Registration_Status || 'APPROVED') + '</span>'],
      ['Registered At', escapeHtml(regTimeIst)],
      ['Registration Source', escapeHtml(source.replace(/_/g, ' '))]
    ]);

  bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">2. College & Academic Details</h3>' +
    buildKeyValueRows([
      ['College / Institute', escapeHtml(cand.College_Name)],
      ['College ID / Roll Number', '<code>' + escapeHtml(cand.College_ID_Number) + '</code>'],
      ['Degree & Department', escapeHtml(cand.Degree) + ' — ' + escapeHtml(cand.Department)],
      ['Academic Year & Semester', escapeHtml(cand.Academic_Year || 'N/A') + ' (' + escapeHtml(cand.Current_Semester || 'N/A') + ')']
    ]);

  var acad = fullPayload && fullPayload.academicSummary;
  if (acad) {
    bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">3. Academic Credentials Submitted</h3>' +
      buildKeyValueRows([
        ['College Cumulative CGPA', '<strong>' + escapeHtml(acad.overallCGPA) + ' / 10.0</strong>'],
        ['10th Standard (%)', escapeHtml(acad.percentage10th) + '% (Maths: ' + escapeHtml(acad.maths10th) + ', Science: ' + escapeHtml(acad.science10th) + ', English: ' + escapeHtml(acad.english10th) + ')'],
        ['12th Standard (%)', escapeHtml(acad.percentage12th) + '% (Maths: ' + escapeHtml(acad.maths12th) + ', Physics: ' + escapeHtml(acad.physics12th) + ', Chemistry: ' + escapeHtml(acad.chemistry12th) + ', English: ' + escapeHtml(acad.english12th) + ')']
      ]);
  }

  var exams = (fullPayload && fullPayload.entranceExams) || [];
  if (exams.length > 0) {
    var examRows = [];
    for (var i = 0; i < exams.length; i++) {
      var ex = exams[i];
      var parts = [];
      if (ex.Score) parts.push('Score: ' + ex.Score);
      if (ex.Percentile) parts.push('Percentile: ' + ex.Percentile + '%');
      if (ex.Rank) parts.push('Rank: #' + ex.Rank);
      if (ex.Examination_Year) parts.push('Year: ' + ex.Examination_Year);
      examRows.push([String(ex.Examination_Name || 'Exam').replace(/_/g, ' '), escapeHtml(parts.join(' | ') || 'Entered')]);
    }
    bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">4. Competitive Entrance Exams</h3>' +
      buildKeyValueRows(examRows);
  }

  var plainBody = 'TRUSTGRID.AI - NEW REGISTRATION ALERT\n' +
    'Candidate: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ')\n' +
    'Email: ' + cand.Primary_Email + '\n' +
    'Mobile: ' + cand.Mobile_Number + '\n' +
    'College: ' + cand.College_Name + ' | Dept: ' + cand.Department + ' | Roll: ' + cand.College_ID_Number + '\n' +
    'Registered At: ' + regTimeIst + '\n' +
    'Master Sheet: ' + ss.getUrl();

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #001A9C 0%, #1e40af 100%)',
    'New User Registration Alert',
    cand.Full_Name + ' Registered',
    cand.College_Name + ' • ' + cand.Department + ' • ' + cand.College_ID_Number,
    bodyHtml,
    ss.getUrl()
  );

  return dispatchAdminEmail(ss, {
    alertEmail: fullPayload && fullPayload.alertEmail,
    alertType: 'REGISTRATION',
    candidateId: cand.Candidate_ID,
    candidateName: cand.Full_Name,
    candidateEmail: cand.Primary_Email,
    subject: subject,
    plainBody: plainBody,
    htmlBody: htmlBody,
    details: 'New candidate registered from ' + cand.College_Name
  });
}

/**
 * ALERT 2: EXAM TAKING ALERT (TEST STARTED)
 * Safe to invoke directly from Apps Script editor (uses sample attempt if called with no args).
 */
function sendExamStartedAlertEmail(ss, attempt, fullPayload) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  if (!attempt || typeof attempt !== 'object') {
    var sampleCand = getDefaultSampleCandidate();
    var nowIso = new Date().toISOString();
    var deadlineIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    attempt = {
      Attempt_ID: 'ATT_SAMPLE_APT_01',
      Candidate_ID: sampleCand.Candidate_ID,
      Assessment_ID: 'ASM_APTITUDE',
      Set_Code: 'SET_A',
      Start_Timestamp: nowIso,
      End_Timestamp_Deadline: deadlineIso,
      Duration_Seconds: 1800,
      Total_Questions: 30,
      Total_Marks: 30,
      Retake_Number: 0
    };
    fullPayload = fullPayload || {
      candidate: sampleCand,
      assessmentName: 'Assessment 1: Aptitude Assessment',
      setCode: 'SET_A',
      durationMinutes: 30
    };
  }
  var cand = resolveCandidateForAlert(ss, attempt.Candidate_ID, fullPayload && fullPayload.candidate);
  var assessmentId = attempt.Assessment_ID || (fullPayload && fullPayload.assessmentId) || '';
  var assessmentName = resolveAssessmentName(ss, assessmentId, fullPayload && fullPayload.assessmentName);
  var setCode = attempt.Set_Code || (fullPayload && fullPayload.setCode) || 'SET_A';
  var setLabel = formatSetLabel(setCode);
  var startIst = formatIstTimestamp(attempt.Start_Timestamp);
  var deadlineIst = formatIstTimestamp(attempt.End_Timestamp_Deadline);
  var durationMins = (fullPayload && fullPayload.durationMinutes) || Math.round((Number(attempt.Duration_Seconds) || 1800) / 60);
  var attemptLabel = Number(attempt.Retake_Number) > 0 ? ('Retake #' + attempt.Retake_Number) : 'Attempt 1 (Primary)';

  var subject = '[TRUSTGRID.AI] Exam Started Alert: ' + cand.Full_Name + ' — ' + assessmentName + ' (' + setLabel + ')';

  var highlightHtml = '' +
    '<div style="background:#fffbeb; border:2px solid #f59e0b; border-radius:12px; padding:16px; margin-bottom:20px;">' +
    '  <div style="font-size:11px; font-weight:800; color:#b45309; text-transform:uppercase; letter-spacing:0.6px;">Live Exam Session Started</div>' +
    '  <div style="font-size:17px; font-weight:800; color:#0f172a; margin-top:4px;">' + escapeHtml(assessmentName) + '</div>' +
    '  <div style="margin-top:8px;">' +
    '    <span style="display:inline-block; background:#001A9C; color:#ffffff; padding:4px 12px; border-radius:999px; font-size:12px; font-weight:800; margin-right:8px;">Paper: ' + escapeHtml(setLabel) + '</span>' +
    '    <span style="display:inline-block; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; padding:4px 12px; border-radius:999px; font-size:12px; font-weight:700;">' + escapeHtml(durationMins) + ' Minutes • 30 Questions</span>' +
    '  </div>' +
    '</div>';

  var bodyHtml = highlightHtml +
    '<h3 style="margin:0 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">1. Candidate Details</h3>' +
    buildKeyValueRows([
      ['Candidate Name', escapeHtml(cand.Full_Name)],
      ['Candidate ID', '<code>' + escapeHtml(cand.Candidate_ID) + '</code>'],
      ['Email & Mobile', escapeHtml(cand.Primary_Email) + ' &bull; ' + escapeHtml(cand.Mobile_Number)],
      ['College & Roll No', escapeHtml(cand.College_Name) + ' (' + escapeHtml(cand.College_ID_Number) + ')'],
      ['Department & Degree', escapeHtml(cand.Degree) + ' — ' + escapeHtml(cand.Department)]
    ]) +
    '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">2. Active Exam Session Details</h3>' +
    buildKeyValueRows([
      ['Test Taken', '<strong>' + escapeHtml(assessmentName) + '</strong> (' + escapeHtml(assessmentId) + ')'],
      ['Question Paper Set', '<strong style="color:#001A9C;">' + escapeHtml(setLabel) + '</strong> (' + escapeHtml(setCode) + ')'],
      ['Attempt ID', '<code>' + escapeHtml(attempt.Attempt_ID) + '</code>'],
      ['Attempt Type', escapeHtml(attemptLabel)],
      ['Started At', escapeHtml(startIst)],
      ['Auto-Submit Deadline', escapeHtml(deadlineIst)],
      ['Allotted Duration', escapeHtml(durationMins) + ' Minutes (' + escapeHtml(attempt.Total_Questions || 30) + ' Qs / ' + escapeHtml(attempt.Total_Marks || 30) + ' Marks)']
    ]);

  var plainBody = 'TRUSTGRID.AI - EXAM TAKING ALERT\n' +
    'Candidate: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ') | ' + cand.Primary_Email + '\n' +
    'Test Started: ' + assessmentName + ' (' + assessmentId + ')\n' +
    'Question Paper Set: ' + setLabel + ' (' + setCode + ')\n' +
    'Attempt ID: ' + attempt.Attempt_ID + ' (' + attemptLabel + ')\n' +
    'Started At: ' + startIst + '\n' +
    'Deadline: ' + deadlineIst + '\n' +
    'Master Sheet: ' + ss.getUrl();

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #1e3a8a 0%, #b45309 100%)',
    'Exam Taking Alert • In Progress',
    cand.Full_Name + ' Started an Assessment',
    assessmentName + ' • Paper: ' + setLabel + ' • ' + startIst,
    bodyHtml,
    ss.getUrl()
  );

  return dispatchAdminEmail(ss, {
    alertEmail: fullPayload && fullPayload.alertEmail,
    alertType: 'EXAM_STARTED',
    candidateId: cand.Candidate_ID,
    candidateName: cand.Full_Name,
    candidateEmail: cand.Primary_Email,
    assessmentId: assessmentId,
    assessmentName: assessmentName,
    setCode: setCode,
    subject: subject,
    plainBody: plainBody,
    htmlBody: htmlBody,
    details: 'Started ' + assessmentName + ' (' + setLabel + ') — ' + attemptLabel
  });
}

/**
 * Helper: Combine all 3 assessment statuses for candidate (from payload + Google Sheet DB_8)
 */
function buildAllModulesProgress(ss, candidateId, currentPayload) {
  var modules = [
    { id: 'ASM_COMPREHENSION', name: ASSESSMENT_TITLES.ASM_COMPREHENSION },
    { id: 'ASM_APTITUDE', name: ASSESSMENT_TITLES.ASM_APTITUDE },
    { id: 'ASM_EI_SITUATIONAL', name: ASSESSMENT_TITLES.ASM_EI_SITUATIONAL }
  ];

  // If frontend already computed allModulesSummary, use it and cross-enrich with sheet rows
  var sheetAttempts = [];
  try {
    sheetAttempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).filter(function(a) {
      return String(a.Candidate_ID) === String(candidateId) &&
             (String(a.Attempt_Status) === 'COMPLETED' || String(a.Attempt_Status) === 'TIME_EXPIRED');
    });
  } catch (e) {}

  var summaryMap = {};
  if (currentPayload && Array.isArray(currentPayload.allModulesSummary)) {
    for (var p = 0; p < currentPayload.allModulesSummary.length; p++) {
      var item = currentPayload.allModulesSummary[p];
      if (item && item.assessmentId) {
        summaryMap[item.assessmentId] = item;
      }
    }
  }

  var rows = [];
  var totalEarned = 0;
  var totalPossibleCompleted = 0;
  var completedCount = 0;

  for (var m = 0; m < modules.length; m++) {
    var mod = modules[m];
    var entry = summaryMap[mod.id] || null;

    // Override with the currently submitted module so it is guaranteed fresh
    if (String(currentPayload.assessmentId) === mod.id) {
      entry = {
        assessmentId: mod.id,
        assessmentName: currentPayload.assessmentName || mod.name,
        status: currentPayload.attemptStatus || 'COMPLETED',
        setCode: currentPayload.setCode || 'SET_A',
        score: Number(currentPayload.score) || 0,
        totalMarks: Number(currentPayload.totalMarks) || 30,
        percentage: Number(currentPayload.percentageScore) || 0
      };
    } else if (!entry || entry.status === 'NOT_TAKEN') {
      // Fallback lookup from Google Sheet DB_8_Assessment_Attempts
      var matchingSheet = sheetAttempts.filter(function(a) { return String(a.Assessment_ID) === mod.id; });
      if (matchingSheet.length > 0) {
        var latest = matchingSheet[matchingSheet.length - 1];
        var sc = Number(latest.Score) || 0;
        var tm = Number(latest.Total_Marks) || 30;
        entry = {
          assessmentId: mod.id,
          assessmentName: mod.name,
          status: latest.Attempt_Status || 'COMPLETED',
          setCode: latest.Set_Code || 'SET_A',
          score: sc,
          totalMarks: tm,
          percentage: tm > 0 ? Math.round((sc / tm) * 100) : 0
        };
      }
    }

    if (entry && entry.status !== 'NOT_TAKEN' && entry.score !== null && entry.score !== undefined) {
      completedCount++;
      totalEarned += Number(entry.score) || 0;
      totalPossibleCompleted += Number(entry.totalMarks) || 30;
      rows.push(entry);
    } else {
      rows.push({
        assessmentId: mod.id,
        assessmentName: mod.name,
        status: 'PENDING',
        setCode: '-',
        score: null,
        totalMarks: 30,
        percentage: null
      });
    }
  }

  return {
    rows: rows,
    completedCount: completedCount,
    totalModules: modules.length,
    totalEarned: Math.round(totalEarned * 10) / 10,
    totalPossibleCompleted: totalPossibleCompleted,
    overallOutOf90Pct: Math.round((totalEarned / 90) * 100)
  };
}

/**
 * ALERT 3: TEST COMPLETED & COMPLETE EVALUATION ALERT
 * Sends score, which test was taken, which paper set (SET A / B / C), section breakdown,
 * all-3-module cumulative standing, qualitative strengths/development areas, and Q1-Q30 audit!
 * Safe to invoke directly from Apps Script editor (uses sample completion payload if called with no args).
 */
function sendExamCompletedEvaluationAlertEmail(ss, payload) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  if (!payload || typeof payload !== 'object') {
    var sampleCand = getDefaultSampleCandidate();
    var nowIso = new Date().toISOString();
    var startIso = new Date(Date.now() - 22 * 60 * 1000).toISOString();
    var sampleQuestions = [];
    var sampleSecs = ['Quantitative Aptitude', 'Logical Reasoning', 'Data Interpretation'];
    for (var qi = 0; qi < 30; qi++) {
      var ok = qi < 26;
      sampleQuestions.push({
        number: qi + 1,
        questionId: 'APT_A_' + String(qi + 1).padStart(2, '0'),
        sectionName: sampleSecs[qi % sampleSecs.length],
        selectedAnswer: ok ? 'A' : (qi === 29 ? '-' : 'B'),
        correctAnswer: 'A',
        isCorrect: ok,
        marksAwarded: ok ? 1 : 0
      });
    }
    payload = {
      attemptId: 'ATT_SAMPLE_APT_01',
      candidateId: sampleCand.Candidate_ID,
      candidate: sampleCand,
      assessmentId: 'ASM_APTITUDE',
      assessmentName: 'Assessment 1: Aptitude Assessment',
      setCode: 'SET_A',
      retakeNumber: 0,
      submissionType: 'MANUAL',
      startTimestamp: startIso,
      endTimestamp: nowIso,
      durationMinutes: 30,
      timeTakenSeconds: 1320,
      totalQuestions: 30,
      answeredQuestions: 29,
      unansweredQuestions: 1,
      score: 26,
      totalMarks: 30,
      percentageScore: 87,
      sectionResults: [
        { sectionName: 'Quantitative Aptitude', totalQuestions: 10, correctAnswers: 9, score: 9 },
        { sectionName: 'Logical & Analytical Reasoning', totalQuestions: 10, correctAnswers: 9, score: 9 },
        { sectionName: 'Verbal & Data Interpretation', totalQuestions: 10, correctAnswers: 8, score: 8 }
      ],
      strengths: [
        'Robust quantitative reasoning and systematic problem decomposition',
        'Strong inductive and deductive logical accuracy under timed constraints'
      ],
      developmentAreas: ['Accelerate speed on multi-tier data interpretation matrices'],
      questionBreakdown: sampleQuestions,
      tabSwitchWarnings: 0
    };
  }
  var cand = resolveCandidateForAlert(ss, payload.candidateId, payload.candidate);
  var assessmentId = payload.assessmentId || '';
  var assessmentName = resolveAssessmentName(ss, assessmentId, payload.assessmentName);
  var setCode = payload.setCode || 'SET_A';
  var setLabel = formatSetLabel(setCode);
  var scoreNum = Number(payload.score) || 0;
  var totalMarks = Number(payload.totalMarks) || Number(payload.totalQuestions) || 30;
  var pctScore = payload.percentageScore !== undefined
    ? Number(payload.percentageScore)
    : (totalMarks > 0 ? Math.round((scoreNum / totalMarks) * 100) : 0);
  var overallSten = Math.min(10, Math.max(1, Math.round((pctScore / 100) * 9 + 1)));
  var band = getPerformanceBand(pctScore);
  var answeredCount = payload.answeredQuestions !== undefined ? Number(payload.answeredQuestions) : totalMarks;
  var unansweredCount = payload.unansweredQuestions !== undefined ? Number(payload.unansweredQuestions) : Math.max(0, totalMarks - answeredCount);
  var startIst = payload.startTimestamp ? formatIstTimestamp(payload.startTimestamp) : 'N/A';
  var endIst = formatIstTimestamp(payload.endTimestamp || new Date());
  var timeTakenStr = payload.timeTakenSeconds !== undefined ? formatDurationSeconds(payload.timeTakenSeconds) : 'N/A';
  var durationMins = Number(payload.durationMinutes) || 30;
  var submissionType = payload.submissionType || 'MANUAL';
  var retakeLabel = Number(payload.retakeNumber) > 0 ? ('Retake #' + payload.retakeNumber) : 'Attempt 1 (Primary)';
  var tabWarnings = Number(payload.tabSwitchWarnings) || 0;

  var subject = '[TRUSTGRID.AI] Test Completed & Evaluated: ' + cand.Full_Name +
    ' — ' + assessmentName + ' (' + setLabel + ') — Score: ' + scoreNum + '/' + totalMarks + ' (' + pctScore + '%)';

  // HERO SCORE BANNER
  var heroHtml = '' +
    '<div style="background:#f8fafc; border:2px solid #001A9C; border-radius:14px; padding:18px; margin-bottom:20px;">' +
    '  <table style="width:100%; border-collapse:collapse;">' +
    '    <tr>' +
    '      <td style="vertical-align:top; padding-right:12px;">' +
    '        <div style="font-size:11px; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:0.6px;">Test Completed</div>' +
    '        <div style="font-size:17px; font-weight:800; color:#0f172a; margin-top:4px;">' + escapeHtml(assessmentName) + '</div>' +
    '        <div style="margin-top:10px;">' +
    '          <span style="display:inline-block; background:#001A9C; color:#ffffff; padding:5px 12px; border-radius:999px; font-size:12px; font-weight:800; margin-right:6px;">Paper Set: ' + escapeHtml(setLabel) + '</span>' +
    '          <span style="display:inline-block; background:' + band.bg + '; color:' + band.color + '; padding:5px 12px; border-radius:999px; font-size:12px; font-weight:800;">' + escapeHtml(band.label) + '</span>' +
    '        </div>' +
    '      </td>' +
    '      <td style="text-align:right; vertical-align:middle; white-space:nowrap; border-left:1px solid #cbd5e1; padding-left:16px;">' +
    '        <div style="font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase;">Final Score</div>' +
    '        <div style="font-size:30px; font-weight:900; color:#001A9C; line-height:1.1;">' + escapeHtml(scoreNum) + ' / ' + escapeHtml(totalMarks) + '</div>' +
    '        <div style="font-size:14px; font-weight:800; color:#065f46; margin-top:2px;">' + escapeHtml(pctScore) + '% &bull; STEN ' + escapeHtml(overallSten) + '/10</div>' +
    '      </td>' +
    '    </tr>' +
    '  </table>' +
    '</div>';

  // 1. Candidate Info
  var bodyHtml = heroHtml +
    '<h3 style="margin:0 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">1. Candidate Details</h3>' +
    buildKeyValueRows([
      ['Candidate Name', '<strong>' + escapeHtml(cand.Full_Name) + '</strong>'],
      ['Candidate ID', '<code>' + escapeHtml(cand.Candidate_ID) + '</code>'],
      ['Email & Mobile', escapeHtml(cand.Primary_Email) + ' &bull; ' + escapeHtml(cand.Mobile_Number)],
      ['College / Institute', escapeHtml(cand.College_Name)],
      ['Department & Degree', escapeHtml(cand.Degree) + ' — ' + escapeHtml(cand.Department)],
      ['College Roll / ID No', '<code>' + escapeHtml(cand.College_ID_Number) + '</code>']
    ]);

  // 2. Complete Exam & Submission Telemetry
  bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">2. Test, Paper Set & Execution Details</h3>' +
    buildKeyValueRows([
      ['Assessment / Test Taken', '<strong>' + escapeHtml(assessmentName) + '</strong> (' + escapeHtml(assessmentId) + ')'],
      ['Question Paper Set Taken', '<strong style="color:#001A9C; font-size:14px;">' + escapeHtml(setLabel) + '</strong> (' + escapeHtml(setCode) + ')'],
      ['Score Achieved', '<strong>' + escapeHtml(scoreNum) + ' / ' + escapeHtml(totalMarks) + ' (' + escapeHtml(pctScore) + '%)</strong> — STEN ' + escapeHtml(overallSten) + '/10'],
      ['Attempt ID & Number', '<code>' + escapeHtml(payload.attemptId || 'N/A') + '</code> &bull; ' + escapeHtml(retakeLabel)],
      ['Submission Type', escapeHtml(submissionType.replace(/_/g, ' '))],
      ['Questions Answered', escapeHtml(answeredCount) + ' Answered / ' + escapeHtml(unansweredCount) + ' Unanswered (Total: ' + escapeHtml(totalMarks) + ')'],
      ['Start Time (IST)', escapeHtml(startIst)],
      ['Completed Time (IST)', escapeHtml(endIst)],
      ['Time Taken vs Allotted', escapeHtml(timeTakenStr) + ' (Allotted: ' + escapeHtml(durationMins) + ' mins)'],
      ['Proctoring Tab-Switch Warnings', tabWarnings > 0 ? ('<span style="color:#be123c; font-weight:800;">' + escapeHtml(tabWarnings) + ' warning(s) logged</span>') : '<span style="color:#065f46; font-weight:700;">0 (Clean Session)</span>']
    ]);

  // 3. Section-by-Section Evaluation Breakdown
  var sections = payload.sectionResults || [];
  if (sections.length > 0) {
    bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">3. Section-by-Section Evaluation Breakdown</h3>' +
      '<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:16px;">' +
      '<thead><tr style="background:#001A9C; color:#ffffff; text-align:left;">' +
      '<th style="padding:8px 10px; border:1px solid #001A9C;">Section / Competency</th>' +
      '<th style="padding:8px 10px; border:1px solid #001A9C; text-align:center;">Qs</th>' +
      '<th style="padding:8px 10px; border:1px solid #001A9C; text-align:center;">Correct</th>' +
      '<th style="padding:8px 10px; border:1px solid #001A9C; text-align:center;">Score</th>' +
      '<th style="padding:8px 10px; border:1px solid #001A9C; text-align:center;">%</th>' +
      '<th style="padding:8px 10px; border:1px solid #001A9C; text-align:center;">STEN</th>' +
      '</tr></thead><tbody>';

    for (var s = 0; s < sections.length; s++) {
      var sec = sections[s];
      var sTot = Number(sec.totalQuestions) || 0;
      var sScore = Number(sec.score) || 0;
      var sPct = sTot > 0 ? Math.round((sScore / sTot) * 100) : 0;
      var sSten = Math.min(10, Math.max(1, Math.round((sPct / 100) * 9 + 1)));
      var sBg = s % 2 === 0 ? '#f8fafc' : '#ffffff';
      bodyHtml += '<tr style="background:' + sBg + ';">' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; font-weight:600;">' + escapeHtml(sec.sectionName || 'General') + '</td>' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; text-align:center;">' + escapeHtml(sTot) + '</td>' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; text-align:center;">' + escapeHtml(sec.correctAnswers || 0) + '</td>' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' + escapeHtml(sScore) + '/' + escapeHtml(sTot) + '</td>' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; text-align:center; font-weight:700; color:#001A9C;">' + escapeHtml(sPct) + '%</td>' +
        '<td style="padding:7px 10px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' + escapeHtml(sSten) + '/10</td>' +
        '</tr>';
    }
    bodyHtml += '</tbody></table>';
  }

  // 4. Overall Standing Across ALL 3 Standardized Assessments
  var progress = buildAllModulesProgress(ss, cand.Candidate_ID, payload);
  bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">4. Candidate Cumulative Progress Across All 3 Tests (' + progress.completedCount + '/3 Completed)</h3>' +
    '<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:16px;">' +
    '<thead><tr style="background:#1e293b; color:#ffffff; text-align:left;">' +
    '<th style="padding:8px 10px; border:1px solid #1e293b;">Assessment Module</th>' +
    '<th style="padding:8px 10px; border:1px solid #1e293b; text-align:center;">Set Taken</th>' +
    '<th style="padding:8px 10px; border:1px solid #1e293b; text-align:center;">Status</th>' +
    '<th style="padding:8px 10px; border:1px solid #1e293b; text-align:center;">Score</th>' +
    '</tr></thead><tbody>';

  for (var m = 0; m < progress.rows.length; m++) {
    var modRow = progress.rows[m];
    var isCurrent = String(modRow.assessmentId) === String(assessmentId);
    var mBg = isCurrent ? '#eff6ff' : (m % 2 === 0 ? '#ffffff' : '#f8fafc');
    bodyHtml += '<tr style="background:' + mBg + ';">' +
      '<td style="padding:8px 10px; border:1px solid #e2e8f0; font-weight:' + (isCurrent ? '800' : '600') + ';">' +
        escapeHtml(modRow.assessmentName) + (isCurrent ? ' <span style="color:#001A9C; font-size:10px;">(JUST COMPLETED)</span>' : '') +
      '</td>' +
      '<td style="padding:8px 10px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' +
        (modRow.setCode && modRow.setCode !== '-' ? escapeHtml(formatSetLabel(modRow.setCode)) : '-') +
      '</td>' +
      '<td style="padding:8px 10px; border:1px solid #e2e8f0; text-align:center;">' + escapeHtml(modRow.status) + '</td>' +
      '<td style="padding:8px 10px; border:1px solid #e2e8f0; text-align:center; font-weight:800; color:#001A9C;">' +
        (modRow.score !== null ? (escapeHtml(modRow.score) + '/' + escapeHtml(modRow.totalMarks) + ' (' + escapeHtml(modRow.percentage) + '%)') : 'Not Taken') +
      '</td>' +
      '</tr>';
  }
  bodyHtml += '<tr style="background:#dbeafe; font-weight:800;">' +
    '<td colspan="3" style="padding:9px 10px; border:1px solid #93c5fd; color:#1e3a8a;">Cumulative Combined Score (Across All 3 Modules)</td>' +
    '<td style="padding:9px 10px; border:1px solid #93c5fd; text-align:center; color:#001A9C; font-size:13px;">' + escapeHtml(progress.totalEarned) + ' / 90 (' + escapeHtml(progress.overallOutOf90Pct) + '%)</td>' +
    '</tr></tbody></table>';

  // 5. Qualitative Strengths & Development Areas
  var strengths = payload.strengths || [];
  var devAreas = payload.developmentAreas || [];
  if (strengths.length > 0 || devAreas.length > 0) {
    bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">5. Psychometric Evaluation Insights</h3>' +
      '<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:16px;"><tr>' +
      '<td style="width:50%; vertical-align:top; padding:12px; background:#ecfdf5; border:1px solid #a7f3d0;">' +
      '<div style="font-weight:800; color:#065f46; margin-bottom:6px;">Key Strengths</div><ul style="margin:0; padding-left:16px; color:#064e3b;">' +
      strengths.map(function(x) { return '<li style="margin-bottom:4px;">' + escapeHtml(x) + '</li>'; }).join('') +
      '</ul></td>' +
      '<td style="width:50%; vertical-align:top; padding:12px; background:#eff6ff; border:1px solid #bfdbfe;">' +
      '<div style="font-weight:800; color:#1e3a8a; margin-bottom:6px;">Development Opportunities</div><ul style="margin:0; padding-left:16px; color:#1e40af;">' +
      devAreas.map(function(x) { return '<li style="margin-bottom:4px;">' + escapeHtml(x) + '</li>'; }).join('') +
      '</ul></td></tr></table>';
  }

  // 6. Question-by-Question Answer Audit (Q1-Q30)
  var qBreakdown = payload.questionBreakdown || [];
  if (qBreakdown.length > 0) {
    bodyHtml += '<h3 style="margin:18px 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">6. Complete Question-by-Question Evaluation Sheet (' + qBreakdown.length + ' Questions)</h3>' +
      '<table style="width:100%; border-collapse:collapse; font-size:11px; margin-bottom:16px;">' +
      '<thead><tr style="background:#334155; color:#ffffff;">' +
      '<th style="padding:6px; border:1px solid #334155; text-align:center;">Q#</th>' +
      '<th style="padding:6px; border:1px solid #334155; text-align:left;">ID & Section</th>' +
      '<th style="padding:6px; border:1px solid #334155; text-align:center;">Selected</th>' +
      '<th style="padding:6px; border:1px solid #334155; text-align:center;">Key</th>' +
      '<th style="padding:6px; border:1px solid #334155; text-align:center;">Result</th>' +
      '<th style="padding:6px; border:1px solid #334155; text-align:center;">Marks</th>' +
      '</tr></thead><tbody>';

    for (var q = 0; q < qBreakdown.length; q++) {
      var item = qBreakdown[q];
      var qBg = q % 2 === 0 ? '#ffffff' : '#f8fafc';
      var statusBadge = item.selectedAnswer === '-'
        ? '<span style="color:#64748b;">Skipped</span>'
        : (item.isCorrect
            ? '<span style="color:#065f46; font-weight:800;">Correct</span>'
            : '<span style="color:#be123c; font-weight:700;">Incorrect</span>');
      bodyHtml += '<tr style="background:' + qBg + ';">' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' + escapeHtml(item.number) + '</td>' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0;"><code>' + escapeHtml(item.questionId) + '</code> &bull; ' + escapeHtml(item.sectionName) + '</td>' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' + escapeHtml(item.selectedAnswer) + '</td>' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:700; color:#001A9C;">' + escapeHtml(item.correctAnswer) + '</td>' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center;">' + statusBadge + '</td>' +
        '<td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:700;">' + escapeHtml(item.marksAwarded) + '</td>' +
        '</tr>';
    }
    bodyHtml += '</tbody></table>';
  }

  var plainSections = sections.map(function(s) {
    var st = Number(s.totalQuestions) || 0;
    var sc = Number(s.score) || 0;
    return '  - ' + (s.sectionName || 'General') + ': ' + sc + '/' + st + ' (' + (st > 0 ? Math.round((sc / st) * 100) : 0) + '%)';
  }).join('\n');

  var plainBody = 'TRUSTGRID.AI - TEST COMPLETED & EVALUATION ALERT\n' +
    '=================================================\n' +
    'Candidate: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ')\n' +
    'Email: ' + cand.Primary_Email + ' | Mobile: ' + cand.Mobile_Number + '\n' +
    'College: ' + cand.College_Name + ' | Dept: ' + cand.Department + ' | Roll: ' + cand.College_ID_Number + '\n\n' +
    'Test Taken: ' + assessmentName + ' (' + assessmentId + ')\n' +
    'Question Paper Set: ' + setLabel + ' (' + setCode + ')\n' +
    'Final Score: ' + scoreNum + ' / ' + totalMarks + ' (' + pctScore + '%) | STEN ' + overallSten + '/10 | ' + band.label + '\n' +
    'Answered: ' + answeredCount + '/' + totalMarks + ' | Submission: ' + submissionType + ' | ' + retakeLabel + '\n' +
    'Time Taken: ' + timeTakenStr + ' | Completed At: ' + endIst + '\n' +
    'Tab-Switch Warnings: ' + tabWarnings + '\n\n' +
    (plainSections ? ('Section Breakdown:\n' + plainSections + '\n\n') : '') +
    'Cumulative Progress: ' + progress.completedCount + '/3 Tests Completed | Combined Score: ' + progress.totalEarned + '/90 (' + progress.overallOutOf90Pct + '%)\n' +
    'Master Sheet: ' + ss.getUrl();

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #065f46 0%, #001A9C 100%)',
    'Evaluation & Score Alert • Completed',
    cand.Full_Name + ' — ' + scoreNum + '/' + totalMarks + ' (' + pctScore + '%)',
    assessmentName + ' • Paper: ' + setLabel + ' • Completed ' + endIst,
    bodyHtml,
    ss.getUrl()
  );

  return dispatchAdminEmail(ss, {
    alertEmail: payload.alertEmail,
    alertType: 'EVALUATION_COMPLETED',
    candidateId: cand.Candidate_ID,
    candidateName: cand.Full_Name,
    candidateEmail: cand.Primary_Email,
    assessmentId: assessmentId,
    assessmentName: assessmentName,
    setCode: setCode,
    score: scoreNum,
    totalMarks: totalMarks,
    percentage: pctScore,
    subject: subject,
    plainBody: plainBody,
    htmlBody: htmlBody,
    details: 'Completed ' + assessmentName + ' (' + setLabel + ') — Score: ' + scoreNum + '/' + totalMarks + ' (' + pctScore + '%)'
  });
}

/**
 * ALERT 3B: VIDEO PROFILE SUBMISSION & EVALUATION REVIEW ALERT
 * Safe to invoke directly from Apps Script editor (uses sample video review if called with no args).
 */
function sendVideoEvaluationAlertEmail(ss, evalInfo) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  if (!evalInfo || typeof evalInfo !== 'object') {
    var sampleCand = getDefaultSampleCandidate();
    evalInfo = {
      mode: 'EVALUATED',
      candidateId: sampleCand.Candidate_ID,
      candidate: sampleCand,
      videoId: 'VID_SAMPLE_001',
      videoTitle: 'Distributed Systems Architecture Overview (Sample Pitch)',
      videoUrl: 'https://drive.google.com/file/d/sample-video-preview/view',
      status: 'REVIEWED',
      reviewedBy: 'ADM_001 (Poojasri)',
      comments: 'Excellent clarity, structured STAR articulation, and concise delivery within 2 minutes.'
    };
  }
  var cand = resolveCandidateForAlert(ss, evalInfo.candidateId, evalInfo.candidate);
  var isEvaluated = evalInfo.mode === 'EVALUATED';
  var badge = isEvaluated ? 'Evaluation Completed Alert • Video' : 'Video Submission Ready for Evaluation';
  var subject = isEvaluated
    ? ('[TRUSTGRID.AI] Evaluation Alert: ' + cand.Full_Name + ' — Video ' + evalInfo.status)
    : ('[TRUSTGRID.AI] Video Submitted for Evaluation: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ')');

  var bodyHtml = '<h3 style="margin:0 0 10px; font-size:14px; color:#001A9C; text-transform:uppercase; letter-spacing:0.6px;">Candidate & Video Evaluation Details</h3>' +
    buildKeyValueRows([
      ['Candidate Name', '<strong>' + escapeHtml(cand.Full_Name) + '</strong> (' + escapeHtml(cand.Candidate_ID) + ')'],
      ['Email & Mobile', escapeHtml(cand.Primary_Email) + ' &bull; ' + escapeHtml(cand.Mobile_Number)],
      ['College & Department', escapeHtml(cand.College_Name) + ' — ' + escapeHtml(cand.Department)],
      ['Video Title', escapeHtml(evalInfo.videoTitle || 'Candidate Video Profile')],
      ['Video URL', evalInfo.videoUrl ? ('<a href="' + escapeHtml(evalInfo.videoUrl) + '" style="color:#001A9C;">' + escapeHtml(evalInfo.videoUrl) + '</a>') : 'N/A'],
      ['Evaluation Status', '<strong>' + escapeHtml(evalInfo.status || 'PENDING') + '</strong>'],
      ['Reviewed By', escapeHtml(evalInfo.reviewedBy || 'Awaiting Evaluator')],
      ['Evaluation Comments', escapeHtml(evalInfo.comments || 'N/A')],
      ['Timestamp', escapeHtml(formatIstTimestamp(new Date()))]
    ]);

  var plainBody = 'TRUSTGRID.AI - EVALUATION ALERT\n' +
    'Candidate: ' + cand.Full_Name + ' (' + cand.Candidate_ID + ')\n' +
    'Video: ' + (evalInfo.videoTitle || 'Video Profile') + '\n' +
    'URL: ' + (evalInfo.videoUrl || 'N/A') + '\n' +
    'Status: ' + (evalInfo.status || '') + '\n' +
    'Reviewer: ' + (evalInfo.reviewedBy || 'N/A') + '\n' +
    'Comments: ' + (evalInfo.comments || 'N/A') + '\n' +
    'Master Sheet: ' + ss.getUrl();

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #4338ca 0%, #001A9C 100%)',
    badge,
    cand.Full_Name + ' — ' + (evalInfo.status || 'Video Evaluation'),
    (evalInfo.videoTitle || 'AI Video Profile') + ' • ' + formatIstTimestamp(new Date()),
    bodyHtml,
    ss.getUrl()
  );

  return dispatchAdminEmail(ss, {
    alertEmail: evalInfo.alertEmail,
    alertType: 'VIDEO_EVALUATION',
    candidateId: cand.Candidate_ID,
    candidateName: cand.Full_Name,
    candidateEmail: cand.Primary_Email,
    assessmentName: 'Video Evaluation: ' + (evalInfo.videoTitle || 'Video Profile'),
    subject: subject,
    plainBody: plainBody,
    htmlBody: htmlBody,
    details: 'Video status: ' + evalInfo.status + (evalInfo.comments ? (' — ' + evalInfo.comments) : '')
  });
}

function sendCustomEvaluationAlertEmail(ss, payload) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  if (!payload || typeof payload !== 'object') {
    var sampleCand = getDefaultSampleCandidate();
    payload = {
      candidateId: sampleCand.Candidate_ID,
      candidate: sampleCand,
      evaluationTitle: 'Candidate Evaluation Summary (Sample)',
      scoreSummary: '26/30 (87%) — Recommended',
      evaluatorId: 'ADM_001 (Poojasri)',
      feedback: 'Strong analytical clarity and structured communication.'
    };
  }
  var cand = resolveCandidateForAlert(ss, payload.candidateId, payload.candidate);
  var evalTitle = payload.evaluationTitle || 'Candidate Evaluation Completed';
  var subject = '[TRUSTGRID.AI] Evaluation Alert: ' + cand.Full_Name + ' — ' + evalTitle;
  var bodyHtml = buildKeyValueRows([
    ['Candidate', escapeHtml(cand.Full_Name) + ' (' + escapeHtml(cand.Candidate_ID) + ')'],
    ['Email', escapeHtml(cand.Primary_Email)],
    ['Evaluation', escapeHtml(evalTitle)],
    ['Score / Decision', escapeHtml(payload.scoreSummary || payload.recommendation || 'Completed')],
    ['Evaluator', escapeHtml(payload.evaluatorId || 'ADM_001')],
    ['Feedback', escapeHtml(payload.feedback || payload.comments || 'N/A')],
    ['Timestamp', escapeHtml(formatIstTimestamp(new Date()))]
  ]);

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #0f766e 0%, #001A9C 100%)',
    'Evaluation Alert',
    cand.Full_Name + ' — ' + evalTitle,
    formatIstTimestamp(new Date()),
    bodyHtml,
    ss.getUrl()
  );

  return dispatchAdminEmail(ss, {
    alertEmail: payload.alertEmail,
    alertType: 'EVALUATION_COMPLETED',
    candidateId: cand.Candidate_ID,
    candidateName: cand.Full_Name,
    candidateEmail: cand.Primary_Email,
    assessmentName: evalTitle,
    subject: subject,
    plainBody: 'Evaluation Alert for ' + cand.Full_Name + ': ' + evalTitle + ' — ' + (payload.scoreSummary || '') + '\n' + (payload.feedback || ''),
    htmlBody: htmlBody,
    details: evalTitle
  });
}

/**
 * TEST & AUTHORIZATION UTILITY
 * Run testAdminEmailAlerts() once from Apps Script editor to authorize MailApp
 * and verify instant delivery to poojasri.trustgrid@gmail.com.
 */
function sendTestAdminEmailAlert(ss, recipientEmail) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  var target = getAdminAlertEmail({ alertEmail: recipientEmail });
  var subject = '[TRUSTGRID.AI] Alert System Verification — Active for ' + target;
  var bodyHtml = '' +
    '<p style="font-size:14px; line-height:1.6; color:#334155; margin-top:0;">Your automated TRUSTGRID.AI email alert system is <strong>LIVE &amp; VERIFIED</strong>. All user events will now be emailed directly to <strong>' + escapeHtml(target) + '</strong>:</p>' +
    buildKeyValueRows([
      ['1. Registration Alert', 'Fires instantly when any candidate registers (personal, college, 10th/12th, CGPA, entrance exams).'],
      ['2. Exam Taking Alert', 'Fires the moment a candidate starts any assessment (includes Test Name & Paper Set: SET A / B / C).'],
      ['3. Evaluation & Score Alert', 'Fires immediately once completed (includes Final Score, %, STEN, Test Name, Paper Set, Section Breakdown, All-3-Test Standing & Q1-Q30 Answer Audit).'],
      ['4. Video Evaluation Alert', 'Fires on video profile submission and admin evaluation reviews.'],
      ['Connected Spreadsheet', '<code>' + escapeHtml(ss.getId()) + '</code>'],
      ['Verified At', escapeHtml(formatIstTimestamp(new Date()))]
    ]);

  var htmlBody = buildEmailWrapper(
    'linear-gradient(135deg, #001A9C 0%, #059669 100%)',
    'Alert Engine Active',
    'TRUSTGRID.AI Email Alerts Verified',
    'All Registration, Exam Taking, and Evaluation alerts will be delivered to ' + target,
    bodyHtml,
    ss.getUrl()
  );

  var res = dispatchAdminEmail(ss, {
    alertEmail: target,
    alertType: 'TEST_ALERT',
    candidateId: 'SYSTEM_TEST',
    candidateName: 'Alert Verification Test',
    candidateEmail: target,
    subject: subject,
    plainBody: 'TRUSTGRID.AI Email Alert System is ACTIVE and verified for ' + target + ' at ' + formatIstTimestamp(new Date()),
    htmlBody: htmlBody,
    details: 'Manual verification email triggered'
  });

  return {
    recipient: res.recipient,
    deliveryStatus: res.deliveryStatus,
    remainingDailyQuota: (function() { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return null; } })(),
    message: res.deliveryStatus === 'SENT'
      ? ('Test alert email delivered successfully to ' + res.recipient + '!')
      : ('Failed to send email: ' + res.error)
  };
}

/**
 * SEND ALL 6 FULL-FIDELITY TEST ALERT MAILS (ZERO DB POLLUTION)
 * Sends one live preview of EVERY alert type & EVERY test/set to poojasri.trustgrid@gmail.com:
 *   1. Registration Alert (Personal, College, 10th/12th, CGPA, GATE)
 *   2. Exam Taking Alert (Assessment 1: Aptitude — SET A Started)
 *   3. Evaluation & Score Alert — Assessment 1: Aptitude (SET A)
 *   4. Evaluation & Score Alert — Assessment 2: Test of Comprehension (SET B)
 *   5. Evaluation & Score Alert — Assessment 3: Emotional Intelligence & SJT (SET C)
 *   6. Video Profile Evaluation Alert (Reviewed & Evaluated)
 */
function sendAllTestAdminEmails(ss, recipientEmail) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }
  var target = getAdminAlertEmail({ alertEmail: recipientEmail });
  var nowIso = new Date().toISOString();
  var startAptIso = new Date(Date.now() - 22 * 60 * 1000).toISOString();
  var deadlineIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  var sampleCandidate = {
    Candidate_ID: 'CAN_SAMPLE_001',
    Registration_Date: nowIso,
    Full_Name: 'Aarav Sharma (Sample Test Alert)',
    Primary_Email: 'aarav.sharma.sample@college.edu',
    Secondary_Email: 'aarav.alt@gmail.com',
    Email: 'aarav.sharma.sample@college.edu',
    Mobile_Number: '+91 98765 43210',
    WhatsApp_Number: '+91 98765 43210',
    Date_of_Birth: '2004-05-14',
    Gender: 'MALE',
    College_Name: 'National Institute of Technology',
    Department: 'Computer Science & Engineering',
    Degree: 'B.Tech',
    Academic_Year: '4th Year',
    Current_Semester: 'Semester 7',
    College_ID_Number: 'NIT-2022-CS-041',
    Registration_Status: 'APPROVED',
    Profile_Status: 'PROFILE_COMPLETED'
  };

  var results = [];

  // 1. Registration Alert
  var r1 = sendRegistrationAlertEmail(ss, sampleCandidate, {
    alertEmail: target,
    registrationSource: 'SAMPLE_TEST_ALERT_SUITE',
    academicSummary: {
      overallCGPA: 9.14,
      percentage10th: 95,
      maths10th: 98,
      science10th: 94,
      english10th: 92,
      percentage12th: 94,
      maths12th: 97,
      physics12th: 95,
      chemistry12th: 91,
      english12th: 90
    },
    entranceExams: [
      { Examination_Name: 'JEE_MAIN', Examination_Year: '2022', Percentile: 99.12, Rank: 8420 },
      { Examination_Name: 'GATE', Examination_Year: '2026', Score: 815, Percentile: 99.45, Rank: 218 }
    ]
  });
  results.push({ step: '1. Registration Alert', status: r1.deliveryStatus, error: r1.error });

  // 2. Exam Taking Alert (Assessment 1 — SET A)
  var r2 = sendExamStartedAlertEmail(ss, {
    Attempt_ID: 'ATT_SAMPLE_APT_01',
    Candidate_ID: sampleCandidate.Candidate_ID,
    Assessment_ID: 'ASM_APTITUDE',
    Set_Code: 'SET_A',
    Start_Timestamp: nowIso,
    End_Timestamp_Deadline: deadlineIso,
    Duration_Seconds: 1800,
    Total_Questions: 30,
    Total_Marks: 30,
    Retake_Number: 0
  }, {
    alertEmail: target,
    candidate: sampleCandidate,
    assessmentName: 'Assessment 1: Aptitude Assessment',
    setCode: 'SET_A',
    durationMinutes: 30
  });
  results.push({ step: '2. Exam Taking Alert (Aptitude • SET A)', status: r2.deliveryStatus, error: r2.error });

  function makeSampleQuestions(prefix, sections) {
    var list = [];
    for (var i = 0; i < 30; i++) {
      var isCorrect = i < 26;
      var sec = sections[i % sections.length];
      list.push({
        number: i + 1,
        questionId: prefix + '_' + String(i + 1).padStart(2, '0'),
        sectionName: sec,
        selectedAnswer: isCorrect ? 'A' : (i === 29 ? '-' : 'B'),
        correctAnswer: 'A',
        isCorrect: isCorrect,
        marksAwarded: isCorrect ? 1 : 0
      });
    }
    return list;
  }

  // 3. Evaluation & Score Alert — Assessment 1: Aptitude (SET A)
  var r3 = sendExamCompletedEvaluationAlertEmail(ss, {
    alertEmail: target,
    attemptId: 'ATT_SAMPLE_APT_01',
    candidateId: sampleCandidate.Candidate_ID,
    candidate: sampleCandidate,
    assessmentId: 'ASM_APTITUDE',
    assessmentName: 'Assessment 1: Aptitude Assessment',
    setCode: 'SET_A',
    retakeNumber: 0,
    submissionType: 'MANUAL',
    startTimestamp: startAptIso,
    endTimestamp: nowIso,
    durationMinutes: 30,
    timeTakenSeconds: 1320,
    totalQuestions: 30,
    answeredQuestions: 29,
    unansweredQuestions: 1,
    score: 26,
    totalMarks: 30,
    percentageScore: 87,
    sectionResults: [
      { sectionName: 'Quantitative Aptitude', totalQuestions: 10, correctAnswers: 9, score: 9 },
      { sectionName: 'Logical & Analytical Reasoning', totalQuestions: 10, correctAnswers: 9, score: 9 },
      { sectionName: 'Verbal & Data Interpretation', totalQuestions: 10, correctAnswers: 8, score: 8 }
    ],
    strengths: [
      'Robust quantitative reasoning and systematic problem decomposition',
      'Strong inductive and deductive logical accuracy under timed constraints'
    ],
    developmentAreas: [
      'Accelerate speed on multi-tier data interpretation matrices'
    ],
    questionBreakdown: makeSampleQuestions('APT_A', ['Quantitative Aptitude', 'Logical Reasoning', 'Data Interpretation']),
    allModulesSummary: [
      { assessmentId: 'ASM_APTITUDE', assessmentName: 'Assessment 1: Aptitude Assessment', status: 'COMPLETED', setCode: 'SET_A', score: 26, totalMarks: 30, percentage: 87 },
      { assessmentId: 'ASM_COMPREHENSION', assessmentName: 'Assessment 2: Test of Comprehension', status: 'NOT_TAKEN', setCode: '-', score: null, totalMarks: 30, percentage: null },
      { assessmentId: 'ASM_EI_SITUATIONAL', assessmentName: 'Assessment 3: Emotional Intelligence & Situational Reaction', status: 'NOT_TAKEN', setCode: '-', score: null, totalMarks: 30, percentage: null }
    ],
    tabSwitchWarnings: 0
  });
  results.push({ step: '3. Test 1 Completed & Evaluated (Aptitude • SET A • 26/30)', status: r3.deliveryStatus, error: r3.error });

  // 4. Evaluation & Score Alert — Assessment 2: Test of Comprehension (SET B)
  var r4 = sendExamCompletedEvaluationAlertEmail(ss, {
    alertEmail: target,
    attemptId: 'ATT_SAMPLE_CMP_02',
    candidateId: sampleCandidate.Candidate_ID,
    candidate: sampleCandidate,
    assessmentId: 'ASM_COMPREHENSION',
    assessmentName: 'Assessment 2: Test of Comprehension',
    setCode: 'SET_B',
    retakeNumber: 0,
    submissionType: 'MANUAL',
    startTimestamp: startAptIso,
    endTimestamp: nowIso,
    durationMinutes: 30,
    timeTakenSeconds: 1510,
    totalQuestions: 30,
    answeredQuestions: 30,
    unansweredQuestions: 0,
    score: 25,
    totalMarks: 30,
    percentageScore: 83,
    sectionResults: [
      { sectionName: 'Passage 1 (Inference & Main Idea)', totalQuestions: 10, correctAnswers: 9, score: 9 },
      { sectionName: 'Passage 2 (Critical Analysis)', totalQuestions: 10, correctAnswers: 8, score: 8 },
      { sectionName: 'Passage 3 (Vocabulary & Synthesis)', totalQuestions: 10, correctAnswers: 8, score: 8 }
    ],
    strengths: [
      'High textual synthesis across 1,500+ word technical passages',
      'Accurate contextual inference and authorial tone detection'
    ],
    developmentAreas: [
      'Refine pacing on dense sociotechnical counter-arguments'
    ],
    questionBreakdown: makeSampleQuestions('CMP_B', ['Passage 1', 'Passage 2', 'Passage 3']),
    allModulesSummary: [
      { assessmentId: 'ASM_APTITUDE', assessmentName: 'Assessment 1: Aptitude Assessment', status: 'COMPLETED', setCode: 'SET_A', score: 26, totalMarks: 30, percentage: 87 },
      { assessmentId: 'ASM_COMPREHENSION', assessmentName: 'Assessment 2: Test of Comprehension', status: 'COMPLETED', setCode: 'SET_B', score: 25, totalMarks: 30, percentage: 83 },
      { assessmentId: 'ASM_EI_SITUATIONAL', assessmentName: 'Assessment 3: Emotional Intelligence & Situational Reaction', status: 'NOT_TAKEN', setCode: '-', score: null, totalMarks: 30, percentage: null }
    ],
    tabSwitchWarnings: 1
  });
  results.push({ step: '4. Test 2 Completed & Evaluated (Comprehension • SET B • 25/30)', status: r4.deliveryStatus, error: r4.error });

  // 5. Evaluation & Score Alert — Assessment 3: Emotional Intelligence & SJT (SET C)
  var r5 = sendExamCompletedEvaluationAlertEmail(ss, {
    alertEmail: target,
    attemptId: 'ATT_SAMPLE_EI_03',
    candidateId: sampleCandidate.Candidate_ID,
    candidate: sampleCandidate,
    assessmentId: 'ASM_EI_SITUATIONAL',
    assessmentName: 'Assessment 3: Emotional Intelligence & Situational Reaction',
    setCode: 'SET_C',
    retakeNumber: 0,
    submissionType: 'MANUAL',
    startTimestamp: startAptIso,
    endTimestamp: nowIso,
    durationMinutes: 30,
    timeTakenSeconds: 1185,
    totalQuestions: 30,
    answeredQuestions: 30,
    unansweredQuestions: 0,
    score: 27,
    totalMarks: 30,
    percentageScore: 90,
    sectionResults: [
      { sectionName: 'Empathy & Stakeholder Alignment', totalQuestions: 10, correctAnswers: 9, score: 9 },
      { sectionName: 'Conflict De-escalation & Teamwork', totalQuestions: 10, correctAnswers: 9, score: 9 },
      { sectionName: 'Ethical Judgment & Ownership', totalQuestions: 10, correctAnswers: 9, score: 9 }
    ],
    strengths: [
      'High emotional self-regulation and constructive conflict resolution',
      'Strong ethical ownership and cross-functional communication'
    ],
    developmentAreas: [
      'Continue documenting architectural trade-offs asynchronously'
    ],
    questionBreakdown: makeSampleQuestions('EI_C', ['Empathy', 'Conflict De-escalation', 'Ethical Judgment']),
    allModulesSummary: [
      { assessmentId: 'ASM_APTITUDE', assessmentName: 'Assessment 1: Aptitude Assessment', status: 'COMPLETED', setCode: 'SET_A', score: 26, totalMarks: 30, percentage: 87 },
      { assessmentId: 'ASM_COMPREHENSION', assessmentName: 'Assessment 2: Test of Comprehension', status: 'COMPLETED', setCode: 'SET_B', score: 25, totalMarks: 30, percentage: 83 },
      { assessmentId: 'ASM_EI_SITUATIONAL', assessmentName: 'Assessment 3: Emotional Intelligence & Situational Reaction', status: 'COMPLETED', setCode: 'SET_C', score: 27, totalMarks: 30, percentage: 90 }
    ],
    tabSwitchWarnings: 0
  });
  results.push({ step: '5. Test 3 Completed & Evaluated (EI & SJT • SET C • 27/30 • Total 78/90)', status: r5.deliveryStatus, error: r5.error });

  // 6. Video Profile Evaluation Alert
  var r6 = sendVideoEvaluationAlertEmail(ss, {
    mode: 'EVALUATED',
    candidateId: sampleCandidate.Candidate_ID,
    candidate: sampleCandidate,
    videoId: 'VID_SAMPLE_001',
    videoTitle: 'Distributed Systems Architecture Overview (Sample Pitch)',
    videoUrl: 'https://drive.google.com/file/d/sample-video-preview/view',
    status: 'REVIEWED',
    reviewedBy: 'ADM_001 (Poojasri)',
    comments: 'Excellent clarity, structured STAR articulation, and concise delivery within 2 minutes.',
    alertEmail: target
  });
  results.push({ step: '6. Video Profile Evaluation Alert (REVIEWED)', status: r6.deliveryStatus, error: r6.error });

  var sentCount = 0;
  for (var idx = 0; idx < results.length; idx++) {
    if (results[idx].status === 'SENT') sentCount++;
  }

  return {
    recipient: target,
    sentCount: sentCount,
    totalCount: results.length,
    results: results,
    remainingDailyQuota: (function() { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return null; } })(),
    message: sentCount === results.length
      ? ('All ' + sentCount + '/' + results.length + ' test alert emails delivered to ' + target + '!')
      : ('Delivered ' + sentCount + '/' + results.length + ' emails. Check MailApp permissions or quota for failures.')
  };
}

function testAdminEmailAlerts() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureDatabaseSheets(ss);
  var result = sendAllTestAdminEmails(ss, ADMIN_ALERT_EMAIL);
  Logger.log(JSON.stringify(result));
  return result;
}

// =========================================================================
// DEDICATED USER TEST & RESULTS TRACKER TAB (DB_16_User_Test_Results)
// Tracks every user currently taking a test (IN_PROGRESS) and automatically
// updates with their exact Marks Scored, Paper Set, Percentage, Section Marks,
// and Cumulative /90 Score once completed — zero duplicates (upserts by Attempt_ID).
// =========================================================================

function upsertUserTestResultRow(ss, info) {
  try {
    if (!ss) {
      ss = SpreadsheetApp.getActiveSpreadsheet();
      ensureDatabaseSheets(ss);
    }
    var sheet = ss.getSheetByName(DB_TABS.USER_TEST_RESULTS);
    if (!sheet) {
      ensureDatabaseSheets(ss, true);
      sheet = ss.getSheetByName(DB_TABS.USER_TEST_RESULTS);
    }
    if (!sheet || !info) return null;

    var attemptId = String(info.attemptId || ('ATT_' + Date.now()));
    var cand = resolveCandidateForAlert(ss, info.candidateId, info.candidate);
    var assessmentId = String(info.assessmentId || '');
    var assessmentName = resolveAssessmentName(ss, assessmentId, info.assessmentName);
    var setCode = info.setCode || 'SET_A';
    var setLabel = formatSetLabel(setCode);
    var status = String(info.status || 'IN_PROGRESS');
    var isCompleted = status === 'COMPLETED' || status === 'TIME_EXPIRED';

    var totalMarks = Number(info.totalMarks) || Number(info.totalQuestions) || 30;
    var totalQuestions = Number(info.totalQuestions) || totalMarks || 30;
    var answeredQuestions = info.answeredQuestions !== undefined && info.answeredQuestions !== ''
      ? Number(info.answeredQuestions)
      : (isCompleted ? totalQuestions : 0);

    var marksScored = isCompleted ? (Number(info.marksScored) || 0) : '';
    var pctNum = isCompleted
      ? (info.percentage !== undefined && info.percentage !== '' ? Number(info.percentage) : (totalMarks > 0 ? Math.round((Number(marksScored) / totalMarks) * 100) : 0))
      : '';
    var bandLabel = isCompleted ? getPerformanceBand(pctNum).label : 'Taking Test';
    var scoreDisplay = isCompleted ? (marksScored + ' / ' + totalMarks) : 'In Progress';
    var pctDisplay = isCompleted ? (pctNum + '%') : '';
    var answeredDisplay = answeredQuestions + ' / ' + totalQuestions;

    // Build compact human-readable section-wise marks summary
    var sectionSummary = '';
    if (Array.isArray(info.sectionResults) && info.sectionResults.length > 0) {
      var parts = [];
      for (var i = 0; i < info.sectionResults.length; i++) {
        var s = info.sectionResults[i];
        var sName = s.sectionName || s.Section_Name || ('Section ' + (i + 1));
        var sScore = s.score !== undefined ? s.score : (s.Score !== undefined ? s.Score : 0);
        var sTot = s.totalQuestions !== undefined ? s.totalQuestions : (s.Total_Questions !== undefined ? s.Total_Questions : 0);
        parts.push(sName + ': ' + sScore + '/' + sTot);
      }
      sectionSummary = parts.join(' | ');
    }

    // Compute cumulative score across all 3 tests once completed
    var cumulativeDisplay = '';
    if (isCompleted) {
      try {
        var progress = buildAllModulesProgress(ss, cand.Candidate_ID, {
          assessmentId: assessmentId,
          assessmentName: assessmentName,
          attemptStatus: status,
          setCode: setCode,
          score: marksScored,
          totalMarks: totalMarks,
          percentageScore: pctNum,
          allModulesSummary: info.allModulesSummary
        });
        cumulativeDisplay = progress.totalEarned + ' / 90 (' + progress.completedCount + '/3 Tests)';
      } catch (e) {}
    }

    // Preserve Started_At_IST from existing IN_PROGRESS row if not passed on completion
    var existingStartIst = '';
    var existingData = sheet.getDataRange().getValues();
    for (var r = 1; r < existingData.length; r++) {
      if (String(existingData[r][1] || '').trim().toLowerCase() === attemptId.trim().toLowerCase()) {
        existingStartIst = String(existingData[r][23] || '');
        break;
      }
    }

    var startedAtIst = info.startTimestamp ? formatIstTimestamp(info.startTimestamp) : (existingStartIst || formatIstTimestamp(new Date()));
    var completedAtIst = isCompleted ? formatIstTimestamp(info.endTimestamp || new Date()) : '';
    var timeTakenDisplay = '';
    if (isCompleted) {
      if (info.timeTakenSeconds !== undefined && info.timeTakenSeconds !== '' && !isNaN(Number(info.timeTakenSeconds))) {
        timeTakenDisplay = formatDurationSeconds(Number(info.timeTakenSeconds));
      } else if (info.startTimestamp && info.endTimestamp) {
        var diffSec = Math.max(0, Math.floor((new Date(info.endTimestamp).getTime() - new Date(info.startTimestamp).getTime()) / 1000));
        if (!isNaN(diffSec)) timeTakenDisplay = formatDurationSeconds(diffSec);
      }
    }

    var row = [
      'UTR_' + attemptId,
      attemptId,
      cand.Candidate_ID,
      safeCellValue(cand.Full_Name),
      safeCellValue(cand.Primary_Email),
      safeCellValue(cand.Mobile_Number),
      safeCellValue(cand.College_Name),
      safeCellValue(cand.Department),
      safeCellValue(cand.College_ID_Number),
      assessmentId,
      safeCellValue(assessmentName),
      setLabel,
      status,
      marksScored,
      totalMarks,
      scoreDisplay,
      pctDisplay,
      bandLabel,
      answeredDisplay,
      safeCellValue(sectionSummary),
      cumulativeDisplay,
      Number(info.tabSwitchWarnings) || 0,
      isCompleted ? String(info.submissionType || 'MANUAL') : '',
      startedAtIst,
      completedAtIst,
      timeTakenDisplay,
      Number(info.retakeNumber) || 0
    ];

    // Upsert by Attempt_ID (column index 1)
    var upsertRes = upsertRowByKey(sheet, 1, attemptId, row);

    // Apply clean status & score color formatting on the updated row
    try {
      var rowNum = upsertRes.rowIndex;
      if (rowNum && rowNum > 1) {
        var statusCell = sheet.getRange(rowNum, 13);
        var scoreCell = sheet.getRange(rowNum, 16);
        if (status === 'COMPLETED') {
          statusCell.setBackground('#d1fae5').setFontColor('#065f46').setFontWeight('bold');
          scoreCell.setFontColor('#001A9C').setFontWeight('bold');
        } else if (status === 'TIME_EXPIRED') {
          statusCell.setBackground('#ffe4e6').setFontColor('#9f1239').setFontWeight('bold');
          scoreCell.setFontColor('#001A9C').setFontWeight('bold');
        } else {
          statusCell.setBackground('#fef3c7').setFontColor('#92400e').setFontWeight('bold');
          scoreCell.setFontColor('#92400e').setFontWeight('bold');
        }
      }
    } catch (fmtErr) {}

    return {
      status: upsertRes.action,
      rowIndex: upsertRes.rowIndex,
      attemptId: attemptId,
      testStatus: status,
      marksScored: marksScored,
      totalMarks: totalMarks
    };
  } catch (err) {
    Logger.log('Failed updating DB_16_User_Test_Results: ' + err.message);
    return null;
  }
}

/**
 * Getter API for DB_16_User_Test_Results (?action=getUserTestResults)
 * Optional query filters: candidateId, assessmentId, status
 */
function getUserTestResultsRecords(ss, filters) {
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  var rows = getSheetDataAsObjects(ss, DB_TABS.USER_TEST_RESULTS);
  if (!filters) return rows;

  return rows.filter(function(r) {
    if (filters.candidateId && String(r.Candidate_ID) !== String(filters.candidateId)) return false;
    if (filters.assessmentId && String(r.Assessment_ID) !== String(filters.assessmentId)) return false;
    if (filters.status && String(r.Test_Status).toUpperCase() !== String(filters.status).toUpperCase()) return false;
    return true;
  });
}

/**
 * ONE-CLICK BACKFILL UTILITY (Safe to run directly from Apps Script editor dropdown!)
 * Populates DB_16_User_Test_Results from all existing rows in DB_8_Assessment_Attempts,
 * DB_1_Candidates, and DB_10_Assessment_Results without duplicating any rows.
 */
function syncUserTestResultsSheet(ss) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss, true);
  }
  var attempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS);
  var allResults = getSheetDataAsObjects(ss, DB_TABS.RESULTS);
  var syncedCount = 0;

  for (var i = 0; i < attempts.length; i++) {
    var att = attempts[i];
    if (!att.Attempt_ID) continue;

    var secRows = allResults.filter(function(r) {
      return String(r.Attempt_ID) === String(att.Attempt_ID) && String(r.Section_Name) !== 'Overall Composite';
    });

    var status = String(att.Attempt_Status || 'IN_PROGRESS');
    var totalMarks = Number(att.Total_Marks) || 30;
    var scoreNum = Number(att.Score) || 0;
    var pctNum = totalMarks > 0 ? Math.round((scoreNum / totalMarks) * 100) : 0;

    upsertUserTestResultRow(ss, {
      attemptId: att.Attempt_ID,
      candidateId: att.Candidate_ID,
      assessmentId: att.Assessment_ID,
      setCode: att.Set_Code || 'SET_A',
      status: status,
      marksScored: scoreNum,
      totalMarks: totalMarks,
      totalQuestions: Number(att.Total_Questions) || 30,
      answeredQuestions: Number(att.Answered_Questions) || 0,
      percentage: pctNum,
      sectionResults: secRows,
      tabSwitchWarnings: 0,
      submissionType: att.Submission_Type || 'MANUAL',
      startTimestamp: att.Start_Timestamp || '',
      endTimestamp: att.End_Timestamp || '',
      retakeNumber: Number(att.Retake_Number) || 0
    });
    syncedCount++;
  }

  Logger.log('Synced ' + syncedCount + ' records into DB_16_User_Test_Results.');
  return {
    status: 'USER_TEST_RESULTS_SYNCED',
    tabName: DB_TABS.USER_TEST_RESULTS,
    syncedCount: syncedCount
  };
}

// =========================================================================
// SETS, BATCHES, ANSWER DRAFTS AND COMBINED READS
// The administrator's batches are kept here, so candidates see them on any computer.
// =========================================================================

/** When the app's server received the request. Later retries keep the first time. */
function receivedAt_(payload) {
  var time = new Date((payload && payload.serverReceivedAt) || Date.now());
  return isNaN(time.getTime()) ? new Date() : time;
}

/** Dates and times are stored as text, but someone may have typed them into the sheet. */
function dateText_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, 'Asia/Kolkata', 'yyyy-MM-dd');
  return String(value || '').trim();
}

function timeText_(value) {
  var match = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i.exec(String(value || ''));
  if (!match) return '';
  var hours = Number(match[1]) % (match[3] ? 12 : 24);
  if (match[3] && match[3].toUpperCase() === 'PM') hours += 12;
  return ('0' + hours).slice(-2) + ':' + match[2];
}

/** The moment of a date and time in India, which has no daylight saving. */
function indiaTime_(date, time) {
  return new Date(date + 'T' + time + ':00+05:30').getTime();
}

function timestampText_(value) {
  return value instanceof Date ? value.toISOString() : String(value || '');
}

function getBatches_(ss) {
  var sheet = ss.getSheetByName(DB_TABS.BATCHES);
  if (!sheet || sheet.getLastRow() < 2) return [];
  // A typed time is read as displayed, because its stored date is in the year 1899.
  var shown = sheet.getDataRange().getDisplayValues();
  var startColumn = shown[0].indexOf('Start_Time');
  var endColumn = shown[0].indexOf('End_Time');
  return getSheetDataAsObjects(ss, DB_TABS.BATCHES).map(function (row, i) {
    return {
      Batch_ID: String(row.Batch_ID),
      Batch_Name: String(row.Batch_Name),
      Laboratory_Name: String(row.Laboratory_Name || ''),
      Maximum_Capacity: Number(row.Maximum_Capacity) || 0,
      Set_Code: String(row.Set_Code || 'SET_A'),
      Assessment_Date: dateText_(row.Assessment_Date),
      Start_Time: timeText_(shown[i + 1][startColumn]),
      End_Time: timeText_(shown[i + 1][endColumn]),
      // Batches from before 6.1 have no end date and close on the day they open.
      End_Date: dateText_(row.End_Date) > dateText_(row.Assessment_Date) ? dateText_(row.End_Date) : dateText_(row.Assessment_Date),
      Status: String(row.Status || 'INACTIVE'),
      Created_At: timestampText_(row.Created_At),
      Updated_At: timestampText_(row.Updated_At)
    };
  }).filter(function (batch) { return batch.Batch_ID; });
}

function getBatchCandidates_(ss) {
  return getSheetDataAsObjects(ss, DB_TABS.BATCH_CANDIDATES).filter(function (row) { return row.Candidate_ID; })
    .map(function (row) {
      return Object.assign({}, row, {
        Batch_ID: String(row.Batch_ID),
        Candidate_ID: String(row.Candidate_ID),
        Attendance_Status: String(row.Attendance_Status || 'NOT_MARKED'),
        Assigned_At: timestampText_(row.Assigned_At)
      });
    });
}

function findBatch_(ss, batchId) {
  var batch = getBatches_(ss).filter(function (item) { return item.Batch_ID === String(batchId); })[0];
  if (!batch) throw refuse_('This batch was not found in the Google Sheet.');
  return batch;
}

/** Sets with plain text dates. Config_JSON holds the settings of the three papers. */
function getSets_(ss) {
  return getSheetDataAsObjects(ss, DB_TABS.ASSESSMENT_SETS).filter(function (row) { return row.Set_ID; })
    .map(function (row) {
      return Object.assign({}, row, {
        Set_ID: String(row.Set_ID),
        Set_Code: String(row.Set_Code),
        Set_Name: String(row.Set_Name),
        Version: Number(row.Version) || 1,
        Available_From: dateText_(row.Available_From),
        Available_To: dateText_(row.Available_To),
        Config_JSON: String(row.Config_JSON || '')
      });
    });
}

function readJson_(text, fallback) {
  try {
    return JSON.parse(text) || fallback;
  } catch (e) {
    return fallback;
  }
}

/** The paper settings of a set, by assessment. Empty for a set that uses the standard settings. */
function setConfig_(ss, setCode) {
  var set = getSets_(ss).filter(function (item) { return item.Set_Code === String(setCode); })[0];
  return readJson_(set && set.Config_JSON, {});
}

/** The minutes per assessment that a set asks for. */
function setDurations_(ss, setCode) {
  var config = setConfig_(ss, setCode);
  var durations = {};
  Object.keys(ASSESSMENT_TITLES).forEach(function (id) {
    var minutes = Number(config[id] && config[id].durationMinutes);
    if (minutes > 0) durations[id] = minutes;
  });
  return durations;
}

/** A paper must not change while someone is answering it. */
function refuseWhileRunning_(ss, setCode, assessmentId) {
  var isRunning = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).some(function (row) {
    return String(row.Attempt_Status) === 'IN_PROGRESS' && String(row.Set_Code || 'SET_A') === setCode &&
      (!assessmentId || String(row.Assessment_ID) === assessmentId) &&
      new Date(row.End_Timestamp_Deadline).getTime() > Date.now() - 5 * 60000;
  });
  if (isRunning) throw refuse_('A candidate is taking this set now. Change it after they have finished.');
}

function checkSetConfig_(config) {
  Object.keys(config).forEach(function (id) {
    if (!ASSESSMENT_TITLES[id]) throw refuse_('The set settings name an unknown assessment.');
    var paper = config[id];
    var isWhole = function (value, low, high) { return Number(value) >= low && Number(value) <= high && Number(value) % 1 === 0; };
    if (paper.questionCount && !isWhole(paper.questionCount, 1, 200)) throw refuse_('The number of questions must be between 1 and 200.');
    if (!isWhole(paper.durationMinutes, 1, 300)) throw refuse_('The duration must be between 1 and 300 minutes.');
    if (!(Number(paper.marksPerQuestion) > 0 && Number(paper.marksPerQuestion) <= 100)) throw refuse_('Marks per question must be between 0 and 100.');
    if (paper.passPercent !== null && paper.passPercent !== undefined) {
      if (id === 'ASM_EI_SITUATIONAL') throw refuse_('The psychometric assessment has no pass mark.');
      if (!(paper.passPercent >= 0 && paper.passPercent <= 100)) throw refuse_('The pass mark must be between 0 and 100 percent.');
    }
  });
}

function saveAssessmentSetRecord(ss, set) {
  var code = String(set.Set_Code || '').trim().toUpperCase();
  if (!/^SET_[A-Z0-9_]+$/.test(code)) throw refuse_('The set code is not valid.');
  var existing = getSets_(ss).filter(function (item) { return item.Set_Code === code; })[0];
  if (existing && set.Set_ID && existing.Set_ID !== String(set.Set_ID)) throw refuse_('That set code is already used.');
  var from = String(set.Available_From || '');
  var to = String(set.Available_To || '');
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (from && to && to < from)) {
    throw refuse_('The dates on which this set is available are not valid.');
  }
  var now = new Date().toISOString();
  var fields = {
    Set_ID: existing ? existing.Set_ID : String(set.Set_ID || code),
    Set_Code: code,
    Set_Name: safeCellValue(set.Set_Name || code),
    Description: safeCellValue(set.Description || ''),
    Status: set.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    Created_At: set.Created_At || now,
    Updated_At: now
  };
  // An older app sends none of these, and must not erase them.
  if (set.Available_From !== undefined) fields.Available_From = from ? "'" + from : '';
  if (set.Available_To !== undefined) fields.Available_To = to ? "'" + to : '';
  if (!existing) fields.Version = 1;
  var isNewConfig = set.Config_JSON !== undefined && String(set.Config_JSON || '') !== (existing ? existing.Config_JSON : '');
  var before = isNewConfig && existing ? setDurations_(ss, code) : {};
  if (isNewConfig) {
    var config = set.Config_JSON ? readJson_(set.Config_JSON, null) : {};
    if (!config) throw refuse_('The set settings could not be read.');
    checkSetConfig_(config);
    if (existing) refuseWhileRunning_(ss, code);
    fields.Config_JSON = set.Config_JSON ? JSON.stringify(config) : '';
  }
  upsertObject_(ss.getSheetByName(DB_TABS.ASSESSMENT_SETS), ['Set_ID'], fields);
  if (isNewConfig && existing) updateDurations_(ss, code, before, setDurations_(ss, code));
  return { status: 'SET_SAVED', Set_Code: code };
}

/** Passes a new duration on to tests that nobody has started. Extra time given to one person stays. */
function updateDurations_(ss, setCode, before, after) {
  var sheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(String);
  var at = function (name) { return headers.indexOf(name); };
  for (var i = 1; i < data.length; i++) {
    var id = String(data[i][at('Assessment_ID')]);
    if (String(data[i][at('Set_Code')]) !== setCode || String(data[i][at('Assignment_Status')]) !== 'SCHEDULED') continue;
    if (Number(data[i][at('Duration_Minutes')]) !== (before[id] || 30)) continue;
    sheet.getRange(i + 1, at('Duration_Minutes') + 1).setValue(after[id] || 30);
  }
}

/** Keeps the settings, the questions and the answer key of a set as they are now. */
function saveSetVersionRecord(ss, payload) {
  var code = String(payload.setCode || '');
  var set = getSets_(ss).filter(function (item) { return item.Set_Code === code; })[0];
  if (!set) throw refuse_('This set was not found in the Google Sheet.');
  var questions = payload.questions || [];
  if (questions.length === 0) throw refuse_('This set has no questions, so there is nothing to keep.');
  var text = JSON.stringify(questions);
  if (text.length > 48000) throw refuse_('This set has too many questions for one version.');
  var known = getSheetDataAsObjects(ss, DB_TABS.SET_VERSIONS).filter(function (row) { return String(row.Set_Code) === code; });
  var version = known.length === 0 ? 1 : Math.max.apply(null, known.map(function (row) { return Number(row.Version) || 0; })) + 1;
  upsertObject_(ss.getSheetByName(DB_TABS.SET_VERSIONS), ['Version_ID'], {
    Version_ID: code + '_V' + version,
    Set_Code: code,
    Version: version,
    Note: safeCellValue(payload.note || ''),
    Config_JSON: set.Config_JSON,
    Questions_JSON: text,
    Saved_By: safeCellValue(payload.adminId || ''),
    Saved_At: new Date().toISOString()
  });
  upsertObject_(ss.getSheetByName(DB_TABS.ASSESSMENT_SETS), ['Set_ID'], { Set_ID: set.Set_ID, Version: version });
  return { status: 'VERSION_SAVED', version: version };
}

function saveBatchRecord(ss, batch) {
  var id = String(batch.Batch_ID || '').trim();
  var capacity = Number(batch.Maximum_Capacity);
  var date = String(batch.Assessment_Date || '');
  var start = String(batch.Start_Time || '');
  var end = String(batch.End_Time || '');
  var endDate = String(batch.End_Date || date);
  if (!id || !String(batch.Batch_Name || '').trim()) throw refuse_('A batch needs an ID and a name.');
  if (!(capacity >= 1)) throw refuse_('Maximum capacity must be at least 1.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw refuse_('The assessment date is not valid.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw refuse_('The end date is not valid.');
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || indiaTime_(endDate, end) <= indiaTime_(date, start)) {
    throw refuse_('The end time must be after the start time.');
  }
  var members = getBatchCandidates_(ss).filter(function (row) { return row.Batch_ID === id; });
  if (members.length > capacity) {
    throw refuse_('This batch already has ' + members.length + ' candidates, so its capacity cannot be ' + capacity + '.');
  }

  var now = new Date().toISOString();
  var setCode = String(batch.Set_Code || 'SET_A');
  var previous = getBatches_(ss).filter(function (item) { return item.Batch_ID === id; })[0];
  var set = getSets_(ss).filter(function (item) { return item.Set_Code === setCode; })[0];
  // Closing or renaming a batch must work, whatever happened to its set since.
  var isMoved = !previous || previous.Set_Code !== setCode || previous.Assessment_Date !== date || previous.End_Date !== endDate;
  if (!previous || previous.Set_Code !== setCode) {
    if (!set) throw refuse_('The assessment set of this batch does not exist.');
    if (set.Status !== 'ACTIVE') throw refuse_('This assessment set is not active.');
  }
  if (set && isMoved && ((set.Available_From && date < set.Available_From) || (set.Available_To && endDate > set.Available_To))) {
    throw refuse_(set.Set_Name + ' is available from ' + (set.Available_From || 'any date') + ' to ' + (set.Available_To || 'any date') + '. Choose dates within that time.');
  }
  upsertObject_(ss.getSheetByName(DB_TABS.BATCHES), ['Batch_ID'], {
    Batch_ID: id,
    Batch_Name: safeCellValue(batch.Batch_Name),
    Laboratory_Name: safeCellValue(batch.Laboratory_Name || ''),
    Maximum_Capacity: capacity,
    Set_Code: setCode,
    // The apostrophe keeps these as text. Sheets would otherwise store dates that change with the time zone.
    Assessment_Date: "'" + date,
    Start_Time: "'" + start,
    End_Time: "'" + end,
    End_Date: "'" + endDate,
    Status: batch.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    Created_At: batch.Created_At || now,
    Updated_At: now
  });

  if (members.length > 0) {
    members.forEach(function (row) {
      if (String(row.Assigned_Set) === setCode) return;
      upsertObject_(ss.getSheetByName(DB_TABS.BATCH_CANDIDATES), ['Batch_Candidate_ID'], {
        Batch_Candidate_ID: row.Batch_Candidate_ID,
        Assigned_Set: setCode
      });
    });
    writeAssignments_(ss, members.map(function (row) { return row.Candidate_ID; }), {
      Set_Code: setCode,
      Assessment_Date: date,
      Start_Time: start
    }, previous && previous.Set_Code !== setCode ? Object.assign(standardDurations_(), setDurations_(ss, setCode)) : null);
  }
  return { status: 'BATCH_SAVED', Batch_ID: id };
}

function standardDurations_() {
  var durations = {};
  Object.keys(ASSESSMENT_TITLES).forEach(function (id) { durations[id] = 30; });
  return durations;
}

/** Adds candidates. People already in the batch stay in it. With "move" they may come from another batch. */
function assignCandidatesToBatchRecord(ss, payload) {
  var batch = findBatch_(ss, payload.batchId);
  if (batch.Status !== 'ACTIVE') throw refuse_('Activate the batch before assigning candidates.');
  var ids = (payload.candidateIds || []).map(String).filter(function (id, i, all) { return id && all.indexOf(id) === i; });
  var rows = getBatchCandidates_(ss);
  var batchOf = {};
  rows.forEach(function (row) { batchOf[row.Candidate_ID] = row.Batch_ID; });

  var elsewhere = ids.filter(function (id) { return batchOf[id] && batchOf[id] !== batch.Batch_ID; });
  if (elsewhere.length > 0 && payload.move !== true) throw refuse_('Already in another batch: ' + elsewhere.slice(0, 5).join(', '));
  var added = ids.filter(function (id) { return batchOf[id] !== batch.Batch_ID; });
  var inactive = {};
  getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).forEach(function (row) {
    if (String(row.Account_Status).toUpperCase() === 'INACTIVE') inactive[String(row.Candidate_ID)] = true;
  });
  var closed = added.filter(function (id) { return inactive[id]; });
  if (closed.length > 0) throw refuse_('These candidates are deactivated: ' + closed.slice(0, 5).join(', '));
  var isBusy = elsewhere.length > 0 && getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).some(function (row) {
    return String(row.Attempt_Status) === 'IN_PROGRESS' && elsewhere.indexOf(String(row.Candidate_ID)) !== -1;
  });
  if (isBusy) throw refuse_('One of these candidates is taking an assessment now and cannot be moved.');
  var current = rows.filter(function (row) { return row.Batch_ID === batch.Batch_ID; }).length;
  if (current + added.length > batch.Maximum_Capacity) {
    throw refuse_('This batch has room for ' + (batch.Maximum_Capacity - current) + ' more candidates.');
  }

  elsewhere.forEach(function (id) { removeCandidateFromBatchRecord(ss, { batchId: batchOf[id], candidateId: id }); });
  if (added.length > 0) {
    var now = new Date().toISOString();
    var sheet = ss.getSheetByName(DB_TABS.BATCH_CANDIDATES);
    sheet.getRange(sheet.getLastRow() + 1, 1, added.length, 6).setValues(added.map(function (id) {
      return ['BC_' + batch.Batch_ID + '_' + id, batch.Batch_ID, id, batch.Set_Code, 'NOT_MARKED', now];
    }));
    writeAssignments_(ss, added, batch, Object.assign({}, payload.durations, setDurations_(ss, batch.Set_Code)));
  }
  return { status: 'CANDIDATES_ASSIGNED', added: added.length, total: current + added.length };
}

/** One schedule row per candidate and assessment, written together. Durations are null when only rescheduling. */
function writeAssignments_(ss, candidateIds, batch, durations) {
  var sheet = ss.getSheetByName(DB_TABS.ASSIGNMENTS);
  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(String);
  var column = {};
  headers.forEach(function (name, i) { column[name] = i; });
  var rowOf = {};
  for (var i = 1; i < data.length; i++) {
    rowOf[data[i][column.Candidate_ID] + '|' + data[i][column.Assessment_ID]] = i;
  }

  candidateIds.forEach(function (candidateId) {
    Object.keys(ASSESSMENT_TITLES).forEach(function (assessmentId) {
      var index = rowOf[candidateId + '|' + assessmentId];
      if (index === undefined) {
        if (!durations) return;
        index = data.length;
        data.push(headers.map(function () { return ''; }));
        data[index][column.Assignment_ID] = 'ASN_' + candidateId + '_' + assessmentId;
        data[index][column.Candidate_ID] = candidateId;
        data[index][column.Assessment_ID] = assessmentId;
        data[index][column.Attempt_Allowed] = 1;
        data[index][column.Retake_Approved] = false;
        data[index][column.Assignment_Status] = 'SCHEDULED';
        data[index][column.Approved_By] = 'ADM_001';
      }
      var row = data[index];
      row[column.Scheduled_Date] = batch.Assessment_Date;
      row[column.Scheduled_Start_Time] = batch.Start_Time;
      row[column.Set_Code] = batch.Set_Code;
      if (durations && Number(durations[assessmentId]) > 0) row[column.Duration_Minutes] = Number(durations[assessmentId]);
    });
  });
  if (data.length > 1) {
    sheet.getRange(2, 1, data.length - 1, headers.length).setValues(data.slice(1).map(function (row) { return row.map(keepText_); }));
  }
}

function removeCandidateFromBatchRecord(ss, payload) {
  var candidateId = String(payload.candidateId || '');
  var isTakingTest = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).some(function (row) {
    return String(row.Candidate_ID) === candidateId && String(row.Attempt_Status) === 'IN_PROGRESS';
  });
  if (isTakingTest) throw refuse_('This candidate is taking an assessment now and cannot be removed.');
  var sheet = ss.getSheetByName(DB_TABS.BATCH_CANDIDATES);
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i > 0; i--) {
    if (String(data[i][1]) === String(payload.batchId) && String(data[i][2]) === candidateId) {
      sheet.deleteRow(i + 1);
      return { status: 'CANDIDATE_REMOVED' };
    }
  }
  return { status: 'NOT_FOUND' };
}

/** Marks one candidate, or several with candidateIds. */
function markCandidateAttendanceRecord(ss, payload) {
  var status = String(payload.status || '');
  if (['PRESENT', 'ABSENT', 'NOT_MARKED'].indexOf(status) === -1) throw refuse_('The attendance status is not valid.');
  var ids = (payload.candidateIds || [payload.candidateId]).map(String);
  var sheet = ss.getSheetByName(DB_TABS.BATCH_CANDIDATES);
  var data = sheet.getDataRange().getValues();
  var updated = 0;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1]) === String(payload.batchId) && ids.indexOf(String(data[i][2])) !== -1) {
      sheet.getRange(i + 1, 5).setValue(status);
      updated++;
    }
  }
  return { status: 'ATTENDANCE_SAVED', updated: updated };
}

/** Starting a test shows that the candidate came, unless someone has already marked them. */
function markPresentOnStart_(ss, candidateId) {
  var row = getBatchCandidates_(ss).filter(function (item) { return item.Candidate_ID === String(candidateId); })[0];
  if (row && row.Attendance_Status === 'NOT_MARKED') {
    markCandidateAttendanceRecord(ss, { batchId: row.Batch_ID, candidateId: candidateId, status: 'PRESENT' });
  }
}

function getLiveState_(ss) {
  var state = {};
  getSheetDataAsObjects(ss, DB_TABS.ASSESSMENT_MASTER).forEach(function (row) {
    if (row.Assessment_ID) state[row.Assessment_ID] = String(row.Assessment_Status) === 'ACTIVE';
  });
  return state;
}

/** Decides from the sheet whether a candidate may start, whatever their browser shows. */
function decideStart_(ss, attempt, attempts, now) {
  var candidateId = String(attempt.Candidate_ID);
  var assessmentId = String(attempt.Assessment_ID);
  var own = attempts.filter(function (row) {
    return String(row.Candidate_ID) === candidateId && String(row.Assessment_ID) === assessmentId;
  });
  var open = own.filter(function (row) { return String(row.Attempt_Status) === 'IN_PROGRESS'; });
  if (open.length > 0) return { resume: open[open.length - 1] };

  var assignment = getSheetDataAsObjects(ss, DB_TABS.ASSIGNMENTS).filter(function (row) {
    return String(row.Candidate_ID) === candidateId && String(row.Assessment_ID) === assessmentId;
  })[0] || {};
  var isDone = own.some(function (row) {
    return String(row.Attempt_Status) === 'COMPLETED' || String(row.Attempt_Status) === 'TIME_EXPIRED';
  });
  if (isDone && String(assignment.Retake_Approved).toLowerCase() !== 'true') {
    throw refuse_('You have already completed this assessment.');
  }

  var person = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).filter(function (row) { return String(row.Candidate_ID) === candidateId; })[0];
  if (person && String(person.Account_Status).toUpperCase() === 'INACTIVE') {
    throw refuse_('Your access is closed at the moment. Please contact your assessment coordinator.');
  }
  var place = getBatchCandidates_(ss).filter(function (row) { return row.Candidate_ID === candidateId; })[0];
  if (!place) throw refuse_('You have not been assigned to a batch yet. Please contact your assessment coordinator.');
  var batch = findBatch_(ss, place.Batch_ID);
  if (batch.Status !== 'ACTIVE') throw refuse_('Your batch is closed at the moment. Please contact your assessment coordinator.');
  if (getLiveState_(ss)[assessmentId] === false) throw refuse_('This assessment is closed at the moment. Please wait for your assessment coordinator.');
  if (now.getTime() < indiaTime_(batch.Assessment_Date, batch.Start_Time) - 60000) {
    throw refuse_('Your assessment opens on ' + batch.Assessment_Date + ' at ' + batch.Start_Time + '.');
  }
  if (now.getTime() > indiaTime_(batch.End_Date, batch.End_Time) + 60000) {
    throw refuse_('Your assessment window has ended. Please contact your assessment coordinator.');
  }
  if (attempt.Set_Code && String(attempt.Set_Code) !== batch.Set_Code) {
    throw refuse_('Your assessment set has changed. Please open the assessment again.');
  }
  return { setCode: batch.Set_Code, durationMinutes: Number(assignment.Duration_Minutes) || 0 };
}

/** Everything about an attempt except the score, which candidates do not see. */
function publicAttempt_(row) {
  var copy = {};
  [
    'Attempt_ID', 'Candidate_ID', 'Assessment_ID', 'Start_Timestamp', 'End_Timestamp', 'End_Timestamp_Deadline',
    'Duration_Seconds', 'Attempt_Status', 'Total_Questions', 'Answered_Questions', 'Total_Marks',
    'Submission_Type', 'Retake_Number', 'Set_Code', 'Set_Version'
  ].forEach(function (name) { copy[name] = row[name] instanceof Date ? row[name].toISOString() : row[name]; });
  return copy;
}

/** All answers of an attempt in one row. It replaces a row per click while the test runs. */
function saveAnswerDraftRecord(ss, payload) {
  var attempt = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).filter(function (row) {
    return String(row.Attempt_ID) === String(payload.attemptId);
  })[0];
  if (attempt && String(attempt.Attempt_Status) !== 'IN_PROGRESS') return { status: 'ATTEMPT_CLOSED' };
  var savedAt = String(payload.savedAt || new Date().toISOString());
  var existing = getSheetDataAsObjects(ss, DB_TABS.ANSWER_DRAFTS).filter(function (row) {
    return String(row.Attempt_ID) === String(payload.attemptId);
  })[0];
  if (existing && timestampText_(existing.Saved_At) > savedAt) return { status: 'NEWER_ANSWERS_KEPT' };

  var answers = {};
  Object.keys(payload.answers || {}).forEach(function (questionId) {
    if (/^[ABCD]$/.test(String(payload.answers[questionId]))) answers[questionId] = payload.answers[questionId];
  });
  upsertObject_(ss.getSheetByName(DB_TABS.ANSWER_DRAFTS), ['Attempt_ID'], {
    Attempt_ID: payload.attemptId,
    Candidate_ID: payload.candidateId,
    Assessment_ID: payload.assessmentId,
    Answers_JSON: JSON.stringify(answers),
    Answered_Count: Object.keys(answers).length,
    Saved_At: savedAt
  });
  return { status: 'ANSWERS_SAVED', answered: Object.keys(answers).length };
}

function deleteRowsByKey_(sheet, column, key) {
  if (!sheet) return;
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i > 0; i--) {
    if (String(data[i][column]) === String(key)) sheet.deleteRow(i + 1);
  }
}

/** Copies the submitted answers to DB_9 in one write, then removes the draft. */
function storeFinalAnswers_(ss, payload) {
  var breakdown = payload.questionBreakdown || [];
  if (breakdown.length > 0) {
    var sheet = ss.getSheetByName(DB_TABS.RESPONSES);
    var lastRow = sheet.getLastRow();
    var saved = {};
    if (lastRow > 1) {
      // Attempts from an earlier version already have a row for each answer.
      sheet.getRange(2, 2, lastRow - 1, 4).getValues().forEach(function (row, i) {
        if (String(row[0]) === String(payload.attemptId)) saved[String(row[3])] = i + 2;
      });
    }
    var answeredAt = payload.endTimestamp || new Date().toISOString();
    var added = [];
    breakdown.forEach(function (item) {
      var answer = /^[ABCD]$/.test(String(item.selectedAnswer)) ? item.selectedAnswer : '';
      if (saved[item.questionId]) {
        sheet.getRange(saved[item.questionId], 6, 1, 2).setValues([[answer, Number(item.marksAwarded) || 0]]);
        return;
      }
      added.push([
        'RSP_' + payload.attemptId + '_' + item.questionId, payload.attemptId, payload.candidateId,
        payload.assessmentId, item.questionId, answer, Number(item.marksAwarded) || 0, answeredAt
      ]);
    });
    if (added.length > 0) sheet.getRange(lastRow + 1, 1, added.length, 8).setValues(added);
  }
  deleteRowsByKey_(ss.getSheetByName(DB_TABS.ANSWER_DRAFTS), 0, payload.attemptId);
}

/** After a reset, the old result no longer counts in the trackers. */
function forgetAttempt_(ss, attemptId) {
  deleteRowsByKey_(ss.getSheetByName(DB_TABS.ANSWER_DRAFTS), 0, attemptId);
  var sheet = ss.getSheetByName(DB_TABS.USER_TEST_RESULTS);
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1]) === attemptId) sheet.getRange(i + 1, 13).setValue('RESET');
  }
}

function getEditedQuestions_(ss) {
  return getSheetDataAsObjects(ss, DB_TABS.QUESTION_BANK).filter(function (row) { return row.Question_ID; })
    .map(function (row) {
      var question = Object.assign({}, row);
      ['Question_Text', 'Option_A', 'Option_B', 'Option_C', 'Option_D', 'Explanation'].forEach(function (name) {
        // An earlier version let Sheets turn an option such as 10:30 into a date. The app keeps its own text then.
        question[name] = row[name] instanceof Date || row[name] === undefined || row[name] === null ? '' : String(row[name]);
      });
      delete question.Option_Weights;
      try {
        if (row.Option_Weights) question.Option_Weights = JSON.parse(row.Option_Weights);
      } catch (e) {}
      return question;
    });
}

/** What one candidate needs: their batch, their attempts without scores, and their saved answers. */
function getCandidatePortalRecord(ss, candidateId) {
  var id = String(candidateId || '');
  var isOwn = function (row) { return String(row.Candidate_ID) === id; };
  var place = getBatchCandidates_(ss).filter(isOwn)[0] || null;
  var batch = place
    ? getBatches_(ss).filter(function (item) { return item.Batch_ID === place.Batch_ID; })[0] || null
    : null;
  var attempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).filter(isOwn).map(publicAttempt_);
  var drafts = {};
  getSheetDataAsObjects(ss, DB_TABS.ANSWER_DRAFTS).filter(isOwn).forEach(function (row) {
    try {
      drafts[row.Attempt_ID] = JSON.parse(row.Answers_JSON);
    } catch (e) {}
  });
  var set = batch && getSets_(ss).filter(function (item) { return item.Set_Code === batch.Set_Code; })[0];
  var person = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).filter(isOwn)[0] || {};
  return {
    accountStatus: String(person.Account_Status).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    serverTime: new Date().toISOString(),
    set: set ? { Set_ID: set.Set_ID, Set_Code: set.Set_Code, Set_Name: set.Set_Name, Status: set.Status, Version: set.Version, Config_JSON: set.Config_JSON } : null,
    batch: batch,
    batchCandidate: place,
    liveState: getLiveState_(ss),
    assignments: getAssignments_(ss).filter(isOwn),
    attempts: attempts,
    drafts: drafts,
    questions: batch
      ? getEditedQuestions_(ss).filter(function (row) {
          // An archived row may hold only the ID of a question that the app was delivered with.
          // Rows from an earlier version have no set. The app knows it from the question ID.
          return row.Question_Status === 'ARCHIVED' || !row.Set_Code || String(row.Set_Code) === batch.Set_Code;
        }).map(function (row) {
          // The answer key stays here. scoreOnServer_ marks these questions.
          ['Correct_Answer', 'Option_Weights', 'Explanation', 'Topic_Tags', 'Source'].forEach(function (name) { delete row[name]; });
          return row;
        })
      : []
  };
}

function getAssignments_(ss) {
  return getSheetDataAsObjects(ss, DB_TABS.ASSIGNMENTS).filter(function (row) { return row.Assessment_ID; })
    .map(function (row) {
      return Object.assign({}, row, {
        Candidate_ID: String(row.Candidate_ID),
        Scheduled_Date: dateText_(row.Scheduled_Date),
        Scheduled_Start_Time: row.Scheduled_Start_Time instanceof Date ? '' : String(row.Scheduled_Start_Time),
        Retake_Approved: String(row.Retake_Approved).toLowerCase() === 'true'
      });
    });
}

/** Everything the administrator portal shows, in one request. */
function getAdminSnapshotRecord(ss) {
  var answered = {};
  getSheetDataAsObjects(ss, DB_TABS.ANSWER_DRAFTS).forEach(function (row) {
    answered[row.Attempt_ID] = Number(row.Answered_Count) || 0;
  });
  var attempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).filter(function (row) { return row.Attempt_ID; })
    .map(function (row) {
      var attempt = publicAttempt_(row);
      attempt.Score = Number(row.Score) || 0;
      attempt.Tab_Switch_Warnings = Number(row.Tab_Switch_Warnings) || 0;
      attempt.Late_Seconds = Number(row.Late_Seconds) || 0;
      if (attempt.Attempt_Status === 'IN_PROGRESS') attempt.Answered_Questions = answered[row.Attempt_ID] || 0;
      return attempt;
    });
  var candidates = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).filter(function (row) { return row.Candidate_ID; });
  candidates.forEach(function (row) {
    row.Candidate_ID = String(row.Candidate_ID);
    row.Date_of_Birth = dateText_(row.Date_of_Birth);
    ['Full_Name', 'Primary_Email', 'Mobile_Number', 'WhatsApp_Number', 'College_ID_Number'].forEach(function (name) {
      row[name] = String(row[name] === undefined ? '' : row[name]);
    });
  });
  return {
    serverTime: new Date().toISOString(),
    version: SCRIPT_VERSION,
    candidates: candidates,
    liveState: getLiveState_(ss),
    sets: getSets_(ss),
    logins: getLogins_(ss),
    batches: getBatches_(ss),
    batchCandidates: getBatchCandidates_(ss),
    assignments: getAssignments_(ss),
    attempts: attempts,
    results: getSheetDataAsObjects(ss, DB_TABS.RESULTS).filter(function (row) {
      return row.Attempt_ID && String(row.Section_Name) !== 'Overall Composite';
    }),
    questions: getEditedQuestions_(ss)
  };
}

// =========================================================================
// CANDIDATE IMPORT, SERVER SCORING, AI QUESTIONS, AGENTS & MESSAGES (6.1)
// =========================================================================

/** The first and last sign-in of each candidate, from the audit log. */
function getLogins_(ss) {
  var logins = {};
  getSheetDataAsObjects(ss, DB_TABS.AUDIT_LOG).forEach(function (row) {
    if (String(row.Action) !== 'CANDIDATE_LOGIN') return;
    var id = String(row.User_ID);
    var time = timestampText_(row.Timestamp);
    var login = logins[id] = logins[id] || { first: time, last: time, count: 0 };
    login.count++;
    if (time < login.first) login.first = time;
    if (time > login.last) login.last = time;
  });
  return logins;
}

/**
 * Adds many candidates in one write. Someone with a known email keeps their ID and every stored
 * value; only empty cells are filled in, and they can be marked as shortlisted.
 */
function importCandidatesRecord(ss, payload) {
  var list = payload.candidates || [];
  if (list.length === 0 || list.length > 50) throw refuse_('Between 1 and 50 candidates can be added at a time.');
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(String);
  var column = {};
  headers.forEach(function (name, i) { column[name] = i; });
  var rowOfEmail = {};
  var isIdUsed = {};
  for (var i = 1; i < data.length; i++) {
    isIdUsed[String(data[i][column.Candidate_ID])] = true;
    var known = String(data[i][column.Primary_Email]).trim().toLowerCase();
    if (known && rowOfEmail[known] === undefined) rowOfEmail[known] = i;
  }
  var now = new Date().toISOString();
  var fillable = ['Full_Name', 'Mobile_Number', 'WhatsApp_Number', 'Date_of_Birth', 'College_Name', 'Department', 'Degree', 'Academic_Year', 'College_ID_Number'];
  var added = [];
  var results = list.map(function (person, index) {
    var email = String(person.Primary_Email || '').trim().toLowerCase();
    if (!isValidEmailAddress_(email) || !String(person.Full_Name || '').trim()) {
      return { email: email, status: 'REFUSED', message: 'The name or email address is missing or not valid.' };
    }
    var at = rowOfEmail[email];
    if (at === 'NEW') return { email: email, status: 'REFUSED', message: 'This email address is in the file twice.' };
    if (at !== undefined) {
      var changes = {};
      fillable.forEach(function (name) {
        if (person[name] && String(data[at][column[name]]).trim() === '') changes[name] = name === 'Date_of_Birth' ? "'" + person[name] : keepText_(safeCellValue(person[name]));
      });
      if (person.Application_Status === 'SHORTLISTED') changes.Application_Status = 'SHORTLISTED';
      if (Object.keys(changes).length > 0) {
        changes.Last_Updated = now;
        applyFieldsByHeader_(sheet, at + 1, changes);
      }
      return { email: email, status: 'EXISTING', Candidate_ID: String(data[at][column.Candidate_ID]) };
    }
    var id = String(person.Candidate_ID || '').trim();
    for (var n = 0; !id || isIdUsed[id]; n++) id = 'CAN_' + new Date().getFullYear() + '_' + (Date.now() + index + n).toString(36).toUpperCase();
    isIdUsed[id] = true;
    rowOfEmail[email] = 'NEW';
    var fields = {
      Candidate_ID: id,
      Registration_Date: now,
      Primary_Email: email,
      Registration_Status: 'APPROVED',
      Profile_Status: 'REGISTERED',
      Approval_Date: now,
      Approved_By: 'ADM_001',
      Account_Status: 'ACTIVE',
      Application_Status: person.Application_Status === 'SHORTLISTED' ? 'SHORTLISTED' : 'REGISTERED',
      Last_Updated: now
    };
    fillable.forEach(function (name) { fields[name] = keepText_(safeCellValue(person[name] || '')); });
    fields.WhatsApp_Number = fields.WhatsApp_Number || fields.Mobile_Number;
    if (person.Date_of_Birth) fields.Date_of_Birth = "'" + person.Date_of_Birth;
    if (person.centralCandidateId) fields['Central Candidate ID'] = String(person.centralCandidateId);
    added.push(headers.map(function (name) { return fields[name] === undefined ? '' : fields[name]; }));
    return { email: email, status: 'CREATED', Candidate_ID: id };
  });
  if (added.length > 0) sheet.getRange(sheet.getLastRow() + 1, 1, added.length, headers.length).setValues(added);
  refreshAdminDashboardSafe(ss);
  // Which of them have a sign-in account, as reported by the app's server.
  results.forEach(function (row) { row.account = (payload.accounts || {})[row.email] || ''; });
  return { status: 'CANDIDATES_IMPORTED', results: results };
}

/** Activates, deactivates, shortlists or approves several candidates. Their records stay. */
function setCandidateStatusRecord(ss, payload) {
  var allowed = {
    Account_Status: ['ACTIVE', 'INACTIVE'],
    Application_Status: ['SHORTLISTED', 'REGISTERED']
  };
  var changes = { Last_Updated: new Date().toISOString() };
  if (payload.accountStatus) changes.Account_Status = payload.accountStatus;
  if (payload.applicationStatus) changes.Application_Status = payload.applicationStatus;
  Object.keys(allowed).forEach(function (name) {
    if (changes[name] && allowed[name].indexOf(changes[name]) === -1) throw refuse_('This status is not valid.');
  });
  var ids = (payload.candidateIds || []).map(String);
  var sheet = ss.getSheetByName(DB_TABS.CANDIDATES);
  var data = sheet.getDataRange().getValues();
  var updated = 0;
  for (var i = 1; i < data.length; i++) {
    if (ids.indexOf(String(data[i][0])) === -1) continue;
    applyFieldsByHeader_(sheet, i + 1, changes);
    updated++;
  }
  return { status: 'STATUS_SAVED', updated: updated };
}

/**
 * Marks every question whose answer key is in the sheet. The browser of a candidate does not have
 * that key. Questions that the app was delivered with keep the marks the app gave them.
 */
function scoreOnServer_(ss, payload) {
  var seen = {};
  var answers = (payload.questionBreakdown || []).filter(function (item) {
    var isNew = item && item.questionId && !seen[item.questionId];
    if (isNew) seen[item.questionId] = true;
    return isNew;
  });
  if (answers.length === 0) return payload;
  var keys = {};
  getEditedQuestions_(ss).forEach(function (row) {
    if (seen[row.Question_ID] && /^[ABCD]$/.test(String(row.Correct_Answer))) keys[row.Question_ID] = row;
  });
  if (Object.keys(keys).length === 0) return payload;

  var isPsychometric = payload.assessmentId === 'ASM_EI_SITUATIONAL';
  var paper = setConfig_(ss, payload.setCode || 'SET_A')[payload.assessmentId] || {};
  var sections = {};
  var order = [];
  var score = 0;
  var total = 0;
  var answered = 0;
  answers = answers.map(function (item) {
    var key = keys[item.questionId];
    var possible = isPsychometric ? 1 : Number(paper.marksPerQuestion) || (key ? Number(key.Marks) : Number(item.marks)) || 1;
    var answer = /^[ABCD]$/.test(String(item.selectedAnswer)) ? item.selectedAnswer : '';
    var given = Math.min(Math.max(Number(item.marksAwarded) || 0, 0), possible);
    var isCorrect = item.isCorrect === true;
    if (key) {
      var weight = isPsychometric && key.Option_Weights ? Number(key.Option_Weights[answer]) || 1 : 0;
      isCorrect = Boolean(answer) && (weight ? weight >= 4 : answer === key.Correct_Answer);
      given = !answer ? 0 : weight ? (weight >= 4 ? 1 : weight >= 3 ? 0.75 : weight >= 2 ? 0.5 : 0.25) : isCorrect ? possible : 0;
    }
    var name = (key && key.Section_Name) || item.sectionName || 'General';
    if (!sections[name]) {
      sections[name] = { sectionName: name, totalQuestions: 0, correctAnswers: 0, score: 0, totalMarks: 0 };
      order.push(name);
    }
    sections[name].totalQuestions++;
    sections[name].totalMarks += possible;
    sections[name].score += given;
    if (isCorrect) sections[name].correctAnswers++;
    if (answer) answered++;
    score += given;
    total += possible;
    return Object.assign({}, item, { isCorrect: isCorrect, marksAwarded: given, correctAnswer: key ? key.Correct_Answer : item.correctAnswer });
  });
  var round = function (value) { return Math.round(value * 10) / 10; };
  return Object.assign({}, payload, {
    questionBreakdown: answers,
    sectionResults: order.map(function (name) { return Object.assign({}, sections[name], { score: round(sections[name].score) }); }),
    totalQuestions: answers.length,
    answeredQuestions: answered,
    unansweredQuestions: answers.length - answered,
    score: round(score),
    totalMarks: total,
    percentageScore: total > 0 ? Math.round((round(score) / total) * 100) : 0
  });
}

/** What the stored answers of each submitted attempt add up to, to compare with its score. */
function getScoreCheckRecord(ss) {
  var sums = {};
  getSheetDataAsObjects(ss, DB_TABS.RESPONSES).forEach(function (row) {
    var item = sums[row.Attempt_ID] = sums[row.Attempt_ID] || { marks: 0, answered: 0, questions: 0 };
    item.marks += Number(row.Marks_Awarded) || 0;
    item.questions++;
    if (/^[ABCD]$/.test(String(row.Selected_Answer))) item.answered++;
  });
  return { attempts: sums };
}

// --- AI AGENTS ---

/** Every agent prepares work for a person. None of them publishes, sends, or selects a candidate. */
var AI_AGENTS = [
  { Agent_ID: 'QUESTION_GENERATION', Agent_Name: 'Question Generation Agent', Uses_AI: true },
  { Agent_ID: 'QUESTION_VALIDATION', Agent_Name: 'Question Validation Agent', Uses_AI: true },
  { Agent_ID: 'SET_GENERATION', Agent_Name: 'Assessment Set Generation Agent', Uses_AI: false },
  { Agent_ID: 'CANDIDATE_MANAGEMENT', Agent_Name: 'Candidate Management Agent', Uses_AI: false },
  { Agent_ID: 'EVALUATION', Agent_Name: 'Evaluation Agent', Uses_AI: false },
  { Agent_ID: 'COMMUNICATION', Agent_Name: 'Communication Agent', Uses_AI: false },
  { Agent_ID: 'REPORTING', Agent_Name: 'Reporting Agent', Uses_AI: false }
];

function getAgents_(ss) {
  var saved = {};
  getSheetDataAsObjects(ss, DB_TABS.AI_AGENTS).forEach(function (row) { saved[row.Agent_ID] = row; });
  return AI_AGENTS.map(function (agent) {
    var row = saved[agent.Agent_ID] || {};
    return Object.assign({}, agent, {
      Status: row.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Settings: readJson_(row.Settings_JSON, {}),
      Updated_At: timestampText_(row.Updated_At)
    });
  });
}

function requireActiveAgent_(ss, agentId) {
  var agent = getAgents_(ss).filter(function (item) { return item.Agent_ID === agentId; })[0];
  if (!agent) throw refuse_('This agent does not exist.');
  if (agent.Status !== 'ACTIVE') throw refuse_('The ' + agent.Agent_Name + ' is switched off.');
}

function saveAgentRecord(ss, payload) {
  var isKnown = AI_AGENTS.some(function (item) { return item.Agent_ID === payload.agentId; });
  if (!isKnown) throw refuse_('This agent does not exist.');
  var text = JSON.stringify(payload.settings || {});
  if (/api.?key|secret|token"|password/i.test(text)) throw refuse_('Keys and passwords do not belong in agent settings. Set them on the server.');
  upsertObject_(ss.getSheetByName(DB_TABS.AI_AGENTS), ['Agent_ID'], {
    Agent_ID: payload.agentId,
    Status: payload.agentStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    Settings_JSON: text,
    Updated_By: safeCellValue(payload.adminId || ''),
    Updated_At: new Date().toISOString()
  });
  return { status: 'AGENT_SAVED', agentId: payload.agentId };
}

function saveAgentRunRecord(ss, run) {
  var isKnown = AI_AGENTS.some(function (item) { return item.Agent_ID === run.Agent_ID; });
  if (!run.Run_ID || !isKnown) throw refuse_('The agent run is not complete.');
  var fields = {};
  SCHEMAS.DB_24_AI_Agent_Runs.forEach(function (name) {
    if (run[name] !== undefined && run[name] !== null) fields[name] = safeCellValue(run[name]);
  });
  fields.Status = run.Status === 'FAILED' ? 'FAILED' : 'SUCCESS';
  // Approval is a separate step, so a run never arrives approved.
  fields.Approval_Status = run.Approval_Status === 'PENDING' ? 'PENDING' : 'NOT_NEEDED';
  delete fields.Approved_By;
  delete fields.Approved_At;
  upsertObject_(ss.getSheetByName(DB_TABS.AGENT_RUNS), ['Run_ID'], fields);
  return { status: 'RUN_SAVED', Run_ID: run.Run_ID };
}

function reviewAgentRunRecord(ss, payload) {
  var decision = payload.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  var run = getSheetDataAsObjects(ss, DB_TABS.AGENT_RUNS).filter(function (row) { return String(row.Run_ID) === String(payload.runId); })[0];
  if (!run) throw refuse_('This run was not found in the Google Sheet.');
  if (String(run.Approval_Status) !== 'PENDING') throw refuse_('This run has already been decided.');
  upsertObject_(ss.getSheetByName(DB_TABS.AGENT_RUNS), ['Run_ID'], {
    Run_ID: run.Run_ID,
    Approval_Status: decision,
    Approved_By: safeCellValue(payload.adminId || ''),
    Approved_At: new Date().toISOString()
  });
  return { status: 'RUN_' + decision };
}

// --- AI QUESTION DRAFTS ---

/** The same words count as the same question, whatever the punctuation and spaces. */
function questionShape_(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Checks that a person cannot skip. The app shows more of them, as advice. */
function questionProblems_(question, taken) {
  var problems = [];
  var options = ['A', 'B', 'C', 'D'].map(function (key) { return String(question['Option_' + key] || '').trim(); });
  if (!String(question.Question_Text || '').trim()) problems.push('The question is empty.');
  if (options.some(function (text) { return !text; })) problems.push('An option is empty.');
  var different = options.map(function (text) { return text.toLowerCase(); }).filter(function (text, i, all) { return all.indexOf(text) === i; });
  if (different.length < 4) problems.push('Two options are the same.');
  if (!/^[ABCD]$/.test(String(question.Correct_Answer))) problems.push('There is no correct answer.');
  if (!String(question.Explanation || '').trim()) problems.push('There is no explanation.');
  if (!ASSESSMENT_TITLES[question.Assessment_ID]) problems.push('The assessment is not known.');
  if (question.Assessment_ID === 'ASM_EI_SITUATIONAL') {
    var weights = question.Option_Weights || {};
    var isScored = ['A', 'B', 'C', 'D'].every(function (key) { return Number(weights[key]) >= 1 && Number(weights[key]) <= 5; });
    if (!isScored) problems.push('Each option needs a score from 1 to 5.');
  }
  if (taken[questionShape_(question.Question_Text)]) problems.push('The same question is already in the question bank.');
  return problems;
}

function takenQuestions_(ss) {
  var taken = {};
  getEditedQuestions_(ss).forEach(function (row) {
    if (row.Question_Text && row.Question_Status !== 'ARCHIVED') taken[questionShape_(row.Question_Text)] = true;
  });
  return taken;
}

function saveQuestionDraftsRecord(ss, payload) {
  var drafts = payload.drafts || [];
  if (drafts.length === 0 || drafts.length > 50) throw refuse_('Between 1 and 50 drafts can be saved at a time.');
  var known = {};
  getSheetDataAsObjects(ss, DB_TABS.QUESTION_DRAFTS).forEach(function (row) { known[row.Draft_ID] = row; });
  if (drafts.some(function (draft) { return !known[draft.Draft_ID]; })) requireActiveAgent_(ss, 'QUESTION_GENERATION');
  var sheet = ss.getSheetByName(DB_TABS.QUESTION_DRAFTS);
  var now = new Date().toISOString();
  drafts.forEach(function (draft) {
    var before = known[draft.Draft_ID];
    if (!draft.Draft_ID || !draft.Question) throw refuse_('A draft is not complete.');
    if (before && String(before.Status) !== 'DRAFT') throw refuse_('A question that was approved or rejected cannot be changed here.');
    var text = JSON.stringify(draft.Question);
    if (text.length > 48000) throw refuse_('A question is too long.');
    upsertObject_(sheet, ['Draft_ID'], {
      Draft_ID: draft.Draft_ID,
      Run_ID: draft.Run_ID || (before && before.Run_ID) || '',
      Assessment_ID: draft.Question.Assessment_ID,
      Set_Code: draft.Question.Set_Code || 'SET_A',
      Status: 'DRAFT',
      Question_JSON: text,
      Check_JSON: JSON.stringify(draft.Check || {}).slice(0, 5000),
      Created_At: before ? timestampText_(before.Created_At) : now,
      Updated_At: now
    });
  });
  return { status: 'DRAFTS_SAVED', saved: drafts.length };
}

/** The only way from an AI draft into the question bank: a person approves it. */
function reviewQuestionDraftRecord(ss, payload) {
  var ids = (payload.draftIds || []).map(String);
  var isApproval = payload.decision === 'APPROVED';
  var expert = String(payload.expertReviewer || '').trim();
  var reviewer = String(payload.adminId || '').trim();
  if (!reviewer) throw refuse_('The reviewer is missing.');
  var drafts = getSheetDataAsObjects(ss, DB_TABS.QUESTION_DRAFTS).filter(function (row) { return ids.indexOf(String(row.Draft_ID)) !== -1; });
  if (drafts.length === 0) throw refuse_('These drafts were not found in the Google Sheet.');
  var taken = takenQuestions_(ss);
  var sheet = ss.getSheetByName(DB_TABS.QUESTION_DRAFTS);
  var now = new Date().toISOString();
  var results = drafts.map(function (row) {
    var id = String(row.Draft_ID);
    if (String(row.Status) !== 'DRAFT') return { draftId: id, status: 'SKIPPED', message: 'This draft has already been decided.' };
    var questionId = '';
    if (isApproval) {
      var question = readJson_(row.Question_JSON, {});
      var problems = questionProblems_(question, taken);
      if (question.Assessment_ID === 'ASM_EI_SITUATIONAL' && expert.length < 3) {
        problems.push('A qualified professional must validate psychometric questions. Enter their name.');
      }
      if (problems.length > 0) return { draftId: id, status: 'REFUSED', message: problems.join(' ') };
      refuseWhileRunning_(ss, String(question.Set_Code || 'SET_A'), question.Assessment_ID);
      questionId = 'AIQ_' + id.replace(/^DRF_/, '');
      createQuestionRecord(ss, Object.assign({}, question, { Question_ID: questionId, Question_Status: 'PUBLISHED', Source: 'AI, approved by ' + reviewer }));
      taken[questionShape_(question.Question_Text)] = true;
    }
    upsertObject_(sheet, ['Draft_ID'], {
      Draft_ID: id,
      Status: isApproval ? 'APPROVED' : 'REJECTED',
      Question_ID: questionId,
      Reviewed_By: safeCellValue(reviewer),
      Reviewed_At: now,
      Review_Note: safeCellValue(payload.note || ''),
      Expert_Reviewer: safeCellValue(isApproval ? expert : ''),
      Updated_At: now
    });
    return { draftId: id, status: isApproval ? 'APPROVED' : 'REJECTED', questionId: questionId };
  });
  return { status: 'DRAFTS_REVIEWED', results: results };
}

// --- INVITATIONS AND REMINDERS ---

/** Script Property CANDIDATE_EMAIL_MODE. Unless it is LIVE, no candidate receives an email. */
function candidateEmailMode_() {
  var mode = '';
  try {
    mode = String(PropertiesService.getScriptProperties().getProperty('CANDIDATE_EMAIL_MODE') || '').toUpperCase();
  } catch (e) {}
  return mode === 'LIVE' ? 'LIVE' : 'TEST';
}

function getMessageSettings_(ss) {
  var row = getSheetDataAsObjects(ss, DB_TABS.CONFIG).filter(function (item) { return String(item.Config_ID) === 'INVITATION_SETTINGS'; })[0];
  return readJson_(row && row.Config_Value, {});
}

function saveMessageSettingsRecord(ss, payload) {
  var settings = payload.settings || {};
  var hours = Number(settings.reminderHours);
  if (settings.reminderHours !== undefined && !(hours >= 1 && hours <= 336)) throw refuse_('Reminders can go out between 1 and 336 hours before the assessment ends.');
  upsertObject_(ss.getSheetByName(DB_TABS.CONFIG), ['Config_ID'], {
    Config_ID: 'INVITATION_SETTINGS',
    Config_Name: 'Invitation and reminder settings',
    Config_Value: safeCellValue(JSON.stringify(settings)),
    Updated_By: safeCellValue(payload.adminId || ''),
    Updated_Date: new Date().toISOString()
  });
  return { status: 'SETTINGS_SAVED' };
}

/** Stores messages for approval. The address always comes from the candidate's own record. */
function prepareMessagesRecord(ss, payload) {
  requireActiveAgent_(ss, 'COMMUNICATION');
  var list = payload.messages || [];
  if (list.length === 0 || list.length > 100) throw refuse_('Between 1 and 100 messages can be prepared at a time.');
  var people = {};
  getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).forEach(function (row) { people[String(row.Candidate_ID)] = row; });
  var batchOf = {};
  getBatchCandidates_(ss).forEach(function (row) { batchOf[row.Candidate_ID] = row.Batch_ID; });
  var earlier = getSheetDataAsObjects(ss, DB_TABS.COMMUNICATIONS);
  var sheet = ss.getSheetByName(DB_TABS.COMMUNICATIONS);
  var now = new Date().toISOString();
  var results = list.map(function (message) {
    var id = String(message.candidateId || '');
    var person = people[id];
    var skip = function (reason) { return { candidateId: id, status: 'SKIPPED', message: reason }; };
    if (!person || !isValidEmailAddress_(person.Primary_Email)) return skip('There is no valid email address.');
    if (String(person.Account_Status).toUpperCase() === 'INACTIVE') return skip('The candidate is deactivated.');
    if (batchOf[id] !== String(message.batchId)) return skip('The candidate is not in this batch.');
    if (!String(message.subject || '').trim() || !String(message.body || '').trim()) return skip('The message is empty.');
    var type = message.type === 'REMINDER' ? 'REMINDER' : 'INVITATION';
    var same = earlier.filter(function (row) {
      return String(row.Candidate_ID) === id && String(row.Batch_ID) === String(message.batchId) && String(row.Message_Type) === type;
    });
    if (type === 'INVITATION' && same.some(function (row) { return String(row.Status) === 'SENT'; })) return skip('The invitation has already been sent.');
    // One that is still waiting is replaced, so nobody receives the same message twice.
    var waiting = same.filter(function (row) { return ['PREPARED', 'APPROVED', 'TEST_NOT_SENT', 'FAILED'].indexOf(String(row.Status)) !== -1; })[0];
    var messageId = waiting ? String(waiting.Message_ID) : 'MSG_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
    upsertObject_(sheet, ['Message_ID'], {
      Message_ID: messageId,
      Message_Type: type,
      Batch_ID: message.batchId,
      Candidate_ID: id,
      Recipient_Email: String(person.Primary_Email).trim().toLowerCase(),
      Subject: safeCellValue(message.subject).slice(0, 200),
      Body: safeCellValue(message.body),
      Status: 'PREPARED',
      Send_After: message.sendAfter ? String(message.sendAfter) : '',
      Prepared_At: now,
      Approved_By: '',
      Approved_At: '',
      Sent_At: '',
      Error: ''
    });
    return { candidateId: id, status: 'PREPARED', messageId: messageId };
  });
  return { status: 'MESSAGES_PREPARED', results: results };
}

function reviewMessagesRecord(ss, payload) {
  var ids = (payload.messageIds || []).map(String);
  var isApproval = payload.decision === 'APPROVED';
  var allowed = isApproval ? ['PREPARED'] : ['PREPARED', 'APPROVED', 'TEST_NOT_SENT', 'FAILED'];
  var sheet = ss.getSheetByName(DB_TABS.COMMUNICATIONS);
  var updated = 0;
  getSheetDataAsObjects(ss, DB_TABS.COMMUNICATIONS).forEach(function (row) {
    if (ids.indexOf(String(row.Message_ID)) === -1 || allowed.indexOf(String(row.Status)) === -1) return;
    upsertObject_(sheet, ['Message_ID'], {
      Message_ID: row.Message_ID,
      Status: isApproval ? 'APPROVED' : 'CANCELLED',
      Approved_By: isApproval ? safeCellValue(payload.adminId || '') : '',
      Approved_At: isApproval ? new Date().toISOString() : ''
    });
    updated++;
  });
  return { status: isApproval ? 'MESSAGES_APPROVED' : 'MESSAGES_CANCELLED', updated: updated };
}

/** Sends approved messages that are due. In test mode it only records that it would have. */
function sendMessagesRecord(ss, payload) {
  requireActiveAgent_(ss, 'COMMUNICATION');
  var ids = payload.messageIds ? payload.messageIds.map(String) : null;
  var isLive = candidateEmailMode_() === 'LIVE';
  var now = Date.now();
  var sheet = ss.getSheetByName(DB_TABS.COMMUNICATIONS);
  var due = getSheetDataAsObjects(ss, DB_TABS.COMMUNICATIONS).filter(function (row) {
    var isChosen = !ids || ids.indexOf(String(row.Message_ID)) !== -1;
    // The timer sends approved messages only. A person can also try a failed one again.
    var states = ids ? ['APPROVED', 'TEST_NOT_SENT', 'FAILED'] : ['APPROVED'];
    var after = new Date(row.Send_After || 0).getTime();
    return isChosen && row.Approved_At && states.indexOf(String(row.Status)) !== -1 && !(after > now);
  }).slice(0, 25);
  var needed = due.length > 0 ? messageRecipients_(ss) : {};
  var counts = { SENT: 0, TEST_NOT_SENT: 0, FAILED: 0, NOT_NEEDED: 0 };
  due.forEach(function (row) {
    var status = 'TEST_NOT_SENT';
    var problem = '';
    var state = needed[String(row.Candidate_ID)];
    if (!state || state.batchId !== String(row.Batch_ID)) {
      status = 'NOT_NEEDED';
      problem = 'The candidate is no longer active in this batch.';
    } else if (String(row.Message_Type) === 'REMINDER' && state.completed >= 3) {
      status = 'NOT_NEEDED';
      problem = 'The candidate has completed all three assessments.';
    } else if (isLive) {
      try {
        MailApp.sendEmail({
          to: String(row.Recipient_Email),
          subject: String(row.Subject),
          body: String(row.Body),
          htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">' + messageHtml_(row.Body) + '</div>',
          name: 'TRUSTGRID.AI Assessments'
        });
        status = 'SENT';
      } catch (err) {
        status = 'FAILED';
        problem = err && err.message ? String(err.message) : String(err);
      }
    }
    // Saved after each message, so an interruption cannot send the earlier ones again.
    upsertObject_(sheet, ['Message_ID'], {
      Message_ID: row.Message_ID,
      Status: status,
      Sent_At: status === 'SENT' ? new Date().toISOString() : '',
      Error: safeCellValue(problem)
    });
    counts[status]++;
  });
  return { status: 'MESSAGES_PROCESSED', mode: isLive ? 'LIVE' : 'TEST', counts: counts };
}

/** Everyone who may receive messages: active candidates, with their batch and finished tests. */
function messageRecipients_(ss) {
  var people = {};
  getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).forEach(function (row) {
    if (String(row.Account_Status).toUpperCase() !== 'INACTIVE') people[String(row.Candidate_ID)] = { batchId: '', completed: 0 };
  });
  getBatchCandidates_(ss).forEach(function (row) { if (people[row.Candidate_ID]) people[row.Candidate_ID].batchId = row.Batch_ID; });
  var seen = {};
  getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).forEach(function (row) {
    var key = row.Candidate_ID + '|' + row.Assessment_ID;
    var isDone = String(row.Attempt_Status) === 'COMPLETED' || String(row.Attempt_Status) === 'TIME_EXPIRED';
    if (!isDone || seen[key] || !people[String(row.Candidate_ID)]) return;
    seen[key] = true;
    people[String(row.Candidate_ID)].completed++;
  });
  return people;
}

function messageHtml_(text) {
  return escapeHtml(String(text || ''))
    .replace(/https?:\/\/[^\s<]+/g, function (url) { return '<a href="' + url + '">' + url + '</a>'; })
    .replace(/\r?\n/g, '<br>');
}

/**
 * Sends approved reminders that are due. For an hourly check, add a time-driven trigger for this
 * function on the Triggers page. Creating it in code would need one more Google permission.
 */
function sendDueMessages() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    // In test mode reminders stay approved, so that they still go out after the change to LIVE.
    if (candidateEmailMode_() === 'LIVE') sendMessagesRecord(SpreadsheetApp.getActiveSpreadsheet(), {});
  } finally {
    lock.releaseLock();
  }
}

/** Drafts, agents, runs, versions and messages. Read when the administrator opens those screens. */
function getAutomationDataRecord(ss) {
  var plain = function (tab) {
    return getSheetDataAsObjects(ss, tab).map(function (row) {
      var copy = {};
      Object.keys(row).forEach(function (name) { copy[name] = timestampText_(row[name]); });
      return copy;
    });
  };
  return {
    serverTime: new Date().toISOString(),
    agents: getAgents_(ss),
    runs: plain(DB_TABS.AGENT_RUNS).filter(function (row) { return row.Run_ID; }).slice(-300).reverse(),
    drafts: plain(DB_TABS.QUESTION_DRAFTS).filter(function (row) { return row.Draft_ID; }).slice(-500).reverse(),
    versions: plain(DB_TABS.SET_VERSIONS).filter(function (row) { return row.Version_ID; }).reverse(),
    messages: plain(DB_TABS.COMMUNICATIONS).filter(function (row) { return row.Message_ID; }).slice(-1000).reverse(),
    messageSettings: getMessageSettings_(ss),
    messageMode: candidateEmailMode_()
  };
}

function getCandidateRecordDetails(ss, candidateId) {
  var isOwn = function (row) { return String(row.Candidate_ID) === String(candidateId); };
  return {
    academic: getSheetDataAsObjects(ss, DB_TABS.ACADEMIC_PROFILE).filter(isOwn),
    exams: getSheetDataAsObjects(ss, DB_TABS.ENTRANCE_EXAMS).filter(isOwn)
  };
}

/**
 * How often each option of each question was chosen in submitted tests.
 * "top" and "bottom" are the higher and lower scoring halves. The app compares them.
 */
function getItemStatisticsRecord(ss) {
  var groups = {};
  getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).forEach(function (row) {
    var status = String(row.Attempt_Status);
    if (status !== 'COMPLETED' && status !== 'TIME_EXPIRED') return;
    var key = row.Assessment_ID + '|' + (row.Set_Code || 'SET_A');
    (groups[key] = groups[key] || []).push({ id: String(row.Attempt_ID), score: Number(row.Score) || 0 });
  });
  var halfOf = {};
  Object.keys(groups).forEach(function (key) {
    var list = groups[key].sort(function (a, b) { return b.score - a.score; });
    var half = Math.floor(list.length / 2);
    list.forEach(function (item, i) {
      halfOf[item.id] = i < half ? 'top' : i >= list.length - half ? 'bottom' : 'middle';
    });
  });
  var items = {};
  getSheetDataAsObjects(ss, DB_TABS.RESPONSES).forEach(function (row) {
    var half = halfOf[String(row.Attempt_ID)];
    if (!half) return;
    var item = items[row.Question_ID] = items[row.Question_ID] || { all: {}, top: {}, bottom: {} };
    var answer = String(row.Selected_Answer || 'NONE');
    item.all[answer] = (item.all[answer] || 0) + 1;
    if (half !== 'middle') item[half][answer] = (item[half][answer] || 0) + 1;
  });
  return { items: items };
}

/** Lists records that need attention. Changes nothing. */
function checkDatabaseHealth(ss) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss, true);
  }
  var issues = [];
  var known = {};
  var emails = {};
  getSheetDataAsObjects(ss, DB_TABS.CANDIDATES).forEach(function (row) {
    if (!row.Candidate_ID) return;
    known[row.Candidate_ID] = true;
    var email = String(row.Primary_Email || '').trim().toLowerCase();
    if (email && emails[email]) issues.push('Two candidates use the same email: ' + emails[email] + ' and ' + row.Candidate_ID);
    if (email) emails[email] = row.Candidate_ID;
  });
  var counts = {};
  getBatchCandidates_(ss).forEach(function (row) {
    counts[row.Batch_ID] = (counts[row.Batch_ID] || 0) + 1;
    if (!known[row.Candidate_ID]) issues.push('Batch ' + row.Batch_ID + ' lists an unknown candidate: ' + row.Candidate_ID);
  });
  getBatches_(ss).forEach(function (batch) {
    if ((counts[batch.Batch_ID] || 0) > batch.Maximum_Capacity) issues.push('Batch ' + batch.Batch_Name + ' is over its capacity.');
    if (!batch.Start_Time || !batch.End_Time || indiaTime_(batch.End_Date, batch.End_Time) <= indiaTime_(batch.Assessment_Date, batch.Start_Time)) issues.push('Batch ' + batch.Batch_Name + ' has no valid time window.');
  });
  getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS).forEach(function (row) {
    var deadline = new Date(row.End_Timestamp_Deadline).getTime();
    if (String(row.Attempt_Status) === 'IN_PROGRESS' && deadline < Date.now() - 5 * 60000) {
      issues.push('Time has ended but nothing was submitted: ' + row.Candidate_ID + ', ' + resolveAssessmentName(ss, row.Assessment_ID));
    }
  });
  return { status: issues.length === 0 ? 'NO_PROBLEMS_FOUND' : 'PROBLEMS_FOUND', issues: issues };
}

function showDatabaseHealth() {
  var report = checkDatabaseHealth();
  SpreadsheetApp.getUi().alert(
    report.issues.length === 0 ? 'No problems found.' : report.issues.slice(0, 25).join('\n')
  );
}


// =========================================================================
// APPS SCRIPT LIVE ADMIN DASHBOARD (SHEET TAB DB_0 + WEB APP HTML UI)
// Shows total registered users, active test takers, completed users, averages,
// and each person's score + paper set across all 3 assessments.
// =========================================================================

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('TRUSTGRID.AI')
      .addItem('Refresh Admin Dashboard (DB_0)', 'refreshAdminDashboard')
      .addItem('Sync User Test Results (DB_16)', 'syncUserTestResultsSheet')
      .addSeparator()
      .addItem('Send All 6 Test Email Alerts', 'testAdminEmailAlerts')
      .addItem('Check Data for Problems', 'showDatabaseHealth')
      .addItem('Setup / Repair All Sheets', 'setupMasterDatabase')
      .addToUi();
  } catch (e) {}
}

function buildDashboardData(ss) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss);
  }

  var candidates = getSheetDataAsObjects(ss, DB_TABS.CANDIDATES);
  var attempts = getSheetDataAsObjects(ss, DB_TABS.ATTEMPTS);
  var utrRows = getSheetDataAsObjects(ss, DB_TABS.USER_TEST_RESULTS);

  // Build candidate map (starts with all registered candidates)
  var userMap = {};
  var orderedIds = [];

  for (var i = 0; i < candidates.length; i++) {
    var c = candidates[i];
    if (!c.Candidate_ID) continue;
    var cid = String(c.Candidate_ID);
    orderedIds.push(cid);
    userMap[cid] = {
      candidateId: cid,
      name: String(c.Full_Name || cid),
      email: String(c.Primary_Email || c.Email || ''),
      mobile: String(c.Mobile_Number || ''),
      college: String(c.College_Name || ''),
      department: String(c.Department || ''),
      rollNumber: String(c.College_ID_Number || ''),
      registeredAt: c.Registration_Date ? formatIstTimestamp(c.Registration_Date) : '',
      modules: {
        ASM_APTITUDE: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' },
        ASM_COMPREHENSION: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' },
        ASM_EI_SITUATIONAL: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' }
      },
      lastActivityRaw: c.Registration_Date || ''
    };
  }

  function applyAttemptEntry(cid, asmId, status, setCode, scoreVal, totalMarksVal, startTs, endTs) {
    if (!cid || !asmId) return;
    if (!userMap[cid]) {
      orderedIds.push(cid);
      userMap[cid] = {
        candidateId: cid,
        name: cid,
        email: '',
        mobile: '',
        college: '',
        department: '',
        rollNumber: '',
        registeredAt: '',
        modules: {
          ASM_APTITUDE: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' },
          ASM_COMPREHENSION: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' },
          ASM_EI_SITUATIONAL: { status: 'NOT_STARTED', set: '-', score: null, totalMarks: 30, percentage: null, scoreDisplay: 'Not Taken', lastTime: '' }
        },
        lastActivityRaw: startTs || endTs || ''
      };
    }

    var mod = userMap[cid].modules[asmId];
    if (!mod) return;

    var st = String(status || 'IN_PROGRESS').toUpperCase();
    if (st === 'SCHEDULED' || st === 'RESET') return; // The administrator reset this attempt.
    var isDone = st === 'COMPLETED' || st === 'TIME_EXPIRED';
    var tm = Number(totalMarksVal) || 30;
    var sc = Number(scoreVal) || 0;
    var pct = tm > 0 ? Math.round((sc / tm) * 100) : 0;
    var setLabel = setCode && setCode !== '-' ? formatSetLabel(setCode) : 'SET A';
    var ts = endTs || startTs || '';

    // Always prefer latest COMPLETED/TIME_EXPIRED over IN_PROGRESS if multiple attempts exist, or latest attempt in order
    if (isDone) {
      mod.status = st;
      mod.set = setLabel;
      mod.score = sc;
      mod.totalMarks = tm;
      mod.percentage = pct;
      mod.scoreDisplay = sc + ' / ' + tm + ' (' + pct + '%)';
      mod.lastTime = ts;
    } else if (mod.status === 'NOT_STARTED' || mod.status === 'IN_PROGRESS') {
      mod.status = 'IN_PROGRESS';
      mod.set = setLabel;
      mod.score = null;
      mod.totalMarks = tm;
      mod.percentage = null;
      mod.scoreDisplay = 'Taking Test';
      mod.lastTime = ts;
    }

    if (ts && (!userMap[cid].lastActivityRaw || String(ts) > String(userMap[cid].lastActivityRaw))) {
      userMap[cid].lastActivityRaw = ts;
    }
  }

  // Merge DB_8_Assessment_Attempts
  for (var a = 0; a < attempts.length; a++) {
    var att = attempts[a];
    applyAttemptEntry(
      String(att.Candidate_ID || ''),
      String(att.Assessment_ID || ''),
      att.Attempt_Status,
      att.Set_Code || 'SET_A',
      att.Score,
      att.Total_Marks || 30,
      att.Start_Timestamp,
      att.End_Timestamp
    );
  }

  // Merge DB_16_User_Test_Results (fills in any user info or latest scores not yet in attempts)
  for (var u = 0; u < utrRows.length; u++) {
    var r = utrRows[u];
    var uCid = String(r.Candidate_ID || '');
    if (uCid && userMap[uCid]) {
      if (!userMap[uCid].name || userMap[uCid].name === uCid) userMap[uCid].name = String(r.User_Name || uCid);
      if (!userMap[uCid].email && r.User_Email) userMap[uCid].email = String(r.User_Email);
      if (!userMap[uCid].college && r.College_Name) userMap[uCid].college = String(r.College_Name);
      if (!userMap[uCid].department && r.Department) userMap[uCid].department = String(r.Department);
      if (!userMap[uCid].rollNumber && r.Roll_Number) userMap[uCid].rollNumber = String(r.Roll_Number);
    }
    applyAttemptEntry(
      uCid,
      String(r.Assessment_ID || ''),
      r.Test_Status,
      r.Paper_Set || 'SET_A',
      r.Marks_Scored,
      r.Total_Marks || 30,
      r.Started_At_IST,
      r.Completed_At_IST
    );
  }

  var users = [];
  var inProgressUsers = 0;
  var completedAll3Users = 0;
  var completedAnyUsers = 0;
  var totalCompletedAttempts = 0;

  var aptSum = 0, aptCount = 0;
  var cmpSum = 0, cmpCount = 0;
  var eiSum = 0, eiCount = 0;
  var combinedSum = 0;

  for (var k = 0; k < orderedIds.length; k++) {
    var usr = userMap[orderedIds[k]];
    var m1 = usr.modules.ASM_APTITUDE;
    var m2 = usr.modules.ASM_COMPREHENSION;
    var m3 = usr.modules.ASM_EI_SITUATIONAL;

    var done1 = m1.status === 'COMPLETED' || m1.status === 'TIME_EXPIRED';
    var done2 = m2.status === 'COMPLETED' || m2.status === 'TIME_EXPIRED';
    var done3 = m3.status === 'COMPLETED' || m3.status === 'TIME_EXPIRED';
    var inProg = m1.status === 'IN_PROGRESS' || m2.status === 'IN_PROGRESS' || m3.status === 'IN_PROGRESS';

    var testsCompleted = (done1 ? 1 : 0) + (done2 ? 1 : 0) + (done3 ? 1 : 0);
    var combinedScore = Math.round(((done1 ? m1.score : 0) + (done2 ? m2.score : 0) + (done3 ? m3.score : 0)) * 10) / 10;
    var overallPct = Math.round((combinedScore / 90) * 100);

    if (done1) { aptSum += m1.score; aptCount++; totalCompletedAttempts++; }
    if (done2) { cmpSum += m2.score; cmpCount++; totalCompletedAttempts++; }
    if (done3) { eiSum += m3.score; eiCount++; totalCompletedAttempts++; }

    if (inProg) inProgressUsers++;
    if (testsCompleted > 0) {
      completedAnyUsers++;
      combinedSum += combinedScore;
    }
    if (testsCompleted === 3) completedAll3Users++;

    var overallStatus = testsCompleted === 3
      ? 'COMPLETED ALL 3'
      : inProg
      ? 'TAKING TEST'
      : testsCompleted > 0
      ? ('PARTIAL (' + testsCompleted + '/3)')
      : 'NOT STARTED';

    users.push({
      candidateId: usr.candidateId,
      name: usr.name,
      email: usr.email,
      mobile: usr.mobile,
      college: usr.college,
      department: usr.department,
      rollNumber: usr.rollNumber,
      registeredAt: usr.registeredAt,
      aptitude: m1,
      comprehension: m2,
      ei: m3,
      testsCompleted: testsCompleted,
      combinedScore: combinedScore,
      overallPct: overallPct,
      overallStatus: overallStatus,
      lastActivity: usr.lastActivityRaw ? (String(usr.lastActivityRaw).indexOf('IST') !== -1 ? String(usr.lastActivityRaw) : formatIstTimestamp(usr.lastActivityRaw)) : ''
    });
  }

  return {
    summary: {
      totalUsers: users.length,
      inProgressUsers: inProgressUsers,
      completedAll3Users: completedAll3Users,
      completedAnyUsers: completedAnyUsers,
      totalCompletedAttempts: totalCompletedAttempts,
      aptitudeAvg: aptCount > 0 ? Math.round((aptSum / aptCount) * 10) / 10 : 0,
      comprehensionAvg: cmpCount > 0 ? Math.round((cmpSum / cmpCount) * 10) / 10 : 0,
      eiAvg: eiCount > 0 ? Math.round((eiSum / eiCount) * 10) / 10 : 0,
      combinedAvg: completedAnyUsers > 0 ? Math.round((combinedSum / completedAnyUsers) * 10) / 10 : 0,
      updatedAtIst: formatIstTimestamp(new Date())
    },
    users: users
  };
}

function getDashboardData() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureDatabaseSheets(ss);
  return buildDashboardData(ss);
}

function refreshAdminDashboardSafe(ss) {
  try {
    refreshAdminDashboard(ss);
  } catch (e) {
    Logger.log('Dashboard refresh warning: ' + e.message);
  }
}

/**
 * Rebuilds the DB_0_Admin_Dashboard sheet tab with live KPI metrics and
 * a full Per-User Score + Paper Set tracking table across all 3 assessments.
 */
function refreshAdminDashboard(ss) {
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureDatabaseSheets(ss, true);
  }

  var sheet = ss.getSheetByName(DB_TABS.ADMIN_DASHBOARD);
  if (!sheet) {
    sheet = ss.insertSheet(DB_TABS.ADMIN_DASHBOARD);
    try {
      ss.setActiveSheet(sheet);
      ss.moveActiveSheet(1);
    } catch (e) {}
  }

  var dash = buildDashboardData(ss);
  var s = dash.summary;
  var users = dash.users;
  var numCols = 22;

  sheet.clear();

  // Row 1: Title Banner
  var titleRow = new Array(numCols);
  for (var t = 0; t < numCols; t++) titleRow[t] = '';
  titleRow[0] = 'TRUSTGRID.AI — LIVE USER & ASSESSMENT SCORE DASHBOARD';
  titleRow[16] = 'Last Updated: ' + s.updatedAtIst;

  // Row 2: KPI Labels (9 KPI cards)
  var kpiLabels = [
    'Total Registered Users',
    'Currently Taking Test',
    'Completed All 3 Tests',
    'Completed >= 1 Test',
    'Total Completed Tests',
    'Aptitude Avg (/30)',
    'Comprehension Avg (/30)',
    'EI & SJT Avg (/30)',
    'Combined Avg (/90)'
  ];
  while (kpiLabels.length < numCols) kpiLabels.push('');

  // Row 3: KPI Values
  var kpiValues = [
    s.totalUsers,
    s.inProgressUsers,
    s.completedAll3Users,
    s.completedAnyUsers,
    s.totalCompletedAttempts,
    s.aptitudeAvg,
    s.comprehensionAvg,
    s.eiAvg,
    s.combinedAvg
  ];
  while (kpiValues.length < numCols) kpiValues.push('');

  // Row 4: Blank Spacer
  var spacerRow = new Array(numCols);
  for (var sp = 0; sp < numCols; sp++) spacerRow[sp] = '';

  // Row 5: Per-User Tracking Table Headers
  var tableHeaders = [
    'Candidate_ID', 'User_Name', 'Email', 'Mobile', 'College_Name', 'Department', 'Roll_Number', 'Registered_At_IST',
    'Aptitude_Status', 'Aptitude_Set', 'Aptitude_Score',
    'Comprehension_Status', 'Comprehension_Set', 'Comprehension_Score',
    'EI_SJT_Status', 'EI_SJT_Set', 'EI_SJT_Score',
    'Tests_Completed', 'Combined_Score_90', 'Overall_Percentage', 'Overall_Status', 'Last_Activity_IST'
  ];

  var matrix = [titleRow, kpiLabels, kpiValues, spacerRow, tableHeaders];

  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    matrix.push([
      u.candidateId,
      u.name,
      u.email,
      u.mobile,
      u.college,
      u.department,
      u.rollNumber,
      u.registeredAt,
      u.aptitude.status,
      u.aptitude.set,
      u.aptitude.scoreDisplay,
      u.comprehension.status,
      u.comprehension.set,
      u.comprehension.scoreDisplay,
      u.ei.status,
      u.ei.set,
      u.ei.scoreDisplay,
      u.testsCompleted + ' / 3',
      u.combinedScore + ' / 90',
      u.overallPct + '%',
      u.overallStatus,
      u.lastActivity
    ]);
  }

  sheet.getRange(1, 1, matrix.length, numCols).setValues(matrix.map(function (row) { return row.map(safeText_); }));

  // Styling
  try {
    sheet.getRange(1, 1, 1, numCols).setBackground('#001A9C').setFontColor('#ffffff').setFontWeight('bold');
    sheet.getRange(2, 1, 1, 9).setBackground('#e2e8f0').setFontColor('#334155').setFontWeight('bold');
    sheet.getRange(3, 1, 1, 9).setBackground('#eff6ff').setFontColor('#001A9C').setFontWeight('bold');
    sheet.getRange(5, 1, 1, numCols).setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setFrozenRows(5);

    // Colours are written in one call. One call per cell made every submission slow.
    if (users.length > 0) {
      var GREEN = ['#d1fae5', '#065f46'], AMBER = ['#fef3c7', '#92400e'], BLUE = ['#dbeafe', '#1e3a8a'];
      var GREY = ['#f8fafc', '#64748b'], PLAIN = ['#ffffff', '#0f172a'];
      var styleOf = function (status) {
        if (status === 'COMPLETED' || status === 'TIME_EXPIRED') return GREEN;
        return status === 'IN_PROGRESS' ? AMBER : GREY;
      };
      var styles = users.map(function (u) {
        var row = [];
        for (var c = 0; c < numCols; c++) row.push(PLAIN);
        row[8] = styleOf(u.aptitude.status);
        row[11] = styleOf(u.comprehension.status);
        row[14] = styleOf(u.ei.status);
        row[20] = u.testsCompleted === 3 ? GREEN : u.overallStatus === 'TAKING TEST' ? AMBER : u.testsCompleted > 0 ? BLUE : PLAIN;
        return row;
      });
      var body = sheet.getRange(6, 1, users.length, numCols);
      body.setBackgrounds(styles.map(function (row) { return row.map(function (style) { return style[0]; }); }));
      body.setFontColors(styles.map(function (row) { return row.map(function (style) { return style[1]; }); }));
    }
  } catch (styleErr) {}

  return {
    status: 'DASHBOARD_REFRESHED',
    tabName: DB_TABS.ADMIN_DASHBOARD,
    summary: s,
    userCount: users.length
  };
}

/**
 * Interactive Web App HTML Dashboard served directly by Google Apps Script
 * Open: <WEB_APP_URL>?action=dashboard
 */
function renderAdminDashboardWebPage() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureDatabaseSheets(ss);
  var initialData = buildDashboardData(ss);
  var initialJson = JSON.stringify(initialData).replace(/</g, '\\u003c');
  var sheetUrl = ss.getUrl();

  var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>TRUSTGRID.AI — Live Assessment Dashboard</title>' +
    '<style>' +
    '*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#f1f5f9;color:#0f172a}' +
    '.topbar{background:linear-gradient(135deg,#001A9C,#1e3a8a);color:#fff;padding:18px 24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}' +
    '.topbar h1{margin:0;font-size:20px;font-weight:800;letter-spacing:.3px}.topbar p{margin:3px 0 0;font-size:12px;opacity:.88}' +
    '.actions{display:flex;gap:8px;flex-wrap:wrap}' +
    '.btn{border:0;border-radius:10px;padding:9px 14px;font-size:12px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}' +
    '.btn-light{background:#fff;color:#001A9C}.btn-green{background:#10b981;color:#fff}.btn-ghost{background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.3)}' +
    '.wrap{max-width:1360px;margin:0 auto;padding:20px}' +
    '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:18px}' +
    '.kpi{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;box-shadow:0 1px 3px rgba(15,23,42,.04)}' +
    '.kpi .lbl{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.5px}' +
    '.kpi .val{font-size:24px;font-weight:900;color:#001A9C;margin-top:4px}.kpi .sub{font-size:11px;color:#64748b;margin-top:2px}' +
    '.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px rgba(15,23,42,.05)}' +
    '.toolbar{padding:14px 18px;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#f8fafc}' +
    '.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    'input,select{padding:8px 11px;border:1px solid #cbd5e1;border-radius:10px;font-size:12px;background:#fff;color:#0f172a}' +
    'input{min-width:240px}' +
    '.tblwrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:12px}' +
    'th{background:#1e293b;color:#fff;text-align:left;padding:10px 12px;font-size:11px;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap}' +
    'td{padding:10px 12px;border-bottom:1px solid #e2e8f0;vertical-align:top}' +
    'tr:hover td{background:#f8fafc}' +
    '.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800;white-space:nowrap}' +
    '.b-done{background:#d1fae5;color:#065f46}.b-prog{background:#fef3c7;color:#92400e}.b-none{background:#f1f5f9;color:#64748b}.b-part{background:#dbeafe;color:#1e3a8a}' +
    '.set-pill{display:inline-block;background:#eff6ff;color:#001A9C;border:1px solid #bfdbfe;border-radius:6px;padding:1px 6px;font-size:10px;font-weight:800;margin-right:4px}' +
    '.score{font-weight:800;color:#0f172a}.muted{color:#64748b;font-size:11px}' +
    '</style></head><body>' +
    '<div class="topbar"><div><h1>TRUSTGRID.AI — Live User &amp; Score Dashboard</h1>' +
    '<p id="updatedAt">Updated: ' + escapeHtml(initialData.summary.updatedAtIst) + '</p></div>' +
    '<div class="actions">' +
    '<button class="btn btn-light" onclick="reloadDashboard()">&#8635; Refresh Live Data</button>' +
    '<button class="btn btn-green" onclick="exportCsv()">&#8681; Export CSV</button>' +
    '<a class="btn btn-ghost" href="' + escapeHtml(sheetUrl) + '" target="_blank">Open Google Sheet</a>' +
    '</div></div>' +
    '<div class="wrap"><div class="kpis" id="kpiGrid"></div>' +
    '<div class="card"><div class="toolbar"><div class="filters">' +
    '<input id="q" placeholder="Search name, email, college, roll no..." oninput="renderTable()">' +
    '<select id="statusFilter" onchange="renderTable()">' +
    '<option value="ALL">All Statuses</option>' +
    '<option value="COMPLETED ALL 3">Completed All 3</option>' +
    '<option value="TAKING TEST">Currently Taking Test</option>' +
    '<option value="PARTIAL">Partial (1-2 Tests)</option>' +
    '<option value="NOT STARTED">Not Started</option>' +
    '</select>' +
    '<select id="setFilter" onchange="renderTable()">' +
    '<option value="ALL">All Paper Sets</option>' +
    '<option value="SET A">Took SET A</option>' +
    '<option value="SET B">Took SET B</option>' +
    '<option value="SET C">Took SET C</option>' +
    '</select></div>' +
    '<div class="muted" id="rowCount"></div></div>' +
    '<div class="tblwrap"><table><thead><tr>' +
    '<th>User</th><th>College &amp; Roll No</th>' +
    '<th>Aptitude (Set &amp; Score)</th>' +
    '<th>Communication (Set &amp; Score)</th>' +
    '<th>Psychometric (Set &amp; Score)</th>' +
    '<th>Completed</th><th>Total (/90)</th><th>Overall Status</th>' +
    '</tr></thead><tbody id="tbody"></tbody></table></div></div></div>' +
    '<script>' +
    'var DASH=' + initialJson + ';' +
    'function esc(v){return String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}' +
    'function renderKpis(){var s=DASH.summary;var cards=[' +
    '["Total Users",s.totalUsers,"Registered candidates"],' +
    '["Taking Test Now",s.inProgressUsers,"Live IN_PROGRESS"],' +
    '["Completed All 3",s.completedAll3Users,"Finished full suite"],' +
    '["Completed >= 1",s.completedAnyUsers,"Active test takers"],' +
    '["Completed Tests",s.totalCompletedAttempts,"Total finished modules"],' +
    '["Aptitude Avg",s.aptitudeAvg+" / 30","Mean score"],' +
    '["Comprehension Avg",s.comprehensionAvg+" / 30","Mean score"],' +
    '["EI & SJT Avg",s.eiAvg+" / 30","Mean score"],' +
    '["Combined Avg",s.combinedAvg+" / 90","Across test takers"]' +
    '];document.getElementById("kpiGrid").innerHTML=cards.map(function(c){return "<div class=\\"kpi\\"><div class=\\"lbl\\">"+c[0]+"</div><div class=\\"val\\">"+c[1]+"</div><div class=\\"sub\\">"+c[2]+"</div></div>"}).join("");' +
    'document.getElementById("updatedAt").textContent="Updated: "+s.updatedAtIst+" (Auto-synced from Google Sheets)";}' +
    'function cellHtml(m){if(m.status==="COMPLETED"||m.status==="TIME_EXPIRED"){return "<span class=\\"set-pill\\">"+esc(m.set)+"</span><span class=\\"score\\">"+esc(m.score)+"/"+esc(m.totalMarks)+" ("+esc(m.percentage)+"%)</span><div class=\\"muted\\">"+esc(m.status)+"</div>"}' +
    'if(m.status==="IN_PROGRESS"){return "<span class=\\"set-pill\\">"+esc(m.set)+"</span><span class=\\"badge b-prog\\">Taking Test</span>"}' +
    'return "<span class=\\"badge b-none\\">Not Taken</span>"}' +
    'function renderTable(){var q=(document.getElementById("q").value||"").toLowerCase();var sf=document.getElementById("statusFilter").value;var setF=document.getElementById("setFilter").value;' +
    'var rows=DASH.users.filter(function(u){' +
    'var hay=(u.name+" "+u.candidateId+" "+u.email+" "+u.college+" "+u.rollNumber).toLowerCase();' +
    'if(q&&hay.indexOf(q)===-1)return false;' +
    'if(sf==="PARTIAL"&&u.overallStatus.indexOf("PARTIAL")!==0)return false;' +
    'else if(sf!=="ALL"&&sf!=="PARTIAL"&&u.overallStatus!==sf)return false;' +
    'if(setF!=="ALL"&&u.aptitude.set!==setF&&u.comprehension.set!==setF&&u.ei.set!==setF)return false;' +
    'return true;});' +
    'document.getElementById("rowCount").textContent="Showing "+rows.length+" of "+DASH.users.length+" users";' +
    'if(!rows.length){document.getElementById("tbody").innerHTML="<tr><td colspan=8 style=\\"text-align:center;padding:28px;color:#64748b\\">No matching users found.</td></tr>";return;}' +
    'document.getElementById("tbody").innerHTML=rows.map(function(u){' +
    'var ovCls=u.overallStatus==="COMPLETED ALL 3"?"b-done":(u.overallStatus==="TAKING TEST"?"b-prog":(u.testsCompleted>0?"b-part":"b-none"));' +
    'return "<tr><td><strong>"+esc(u.name)+"</strong><div class=\\"muted\\">"+esc(u.candidateId)+" &bull; "+esc(u.email)+"</div></td>"+' +
    '"<td>"+esc(u.college||"-")+"<div class=\\"muted\\">"+esc(u.department)+" &bull; "+esc(u.rollNumber)+"</div></td>"+' +
    '"<td>"+cellHtml(u.aptitude)+"</td><td>"+cellHtml(u.comprehension)+"</td><td>"+cellHtml(u.ei)+"</td>"+' +
    '"<td><strong>"+u.testsCompleted+" / 3</strong></td>"+' +
    '"<td><strong style=\\"color:#001A9C\\">"+u.combinedScore+" / 90</strong><div class=\\"muted\\">"+u.overallPct+"%</div></td>"+' +
    '"<td><span class=\\"badge "+ovCls+"\\">"+esc(u.overallStatus)+"</span></td></tr>";}).join("");}' +
    'function reloadDashboard(){if(typeof google!=="undefined"&&google.script&&google.script.run){google.script.run.withSuccessHandler(function(d){DASH=d;renderKpis();renderTable();}).getDashboardData();}else{fetch("?action=getDashboardData").then(function(r){return r.json()}).then(function(j){if(j&&j.data){DASH=j.data;renderKpis();renderTable();}});}}' +
    'function exportCsv(){var h=["Candidate_ID","Name","Email","College","Roll_No","Aptitude_Set","Aptitude_Score","Comprehension_Set","Comprehension_Score","EI_Set","EI_Score","Tests_Completed","Combined_Score_90","Overall_Pct","Status"];' +
    'var lines=[h.join(",")].concat(DASH.users.map(function(u){return [u.candidateId,"\\""+u.name.replace(/"/g,"\\"\\"")+"\\"",u.email,"\\""+u.college.replace(/"/g,"\\"\\"")+"\\"",u.rollNumber,u.aptitude.set,u.aptitude.score!==null?u.aptitude.score:u.aptitude.status,u.comprehension.set,u.comprehension.score!==null?u.comprehension.score:u.comprehension.status,u.ei.set,u.ei.score!==null?u.ei.score:u.ei.status,u.testsCompleted,u.combinedScore,u.overallPct+"%",u.overallStatus].join(",");}));' +
    'var a=document.createElement("a");a.href="data:text/csv;charset=utf-8,"+encodeURIComponent(lines.join("\\n"));a.download="trustgrid_dashboard.csv";a.click();}' +
    'renderKpis();renderTable();</script></body></html>';

  return HtmlService.createHtmlOutput(html)
    .setTitle('TRUSTGRID.AI — Live Assessment Dashboard')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

var CENTRAL_CONFIG = {
  spreadsheet: function () { return SpreadsheetApp.getActiveSpreadsheet(); },
  sheets: [
    { name: DB_TABS.CANDIDATES, emailHeader: 'Primary_Email', minColumns: SCHEMAS.DB_1_Candidates.length },
    { name: DB_TABS.USER_TEST_RESULTS, emailHeader: 'User_Email', minColumns: SCHEMAS.DB_16_User_Test_Results.length }
  ],
  // The dashboard page stays available at ?action=dashboard&key=<Script Property CENTRAL_DASHBOARD_KEY>.
  isOpen: function (request, method, properties) {
    var key = properties.getProperty('CENTRAL_DASHBOARD_KEY') || '';
    var isDashboard = request.action === 'dashboard' || request.view === 'dashboard';
    return method === 'GET' && isDashboard && key.length >= 16 && request.key === key;
  },
  emailOf: function (request) {
    return (request.candidate && (request.candidate.Primary_Email || request.candidate.Email || request.candidate.email)) || request.email;
  }
};

// ===== TRUSTGRID CENTRAL SYNC: BEGIN (generated from shared/central-auth/apps-script-central.gs) =====
// Accepts signed calls from the application's server and links rows to the central Candidate ID.
//
// Script Property CENTRAL_SYNC_SECRET (the same value as APPS_SCRIPT_SYNC_SECRET in Vercel):
//   not set -> this script answers exactly as it did before
//   set     -> every unsigned request is refused, except what CENTRAL_CONFIG.isOpen allows

var CENTRAL_ID_HEADER = 'Central Candidate ID';
var CENTRAL_MAX_AGE_MS = 10 * 60 * 1000;
var centralTrusted_ = false; // True only while a signed request is being handled.

function doGet(e) {
  return centralHandle_(e, 'GET');
}

function doPost(e) {
  return centralHandle_(e, 'POST');
}

function centralHandle_(e, method) {
  try {
    var request = centralReadRequest_(e, method);
    var properties = PropertiesService.getScriptProperties();
    var secret = properties.getProperty('CENTRAL_SYNC_SECRET') || '';
    centralTrusted_ = secret !== '' && centralIsSigned_(secret, request);

    if (secret && !centralTrusted_ && !CENTRAL_CONFIG.isOpen(request, method, properties, e)) {
      return centralJson_({ success: false, status: 'error', error: 'UNAUTHORIZED', message: 'Unauthorized.' });
    }
    if (!centralTrusted_) return method === 'POST' ? appDoPost_(e) : appDoGet_(e);

    if (request.action === 'mapCandidates') {
      return centralJson_({ success: true, status: 'success', updated: centralMapCandidates_(request.candidates || {}) });
    }
    if (method === 'GET') return appDoGet_(e);

    // A repeated request gets the first answer again instead of writing twice.
    var cache = CacheService.getScriptCache();
    var cacheKey = 'central_' + request.centralRequestId;
    var previous = cache.get(cacheKey);
    if (previous) return ContentService.createTextOutput(previous).setMimeType(ContentService.MimeType.JSON);

    var output = appDoPost_(e);
    var text = output.getContent();
    var result = {};
    try {
      result = JSON.parse(text);
    } catch (ignore) {}
    if (result.success === true || result.status === 'success') {
      try {
        if (text.length < 90000) cache.put(cacheKey, text, 21600);
        var email = String(CENTRAL_CONFIG.emailOf(request) || '').trim().toLowerCase();
        if (email && request.centralCandidateId) {
          var ids = {};
          ids[email] = request.centralCandidateId;
          centralMapCandidates_(ids);
        }
      } catch (linkError) {
        // The record itself is saved. The next mapCandidates run fills in a missing ID.
        Logger.log('Central Candidate ID was not written: ' + linkError);
      }
    }
    return output;
  } catch (err) {
    return centralJson_({
      success: false,
      status: 'error',
      error: 'INTERNAL_ERROR',
      message: err && err.message ? String(err.message) : 'Unexpected server error.'
    });
  }
}

function centralReadRequest_(e, method) {
  var request = {};
  var parameters = (e && e.parameter) || {};
  Object.keys(parameters).forEach(function (key) { request[key] = parameters[key]; });
  if (method === 'POST' && e && e.postData && e.postData.contents) {
    try {
      var body = JSON.parse(e.postData.contents);
      Object.keys(body).forEach(function (key) { request[key] = body[key]; });
    } catch (ignore) {}
  }
  return request;
}

function centralIsSigned_(secret, request) {
  var time = Number(request.centralTs);
  var id = String(request.centralRequestId || '');
  var given = String(request.centralSignature || '');
  if (!time || !id || Math.abs(Date.now() - time) > CENTRAL_MAX_AGE_MS) return false;
  var expected = Utilities.computeHmacSha256Signature(
    request.centralTs + '.' + id + '.' + String(request.action || ''),
    secret,
    Utilities.Charset.UTF_8
  ).map(function (byte) { return ('0' + (byte & 255).toString(16)).slice(-2); }).join('');
  var difference = expected.length ^ given.length;
  for (var i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  }
  return difference === 0;
}

/** Writes central IDs next to existing rows, matched by email. The column is added last. */
function centralMapCandidates_(ids) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var updated = 0;
    CENTRAL_CONFIG.sheets.forEach(function (target) {
      var sheet = CENTRAL_CONFIG.spreadsheet().getSheetByName(target.name);
      if (!sheet || sheet.getLastRow() < 2) return;
      var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
      // Wait until the app has added all of its own columns, so this one stays last.
      if (target.minColumns && headers.length < target.minColumns) return;
      var emailColumn = headers.indexOf(target.emailHeader) + 1;
      if (!emailColumn) return;
      var idColumn = headers.indexOf(CENTRAL_ID_HEADER) + 1;
      if (!idColumn) {
        idColumn = headers.length + 1;
        if (idColumn > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
        sheet.getRange(1, idColumn).setValue(CENTRAL_ID_HEADER);
      }
      var count = sheet.getLastRow() - 1;
      var emails = sheet.getRange(2, emailColumn, count, 1).getValues();
      var current = sheet.getRange(2, idColumn, count, 1).getValues();
      for (var i = 0; i < count; i++) {
        var email = String(emails[i][0] || '');
        if (target.isJson) {
          try {
            email = String(JSON.parse(email.replace(/^'/, '')).email || '');
          } catch (ignore) {
            continue;
          }
        }
        var id = ids[email.trim().toLowerCase()];
        if (id && String(current[i][0]) !== id) {
          sheet.getRange(i + 2, idColumn).setValue(id);
          updated++;
        }
      }
    });
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function centralJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
// ===== TRUSTGRID CENTRAL SYNC: END =====
