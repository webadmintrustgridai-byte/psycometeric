/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * AdminPortal.tsx - Unified Admin Management Console (All 6 Governance Modules)
 */

import React, { useState, useEffect } from 'react';
import { Candidate, EmailAlertRecord, EmailAlertType } from '../../types';
import { RecruiterDashboard } from '../recruiter/RecruiterDashboard';
import { CandidateComparisonMatrix } from '../recruiter/CandidateComparisonMatrix';
import { CandidateDetailModal } from '../recruiter/CandidateDetailModal';
import { QuestionBankManager } from './QuestionBankManager';
import { AdminVideoReview } from './AdminVideoReview';
import { ReportViewerModal } from '../reports/ReportViewerModal';
import { ApiService } from '../../services/apiService';
import {
  Users,
  GitCompare,
  FileSpreadsheet,
  Sliders,
  BrainCircuit,
  Video,
  ShieldCheck,
  Activity,
  Download,
  Bell,
  Mail,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

export const AdminPortal: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'CANDIDATES' | 'QUESTIONS' | 'COMPARISON' | 'VIDEOS' | 'REPORTS' | 'AUDIT' | 'ALERTS'>('CANDIDATES');
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);

  const [emailAlerts, setEmailAlerts] = useState<EmailAlertRecord[]>(() => ApiService.getEmailAlerts());
  const [alertFilter, setAlertFilter] = useState<'ALL' | EmailAlertType>('ALL');
  const [isSendingTestAlert, setIsSendingTestAlert] = useState(false);
  const [isSendingAllTestAlerts, setIsSendingAllTestAlerts] = useState(false);
  const [isSyncingAlerts, setIsSyncingAlerts] = useState(false);
  const [testAlertFeedback, setTestAlertFeedback] = useState<{ success: boolean; message: string; results?: any[] } | null>(null);

  const adminAlertEmail = ApiService.getAdminAlertEmail();
  const auditLogs = ApiService.getAuditLogs();

  const handleRefreshAlerts = async () => {
    setIsSyncingAlerts(true);
    try {
      await ApiService.pullEmailAlertsFromGas();
      setEmailAlerts(ApiService.getEmailAlerts());
    } finally {
      setIsSyncingAlerts(false);
    }
  };

  const handleSendTestAlert = async () => {
    setIsSendingTestAlert(true);
    setTestAlertFeedback(null);
    try {
      const res = await ApiService.sendTestEmailAlert(adminAlertEmail);
      setTestAlertFeedback(res);
      setEmailAlerts(ApiService.getEmailAlerts());
    } finally {
      setIsSendingTestAlert(false);
    }
  };

  const handleSendAllTestAlerts = async () => {
    setIsSendingAllTestAlerts(true);
    setTestAlertFeedback(null);
    try {
      const res = await ApiService.sendAllTestEmailAlerts(adminAlertEmail);
      setTestAlertFeedback(res);
      await ApiService.pullEmailAlertsFromGas();
      setEmailAlerts(ApiService.getEmailAlerts());
    } finally {
      setIsSendingAllTestAlerts(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'ALERTS') {
      handleRefreshAlerts();
    }
  }, [activeTab]);

  const filteredEmailAlerts = alertFilter === 'ALL'
    ? emailAlerts
    : emailAlerts.filter(a => a.Alert_Type === alertFilter);

  return (
    <div className="space-y-6">
      
      {/* Admin Subnav Tabs */}
      <div className="bg-white rounded-3xl p-2 border border-slate-200 shadow-sm flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            onClick={() => setActiveTab('CANDIDATES')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'CANDIDATES'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>1. Candidates & Approvals</span>
          </button>

          <button
            onClick={() => setActiveTab('QUESTIONS')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'QUESTIONS'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>2. Question Bank</span>
          </button>

          <button
            onClick={() => setActiveTab('COMPARISON')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'COMPARISON'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <GitCompare className="w-4 h-4" />
            <span>3. Candidate Comparison</span>
          </button>

          <button
            onClick={() => setActiveTab('VIDEOS')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'VIDEOS'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Video className="w-4 h-4" />
            <span>4. Video Review Console</span>
          </button>

          <button
            onClick={() => setActiveTab('REPORTS')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'REPORTS'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>5. Reports & PDF</span>
          </button>

          <button
            onClick={() => setActiveTab('AUDIT')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'AUDIT'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>6. System Audit Log</span>
          </button>

          <button
            onClick={() => setActiveTab('ALERTS')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === 'ALERTS'
                ? 'bg-blue-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>7. Email Alerts</span>
            {emailAlerts.length > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                activeTab === 'ALERTS' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-900'
              }`}>
                {emailAlerts.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: CANDIDATES MANAGEMENT & LAB SCHEDULING */}
      {activeTab === 'CANDIDATES' && (
        <RecruiterDashboard
          onOpenCandidateDrawer={(c) => setSelectedCandidate(c)}
        />
      )}

      {/* TAB 2: QUESTION BANK MANAGEMENT */}
      {activeTab === 'QUESTIONS' && (
        <QuestionBankManager />
      )}

      {/* TAB 3: CANDIDATE COMPARISON */}
      {activeTab === 'COMPARISON' && (
        <CandidateComparisonMatrix />
      )}

      {/* TAB 4: CANDIDATE VIDEO REVIEW */}
      {activeTab === 'VIDEOS' && (
        <AdminVideoReview />
      )}

      {/* TAB 5: REPORTS & PDF EXPORTS */}
      {activeTab === 'REPORTS' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Psychometric Assessment Reports & PDF Exports</h1>
              <p className="text-xs text-slate-500 mt-1">Export official validated psychometric assessment results and trait radar charts</p>
            </div>
            <button
              onClick={() => setIsReportModalOpen(true)}
              className="px-4 py-2 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Open Report Viewer & PDF</span>
            </button>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-900 flex items-center justify-center">
              <BrainCircuit className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-slate-900 text-base">Standard Psychometric Report</h3>
            <p className="text-xs text-slate-500 leading-relaxed max-w-xl">
              Includes candidate profile, 10th/12th/College transcripts, Big Five personality profile (normed STEN 1-10 scale), aptitude deduction percentiles, situational judgment performance, and behavioural strengths.
            </p>
            <button
              onClick={() => setIsReportModalOpen(true)}
              className="px-4 py-2 bg-blue-900 text-white text-xs font-bold rounded-xl shadow-md inline-block hover:bg-blue-800"
            >
              Launch Interactive PDF Generator
            </button>
          </div>
        </div>
      )}

      {/* TAB 6: AUDIT LOGS (DB_14_Audit_Log) */}
      {activeTab === 'AUDIT' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden space-y-4">
          <div className="p-6 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">System Audit Trail (DB_14_Audit_Log)</h2>
              <p className="text-xs text-slate-500">Immutable chronological record of logins, registration reviews, retakes, and assessment events</p>
            </div>
            <span className="text-xs font-mono font-bold bg-slate-100 text-slate-700 px-3 py-1 rounded-xl">
              {auditLogs.length} Events Logged
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-6">Timestamp</th>
                  <th className="py-3 px-4">User & Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-6">Event Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {auditLogs.length > 0 ? (
                  auditLogs.map(l => (
                    <tr key={l.Log_ID} className="hover:bg-slate-50">
                      <td className="py-3 px-6 text-slate-500 whitespace-nowrap">
                        {new Date(l.Timestamp).toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-slate-800">{l.User_ID}</span> ({l.User_Role})
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 font-semibold">
                          {l.Action}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {l.Entity_Type}: {l.Entity_ID}
                      </td>
                      <td className="py-3 px-6 text-slate-700 font-sans text-xs">
                        {l.Details}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No audit events recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: EMAIL ALERTS ENGINE & DISPATCH LOG (DB_15_Email_Alerts) */}
      {activeTab === 'ALERTS' && (
        <div className="space-y-6">
          {/* Header & Test Trigger */}
          <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white rounded-3xl p-6 shadow-xl border border-blue-900/40 space-y-5">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center border border-emerald-500/30">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-extrabold text-white">Automated Coordinator Email Alert Engine</h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      ACTIVE
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    All Registration, Exam Taking, and Test Evaluation &amp; Score alerts are automatically sent to{' '}
                    <span className="font-mono font-bold text-white bg-white/10 px-2 py-0.5 rounded-lg">{adminAlertEmail}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleRefreshAlerts}
                  disabled={isSyncingAlerts}
                  className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl border border-white/15 flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAlerts ? 'animate-spin' : ''}`} />
                  <span>{isSyncingAlerts ? 'Syncing...' : 'Sync Sheet Logs'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendTestAlert}
                  disabled={isSendingTestAlert || isSendingAllTestAlerts}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-md border border-blue-400/40 flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingTestAlert ? 'Sending...' : 'Send Quick Verification'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendAllTestAlerts}
                  disabled={isSendingAllTestAlerts || isSendingTestAlert}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-lg border border-emerald-400/40 flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{isSendingAllTestAlerts ? 'Sending All 6 Test Mails...' : 'Send All 6 Test Alert Mails'}</span>
                </button>
              </div>
            </div>

            {testAlertFeedback && (
              <div className={`p-3.5 rounded-2xl text-xs font-semibold space-y-2 border ${
                testAlertFeedback.success
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
              }`}>
                <div className="flex items-center gap-2">
                  {testAlertFeedback.success ? (
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-300" />
                  ) : (
                    <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-300" />
                  )}
                  <span>{testAlertFeedback.message}</span>
                </div>
                {Array.isArray(testAlertFeedback.results) && testAlertFeedback.results.length > 0 && (
                  <ul className="pl-6 space-y-1 text-[11px] font-normal list-disc">
                    {testAlertFeedback.results.map((r: any, idx: number) => (
                      <li key={idx}>
                        <span className="font-semibold">{r.step}</span>: {r.status}{r.error ? ` (${r.error})` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* 3 Active Alert Triggers */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-blue-300">1. Registration Alert</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Fires instantly on every candidate sign-up with personal details, college, roll number, 10th/12th marks, CGPA, and entrance exams.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">2. Exam Taking Alert</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Fires the moment any user begins an exam — specifies which test they started, which paper set (SET A / B / C), start time, and deadline.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-300">3. Evaluation &amp; Score Alert</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Fires upon test completion &amp; video reviews with final score (/30), %, STEN, test taken, paper set, section breakdown, all-3-test total (/90), and Q1–Q30 audit.
                </p>
              </div>
            </div>
          </div>

          {/* Alert History Table */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Dispatched Email Alerts Log (DB_15_Email_Alerts)</h3>
                <p className="text-xs text-slate-500">Chronological record of alerts routed to {adminAlertEmail}</p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['ALL', 'REGISTRATION', 'EXAM_STARTED', 'EVALUATION_COMPLETED', 'VIDEO_EVALUATION'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setAlertFilter(f)}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all ${
                      alertFilter === f
                        ? 'bg-blue-900 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {f === 'ALL' ? 'All' : f.replace(/_/g, ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-5">Timestamp</th>
                    <th className="py-3 px-4">Alert Type</th>
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">Test &amp; Paper Set</th>
                    <th className="py-3 px-4">Score / Outcome</th>
                    <th className="py-3 px-5">Recipient &amp; Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEmailAlerts.length > 0 ? (
                    filteredEmailAlerts.map(a => {
                      const badgeCls =
                        a.Alert_Type === 'REGISTRATION'
                          ? 'bg-blue-50 text-blue-900 border-blue-200'
                          : a.Alert_Type === 'EXAM_STARTED'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : a.Alert_Type === 'EVALUATION_COMPLETED'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : a.Alert_Type === 'VIDEO_EVALUATION'
                          ? 'bg-purple-50 text-purple-800 border-purple-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200';
                      const tsLabel = isNaN(Date.parse(a.Timestamp)) ? a.Timestamp : new Date(a.Timestamp).toLocaleString();
                      return (
                        <tr key={a.Alert_ID} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-5 text-[11px] font-mono text-slate-500 whitespace-nowrap">
                            {tsLabel}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border ${badgeCls}`}>
                              {a.Alert_Type.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-bold text-slate-900 block">{a.Candidate_Name}</span>
                            <span className="text-[11px] font-mono text-slate-400 block">
                              {a.Candidate_ID}{a.Candidate_Email ? ` • ${a.Candidate_Email}` : ''}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-semibold text-slate-800 block">{a.Assessment_Name || '—'}</span>
                            {a.Set_Code && (
                              <span className="inline-block mt-0.5 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-blue-50 text-blue-900 border border-blue-200">
                                {a.Set_Code.replace('_', ' ')}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-extrabold text-blue-900 block">{a.Score_Summary || '—'}</span>
                            <span className="text-[11px] text-slate-500 block max-w-xs truncate" title={a.Details}>
                              {a.Details}
                            </span>
                          </td>
                          <td className="py-3.5 px-5">
                            <span className="text-[11px] font-mono text-slate-600 block">{a.Recipient_Email}</span>
                            <span className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold ${
                              a.Delivery_Status === 'FAILED'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                              {a.Delivery_Status}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                        No email alerts recorded yet. Click &ldquo;Send Test Alert Email&rdquo; above or register/complete an exam to see live alerts here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL */}
      {selectedCandidate && (
        <CandidateDetailModal
          candidate={selectedCandidate}
          isOpen={Boolean(selectedCandidate)}
          onClose={() => setSelectedCandidate(null)}
        />
      )}

      {/* REPORT VIEWER MODAL */}
      {isReportModalOpen && (
        <ReportViewerModal
          isOpen={isReportModalOpen}
          onClose={() => setIsReportModalOpen(false)}
        />
      )}

    </div>
  );
};
