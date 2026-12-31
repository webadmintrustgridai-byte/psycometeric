/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * RecruiterDashboard.tsx - Candidate Management, Lab Scheduling & 10 Metric Analytics
 */

import React, { useState } from 'react';
import { Candidate, CONSOLIDATED_ASSESSMENTS } from '../../types';
import { ApiService, indiaToday } from '../../services/apiService';
import { currentAttempt, isFinished, percentOf } from '../../utils/attempts';
import { CandidateDatabase } from '../admin/CandidateDatabase';
import { CandidateRegistrationModal } from '../candidate/CandidateRegistrationModal';
import { CandidateDetailModal } from './CandidateDetailModal';
import { Calendar, PlayCircle, RotateCcw } from 'lucide-react';

interface RecruiterDashboardProps {
  /** Changes whenever the stored data changed. */
  revision: number;
  onChange: () => void;
  onOpenCandidateDrawer: (candidate: Candidate) => void;
}

export const RecruiterDashboard: React.FC<RecruiterDashboardProps> = ({
  onChange
}) => {
  const candidates = ApiService.getCandidates();
  const assignments = ApiService.getAssignments();
  const attempts = ApiService.getAttempts();
  const assessmentMaster = ApiService.getAssessmentMaster();

  // Modals State
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [detailModalTab, setDetailModalTab] = useState<'PSYCHOMETRICS' | 'ACADEMIC_EXAMS' | 'ADMIN_CONTROLS'>('PSYCHOMETRICS');
  const [scheduleModalCandidate, setScheduleModalCandidate] = useState<Candidate | null>(null);
  const [retakeModalCandidate, setRetakeModalCandidate] = useState<Candidate | null>(null);

  // Scheduling Form
  const [schedAssessmentId, setSchedAssessmentId] = useState('ASM_APTITUDE');
  const [schedDate, setSchedDate] = useState(indiaToday);
  const [schedTime, setSchedTime] = useState('10:00');
  const [schedDuration, setSchedDuration] = useState(30);

  // Retake Form
  const [retakeAssessmentId, setRetakeAssessmentId] = useState('ASM_APTITUDE');
  const [retakeReason, setRetakeReason] = useState('');

  // Live Assessment Controller State
  const liveStates = ApiService.getAssessmentLiveState();

  const handleToggleAssessmentLive = (asmId: string) => {
    const isCurrentlyLive = liveStates[asmId] === true;
    const nextState = !isCurrentlyLive;
    ApiService.setAssessmentLiveState(asmId, nextState);
    onChange();
  };

  const handleToggleAllAssessments = (enable: boolean) => {
    ApiService.setAllAssessmentsLive(enable);
    onChange();
  };

  // ==========================================
  // 10 METRIC ANALYTICS (PART 13 REQUIREMENT)
  // ==========================================
  const totalCandidates = candidates.length;
  const pendingRegistrations = candidates.filter(c => c.Registration_Status === 'PENDING_APPROVAL').length;
  const approvedCandidates = candidates.filter(c => c.Registration_Status === 'APPROVED').length;
  const profileCompleted = candidates.filter(c => c.Profile_Status === 'PROFILE_COMPLETED').length;

  const scheduledAssignments = assignments.filter(a => a.Assignment_Status === 'SCHEDULED').length;
  const inProgressAttempts = attempts.filter(a => a.Attempt_Status === 'IN_PROGRESS').length;
  const completedAttempts = attempts.filter(isFinished);
  const assessmentsCompletedCount = completedAttempts.length;

  // Candidates yet to complete all 3 assessments
  const candidatesYetToComplete = candidates.filter(c => {
    return CONSOLIDATED_ASSESSMENTS.some(a => !isFinished(currentAttempt(attempts, c.Candidate_ID, a.assessmentId)));
  }).length;

  const percents = completedAttempts.map(percentOf);
  const averageScore = percents.length > 0 ? `${Math.round(percents.reduce((a, b) => a + b, 0) / percents.length)}%` : '-';
  const highestScore = percents.length > 0 ? `${Math.max(...percents)}%` : '-';

  const handleApprove = (c: Candidate) => {
    ApiService.approveRegistration(c.Candidate_ID, 'USR_ADMIN_001');
    onChange();
  };

  const handleReject = (c: Candidate) => {
    ApiService.rejectRegistration(c.Candidate_ID, 'USR_ADMIN_001');
    onChange();
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleModalCandidate) return;

    ApiService.scheduleAssessment({
      candidateIds: [scheduleModalCandidate.Candidate_ID],
      assessmentId: schedAssessmentId,
      scheduledDate: schedDate,
      scheduledStartTime: schedTime,
      durationMinutes: schedDuration,
      adminId: 'USR_ADMIN_001'
    });

    onChange();
    setScheduleModalCandidate(null);
    alert(`Assessment scheduled for ${scheduleModalCandidate.Full_Name} on ${schedDate} at ${schedTime}.`);
  };

  const handleRetakeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!retakeModalCandidate) return;

    ApiService.authorizeRetake(
      retakeModalCandidate.Candidate_ID,
      retakeAssessmentId,
      'USR_ADMIN_001',
      retakeReason
    );

    onChange();
    setRetakeModalCandidate(null);
    alert(`Retake authorized for ${retakeModalCandidate.Full_Name}. Reason recorded in audit log.`);
  };

  const handleClearAllRecords = () => {
    // Typing the word prevents deleting everything with one wrong click.
    if (window.prompt('This permanently deletes all candidates, attempts and answers, also in the Google Sheet. It cannot be undone. Questions and batches stay.\n\nType DELETE to continue.') === 'DELETE') {
      ApiService.clearAllCandidateRecords('ADM_001');
      onChange();
      alert('All candidate records have been deleted.');
    }
  };

  return (
    <div className="space-y-6">
      <CandidateDatabase
        onChange={onChange}
        onRegister={() => setIsRegisterModalOpen(true)}
        onDeleteAll={handleClearAllRecords}
        onOpen={(c, tab) => { setSelectedCandidate(c); setDetailModalTab(tab); }}
        onSchedule={setScheduleModalCandidate}
        onRetake={setRetakeModalCandidate}
        onDecide={(c, isApproved) => (isApproved ? handleApprove(c) : handleReject(c))}
      />

      {/* 10 DASHBOARD STATISTIC CARDS (PART 13 REQUIREMENT) */}
      <div>
        <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider mb-3">Overview</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase block">Total Candidates</span>
            <span className="text-2xl font-black text-slate-900 mt-1 block">{totalCandidates}</span>
            <span className="text-[10px] text-slate-400">Enrolled in system</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-amber-600 uppercase block">Pending Review</span>
            <span className="text-2xl font-black text-amber-700 mt-1 block">{pendingRegistrations}</span>
            <span className="text-[10px] text-amber-600">Awaiting approval</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-emerald-600 uppercase block">Approved</span>
            <span className="text-2xl font-black text-emerald-700 mt-1 block">{approvedCandidates}</span>
            <span className="text-[10px] text-emerald-600">Ready for testing</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-blue-900 uppercase block">Profile Completed</span>
            <span className="text-2xl font-black text-blue-900 mt-1 block">{profileCompleted}</span>
            <span className="text-[10px] text-slate-400">10th, 12th & College</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-500 uppercase block">Scheduled</span>
            <span className="text-2xl font-black text-slate-800 mt-1 block">{scheduledAssignments}</span>
            <span className="text-[10px] text-slate-400">Dates set</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-purple-600 uppercase block">In Progress</span>
            <span className="text-2xl font-black text-purple-700 mt-1 block">{inProgressAttempts}</span>
            <span className="text-[10px] text-purple-600">Live active sessions</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-emerald-600 uppercase block">Completed Tests</span>
            <span className="text-2xl font-black text-emerald-800 mt-1 block">{assessmentsCompletedCount}</span>
            <span className="text-[10px] text-emerald-600">Submitted tests</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-500 uppercase block">Yet to Complete</span>
            <span className="text-2xl font-black text-slate-700 mt-1 block">{candidatesYetToComplete}</span>
            <span className="text-[10px] text-slate-400">Missing 1+ assessments</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-blue-900 uppercase block">Average Score</span>
            <span className="text-2xl font-black text-blue-950 mt-1 block">{averageScore}</span>
            <span className="text-[10px] text-slate-400">Across completed tests</span>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-emerald-700 uppercase block">Highest Score</span>
            <span className="text-2xl font-black text-emerald-700 mt-1 block">{highestScore}</span>
            <span className="text-[10px] text-emerald-600">Best submitted test</span>
          </div>
        </div>
      </div>

      {/* CAMPUS ASSESSMENT LIVE CONTROLLER (ADMIN MASTER ACTIVATION) */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white rounded-3xl p-6 shadow-xl border border-blue-900/40 space-y-5">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
              <PlayCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">Campus Assessment Live Controller</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Admin Master Switch
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Open or close each assessment for everyone. Candidates also need a batch whose time window is open.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => handleToggleAllAssessments(true)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-lg transition-all flex items-center gap-1.5 border border-emerald-400/40"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              <span>Start All 3 Assessments for Everyone</span>
            </button>

            <button
              onClick={() => handleToggleAllAssessments(false)}
              className="px-3.5 py-2 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold rounded-xl transition-all border border-white/10 flex items-center gap-1.5"
            >
              <span>Stop / Close All</span>
            </button>
          </div>
        </div>

        {/* The 3 Assessment Control Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {assessmentMaster.map(asm => {
            const isLive = liveStates[asm.Assessment_ID] === true;
            return (
              <div
                key={asm.Assessment_ID}
                className={`p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                  isLive
                    ? 'bg-emerald-950/40 border-emerald-500/50 shadow-inner'
                    : 'bg-white/5 border-white/10'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1.5 ${
                      isLive
                        ? 'bg-emerald-500 text-emerald-950 font-black'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isLive ? 'bg-emerald-950 animate-ping' : 'bg-slate-500'}`} />
                      <span>{isLive ? 'OPEN' : 'CLOSED'}</span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {asm.Duration_Minutes} Mins • 30 Qs
                    </span>
                  </div>

                  <h3 className="font-bold text-sm text-white leading-snug">
                    {asm.Assessment_Name}
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {asm.Assessment_Type === 'APTITUDE'
                      ? 'Quantitative and logical reasoning'
                      : asm.Assessment_Type === 'COMPREHENSION'
                      ? 'Three reading passages with 10 questions each'
                      : 'Emotional intelligence and situational judgement'}
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-white/10 flex items-center justify-between">
                  <span className="text-[10px] text-slate-400">
                    {isLive ? 'Open during each batch window' : 'Closed for every batch'}
                  </span>
                  <button
                    onClick={() => handleToggleAssessmentLive(asm.Assessment_ID)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all shadow-md flex items-center gap-1.5 ${
                      isLive
                        ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/40'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-black'
                    }`}
                  >
                    <span>{isLive ? 'Stop Assessment' : 'Start Assessment'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* MODAL 1: REGISTRATION MODAL */}
      <CandidateRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        onSuccess={onChange}
      />

      {/* MODAL 2: CANDIDATE DETAIL DRAWER & ADMIN MASTER CONTROLS */}
      {selectedCandidate && (
        <CandidateDetailModal
          candidate={selectedCandidate}
          isOpen={Boolean(selectedCandidate)}
          initialTab={detailModalTab}
          onClose={() => setSelectedCandidate(null)}
          onCandidateUpdated={onChange}
        />
      )}

      {/* MODAL 3: SCHEDULE LAB ASSESSMENT */}
      {scheduleModalCandidate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-900 text-white flex items-center justify-center">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Schedule assessment</h3>
                <p className="text-xs text-slate-500">Candidate: {scheduleModalCandidate.Full_Name}</p>
              </div>
            </div>

            <form onSubmit={handleScheduleSubmit} className="space-y-4">
              <p className="text-xs text-slate-700 bg-blue-50 border border-blue-200 rounded-xl p-3">
                Candidates can start only during the time window of their batch. The date and time here are a note. The duration applies to this candidate.
              </p>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Select Assessment</label>
                <select
                  value={schedAssessmentId}
                  onChange={e => setSchedAssessmentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                >
                  {assessmentMaster.map(a => (
                    <option key={a.Assessment_ID} value={a.Assessment_ID}>{a.Assessment_Name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Scheduled Date</label>
                <input
                  type="date"
                  required
                  value={schedDate}
                  onChange={e => setSchedDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Time</label>
                  <input
                    type="time"
                    required
                    value={schedTime}
                    onChange={e => setSchedTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Duration (Mins)</label>
                  <input
                    type="number"
                    min="5"
                    max="300"
                    value={schedDuration}
                    onChange={e => setSchedDuration(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setScheduleModalCandidate(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-900 hover:bg-blue-800 text-white rounded-xl text-xs font-bold shadow-md"
                >
                  Confirm Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: AUTHORIZE RETAKE */}
      {retakeModalCandidate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-700 flex items-center justify-center">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Authorize Assessment Retake</h3>
                <p className="text-xs text-slate-500">Candidate: {retakeModalCandidate.Full_Name}</p>
              </div>
            </div>

            <form onSubmit={handleRetakeSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Assessment to Unlock</label>
                <select
                  value={retakeAssessmentId}
                  onChange={e => setRetakeAssessmentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-semibold"
                >
                  {assessmentMaster.map(a => (
                    <option key={a.Assessment_ID} value={a.Assessment_ID}>{a.Assessment_Name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Reason (recorded in the audit log)</label>
                <textarea
                  rows={3}
                  required
                  value={retakeReason}
                  onChange={e => setRetakeReason(e.target.value)}
                  placeholder="For example: power failure during question 14."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRetakeModalCandidate(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold shadow-md"
                >
                  Authorize Retake
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
