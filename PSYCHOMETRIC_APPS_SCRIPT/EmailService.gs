/**
 * TRUSTGRID.AI - PSYCHOMETRIC & VIDEO ASSESSMENT PLATFORM
 * EmailService.gs - Transactional Email Templates & Notifications
 */

var EmailService = {
  /**
   * Send assessment invitation email
   */
  sendAssessmentInvitation: function(candidate, template, token, invitationId) {
    if (!candidate || !candidate.Email) return;

    var subject = 'Invitation: ' + (template ? template.Title : 'Psychometric Assessment') + ' - TRUSTGRID.AI';
    var webAppUrl = getConfigValue('WEB_APP_URL', 'https://trustgrid.ai');
    var testLink = webAppUrl + '?token=' + token + '&view=assessment';

    var htmlBody = '' +
      '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px;">' +
      '  <div style="background-color: #001A9C; padding: 16px; border-radius: 6px; text-align: center; color: white;">' +
      '    <h2 style="margin: 0; letter-spacing: 1px;">TRUSTGRID.AI</h2>' +
      '    <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Talent Assessment & Video Intelligence</p>' +
      '  </div>' +
      '  <div style="padding: 24px 0;">' +
      '    <p>Dear <strong>' + candidate.Full_Name + '</strong>,</p>' +
      '    <p>You have been invited to complete the <strong>' + (template ? template.Title : 'Online Talent Assessment') + '</strong>.</p>' +
      '    <p>This assessment is designed to measure your cognitive problem-solving, situational reasoning, and workplace preferences in an objective, bias-free environment.</p>' +
      '    <div style="background: #f8fafc; padding: 16px; border-left: 4px solid #001A9C; margin: 20px 0;">' +
      '      <p style="margin: 0;"><strong>Estimated Duration:</strong> ' + (template ? template.Time_Limit_Minutes : 45) + ' Minutes</p>' +
      '      <p style="margin: 4px 0 0;"><strong>System Check:</strong> Please ensure a stable internet connection.</p>' +
      '    </div>' +
      '    <div style="text-align: center; margin: 30px 0;">' +
      '      <a href="' + testLink + '" style="background: #001A9C; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Start Assessment Now</a>' +
      '    </div>' +
      '    <p style="font-size: 12px; color: #64748b;">If the button does not work, copy and paste this link in your browser:<br>' + testLink + '</p>' +
      '  </div>' +
      '  <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 12px; color: #94a3b8; text-align: center;">' +
      '    &copy; 2026 TRUSTGRID.AI. All rights reserved. Follows Indian DPDP Act & international privacy standards.' +
      '  </div>' +
      '</div>';

    try {
      MailApp.sendEmail({
        to: candidate.Email,
        subject: subject,
        htmlBody: htmlBody
      });
      this.logNotification(candidate.Email, 'CANDIDATE', subject, 'EMAIL', 'DELIVERED');
    } catch (e) {
      Logger.log('Email delivery failed: ' + e.message);
      this.logNotification(candidate.Email, 'CANDIDATE', subject, 'EMAIL', 'FAILED: ' + e.message);
    }
  },

  /**
   * Resolve Admin Alert Email (defaults to poojasri.trustgrid@gmail.com)
   */
  getAdminAlertEmail: function() {
    return getConfigValue('ADMIN_ALERT_EMAIL', CONFIG.ADMIN_ALERT_EMAIL || 'poojasri.trustgrid@gmail.com');
  },

  /**
   * Alert 1: Candidate Registration Alert -> poojasri.trustgrid@gmail.com
   */
  sendAdminRegistrationAlert: function(candidate) {
    if (!candidate) return;
    var to = this.getAdminAlertEmail();
    var subject = '[TRUSTGRID.AI] New Registration Alert: ' + candidate.Full_Name + ' (' + candidate.Candidate_ID + ')';
    var htmlBody = '' +
      '<div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">' +
      '  <div style="background:#001A9C; color:#fff; padding:16px; border-radius:8px;">' +
      '    <h2 style="margin:0;">New Candidate Registration Alert</h2>' +
      '  </div>' +
      '  <div style="padding:16px 0; font-size:13px; line-height:1.6;">' +
      '    <p><strong>Name:</strong> ' + candidate.Full_Name + ' (' + candidate.Candidate_ID + ')</p>' +
      '    <p><strong>Email:</strong> ' + (candidate.Email || candidate.Primary_Email || 'N/A') + '</p>' +
      '    <p><strong>Phone:</strong> ' + (candidate.Phone_Number || candidate.Mobile_Number || 'N/A') + '</p>' +
      '    <p><strong>Qualification / College:</strong> ' + (candidate.Qualification || candidate.College_Name || 'N/A') + '</p>' +
      '    <p><strong>Registered At:</strong> ' + Utils.getIsoTimestamp() + '</p>' +
      '  </div>' +
      '</div>';
    try {
      MailApp.sendEmail({ to: to, subject: subject, htmlBody: htmlBody, name: 'TRUSTGRID.AI Assessment Alerts' });
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'DELIVERED');
    } catch (e) {
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'FAILED: ' + e.message);
    }
  },

  /**
   * Alert 2: Exam Taking Alert (Test Started) -> poojasri.trustgrid@gmail.com
   */
  sendAdminExamStartedAlert: function(candidate, template, attempt) {
    var to = this.getAdminAlertEmail();
    var candName = candidate ? candidate.Full_Name : (attempt ? attempt.Candidate_ID : 'Candidate');
    var testName = template ? template.Title : (attempt ? attempt.Template_ID : 'Psychometric Assessment');
    var setCode = (attempt && attempt.Set_Code) ? String(attempt.Set_Code).replace('_', ' ') : 'SET A';
    var subject = '[TRUSTGRID.AI] Exam Started Alert: ' + candName + ' — ' + testName + ' (' + setCode + ')';
    var htmlBody = '' +
      '<div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">' +
      '  <div style="background:#1e3a8a; color:#fff; padding:16px; border-radius:8px;">' +
      '    <h2 style="margin:0;">Exam Taking Alert (In Progress)</h2>' +
      '  </div>' +
      '  <div style="padding:16px 0; font-size:13px; line-height:1.6;">' +
      '    <p><strong>Candidate:</strong> ' + candName + ' (' + (candidate ? candidate.Candidate_ID : '') + ')</p>' +
      '    <p><strong>Email:</strong> ' + (candidate ? candidate.Email : 'N/A') + '</p>' +
      '    <p><strong>Test Started:</strong> ' + testName + '</p>' +
      '    <p><strong>Paper Set:</strong> ' + setCode + '</p>' +
      '    <p><strong>Attempt ID:</strong> ' + (attempt ? attempt.Attempt_ID : 'N/A') + '</p>' +
      '    <p><strong>Start Time:</strong> ' + (attempt ? attempt.Start_Time : Utils.getIsoTimestamp()) + '</p>' +
      '  </div>' +
      '</div>';
    try {
      MailApp.sendEmail({ to: to, subject: subject, htmlBody: htmlBody, name: 'TRUSTGRID.AI Assessment Alerts' });
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'DELIVERED');
    } catch (e) {
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'FAILED: ' + e.message);
    }
  },

  /**
   * Alert 3: Test Completion & Evaluation Alert -> poojasri.trustgrid@gmail.com
   */
  sendAdminEvaluationAlert: function(candidate, testName, setCode, scoreSummary, detailsHtml) {
    var to = this.getAdminAlertEmail();
    var candName = candidate ? candidate.Full_Name : 'Candidate';
    var setLabel = String(setCode || 'SET_A').replace('_', ' ');
    var subject = '[TRUSTGRID.AI] Evaluation Alert: ' + candName + ' — ' + testName + ' (' + setLabel + ') — ' + scoreSummary;
    var htmlBody = '' +
      '<div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">' +
      '  <div style="background:#065f46; color:#fff; padding:16px; border-radius:8px;">' +
      '    <h2 style="margin:0;">Evaluation & Score Alert</h2>' +
      '  </div>' +
      '  <div style="padding:16px 0; font-size:13px; line-height:1.6;">' +
      '    <p><strong>Candidate:</strong> ' + candName + ' (' + (candidate ? candidate.Candidate_ID : '') + ')</p>' +
      '    <p><strong>Email:</strong> ' + (candidate ? candidate.Email : 'N/A') + '</p>' +
      '    <p><strong>Test / Evaluation:</strong> ' + testName + '</p>' +
      '    <p><strong>Paper Set:</strong> ' + setLabel + '</p>' +
      '    <p><strong>Result / Score:</strong> <strong>' + scoreSummary + '</strong></p>' +
      (detailsHtml || '') +
      '    <p><strong>Completed At:</strong> ' + Utils.getIsoTimestamp() + '</p>' +
      '  </div>' +
      '</div>';
    try {
      MailApp.sendEmail({ to: to, subject: subject, htmlBody: htmlBody, name: 'TRUSTGRID.AI Assessment Alerts' });
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'DELIVERED');
    } catch (e) {
      this.logNotification(to, 'ADMIN', subject, 'EMAIL', 'FAILED: ' + e.message);
    }
  },

  /**
   * Log notification to DB_19_Notifications
   */
  logNotification: function(recipient, type, subject, channel, status) {
    try {
      var all = DatabaseService.findAll(CONFIG.SHEETS.NOTIFICATIONS);
      var record = {
        Notification_ID: Utils.generateId(CONFIG.PREFIXES.NOTIFICATION, all.length + 1),
        Recipient_Email: recipient,
        Recipient_Type: type,
        Subject: subject,
        Message_Body: 'Email notification dispatched via Google Apps Script MailApp.',
        Channel: channel || 'EMAIL',
        Delivery_Status: status || 'SENT',
        Sent_At: Utils.getIsoTimestamp(),
        Created_At: Utils.getIsoTimestamp()
      };
      DatabaseService.insert(CONFIG.SHEETS.NOTIFICATIONS, record);
    } catch (e) {
      // Ignore
    }
  }
};
