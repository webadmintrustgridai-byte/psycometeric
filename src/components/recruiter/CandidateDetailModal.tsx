/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * CandidateDetailModal.tsx - Results, marks and administrator changes of one candidate
 */

import React, { useEffect, useState } from 'react';
import {
  AcademicProfileRecord, Candidate, CandidateFullAcademicProfile, CONSOLIDATED_ASSESSMENTS, EntranceExamRecord, formatSetLabel
} from '../../types';
import { ApiService } from '../../services/apiService';
import { currentAttempt, formatMoment, isFinished, percentOf } from '../../utils/attempts';
import { RadarChart } from '../common/RadarChart';
import { BrainCircuit, Download, GraduationCap, RotateCcw, Save, Sliders, X } from 'lucide-react';

type Tab = 'PSYCHOMETRICS' | 'ACADEMIC_EXAMS' | 'ADMIN_CONTROLS';

interface CandidateDetailModalProps {
  candidate: Candidate;
  isOpen: boolean;
  onClose: () => void;
  initialTab?: Tab;
  onCandidateUpdated?: () => void;
}

const ADMIN_ID = 'ADM_001';
const EXAMS = [
  { name: 'JEE_MAIN', label: 'JEE Main' },
  { name: 'JEE_ADVANCED', label: 'JEE Advanced' },
  { name: 'BITSAT', label: 'BITSAT' },
  { name: 'GATE', label: 'GATE' }
] as const;
const EXAM_FIELDS = ['Score', 'Percentile', 'Rank'] as const;

const MARKS: { level: AcademicProfileRecord['Education_Level']; title: string; fields: { key: keyof AcademicProfileRecord; label: string; max: number }[] }[] = [
  { level: '10TH', title: '10th standard', fields: [
    { key: 'Mathematics_Marks', label: 'Mathematics', max: 200 }, { key: 'Science_Marks', label: 'Science', max: 200 },
    { key: 'English_Marks', label: 'English', max: 200 }, { key: 'Percentage', label: 'Percentage', max: 100 }] },
  { level: '12TH', title: '12th standard', fields: [
    { key: 'Mathematics_Marks', label: 'Mathematics', max: 200 }, { key: 'Physics_Marks', label: 'Physics', max: 200 },
    { key: 'Chemistry_Marks', label: 'Chemistry', max: 200 }, { key: 'English_Marks', label: 'English', max: 200 },
    { key: 'Percentage', label: 'Percentage', max: 100 }] },
  { level: 'COLLEGE_SEMESTER', title: 'College', fields: [
    { key: 'Overall_CGPA', label: 'Overall CGPA', max: 10 }, { key: 'Backlogs', label: 'Backlogs', max: 99 }] }
];

const DETAILS: { key: keyof Candidate; label: string; type?: string }[] = [
  { key: 'Full_Name', label: 'Full name' },
  { key: 'Primary_Email', label: 'Contact email', type: 'email' },
  { key: 'Mobile_Number', label: 'Mobile' },
  { key: 'WhatsApp_Number', label: 'WhatsApp' },
  { key: 'College_Name', label: 'College' },
  { key: 'Department', label: 'Department' },
  { key: 'Degree', label: 'Degree' },
  { key: 'Academic_Year', label: 'Academic year' },
  { key: 'Current_Semester', label: 'Semester' },
  { key: 'College_ID_Number', label: 'College ID number' }
];

const asText = (value: unknown) => (value === undefined || value === null ? '' : String(value));
/** An empty field means that nothing is recorded, not zero. */
const asNumber = (text: string | undefined) => (text === undefined || text.trim() === '' ? undefined : Number(text));

export const CandidateDetailModal: React.FC<CandidateDetailModalProps> = ({
  candidate, isOpen, onClose, initialTab = 'PSYCHOMETRICS', onCandidateUpdated
}) => {
  const id = candidate.Candidate_ID;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [loadState, setLoadState] = useState<'LOADING' | 'READY' | 'FAILED'>('LOADING');
  const [academic, setAcademic] = useState<AcademicProfileRecord[]>(() => ApiService.getAcademicProfiles(id));
  const [exams, setExams] = useState<EntranceExamRecord[]>(() => ApiService.getEntranceExams(id));
  /** Only what the administrator changed, so that nothing else is written. */
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [resetting, setResetting] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => setTab(initialTab), [initialTab]);

  const load = async () => {
    setLoadState('LOADING');
    const record = await ApiService.fetchCandidateRecord(id).catch(() => null);
    if (record) {
      setAcademic(record.academic);
      setExams(record.exams);
    }
    setLoadState(record ? 'READY' : 'FAILED');
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && Object.keys(changes).length === 0) onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [changes, onClose]);

  if (!isOpen) return null;

  const stored = ApiService.getCandidates().find(c => c.Candidate_ID === id) || candidate;
  const attempts = ApiService.getAttempts();
  const results = ApiService.getAssessmentResults(id);
  const assignments = ApiService.getAssignmentsForCandidate(id);
  const psychometric = currentAttempt(attempts, id, 'ASM_EI_SITUATIONAL');
  const radar = results
    .filter(r => psychometric && isFinished(psychometric) && r.Attempt_ID === psychometric.Attempt_ID)
    .map(r => ({ label: r.Section_Name, value: r.Percentage, maxValue: 100 }));
  const hasResults = CONSOLIDATED_ASSESSMENTS.some(a => {
    const attempt = currentAttempt(attempts, id, a.assessmentId);
    return attempt && isFinished(attempt);
  });
  const hasChanges = Object.keys(changes).length > 0;

  const markOf = (level: string, key: keyof AcademicProfileRecord) => asText(academic.find(r => r.Education_Level === level)?.[key]);
  const examOf = (name: string, key: (typeof EXAM_FIELDS)[number]) => asText(exams.find(e => e.Examination_Name === name)?.[key]);
  /** Connects an input to the changes. Typing the stored value again removes the change. */
  const bind = (key: string, before: string) => ({
    value: changes[key] ?? before,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setChanges(current => {
        const { [key]: _, ...others } = current;
        return value === before ? others : { ...others, [key]: value };
      });
    }
  });

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const changed = (prefix: string) => Object.keys(changes).some(key => key.startsWith(prefix));
    const mark = (level: string, key: keyof AcademicProfileRecord) => asNumber(changes[`mark:${level}:${key}`] ?? markOf(level, key));
    const base = (level: string) => academic.find(r => r.Education_Level === level);
    /** The sum of all subjects also has subjects that are not listed here, so it is kept, not calculated. */
    const total = (level: string) => base(level)?.Total_Marks;

    const profile: Partial<CandidateFullAcademicProfile> = {};
    if (changed('mark:10TH')) {
      profile.sslc10 = {
        schoolName: base('10TH')?.School_or_College || '', board: base('10TH')?.Board_or_University || '', passingYear: asText(base('10TH')?.Passing_Year),
        mathsMarks: mark('10TH', 'Mathematics_Marks'), scienceMarks: mark('10TH', 'Science_Marks'), englishMarks: mark('10TH', 'English_Marks'),
        totalMarks: total('10TH'), percentage: mark('10TH', 'Percentage')
      };
    }
    if (changed('mark:12TH')) {
      profile.hsc12 = {
        schoolName: base('12TH')?.School_or_College || '', board: base('12TH')?.Board_or_University || '', passingYear: asText(base('12TH')?.Passing_Year),
        mathsMarks: mark('12TH', 'Mathematics_Marks'), physicsMarks: mark('12TH', 'Physics_Marks'), chemistryMarks: mark('12TH', 'Chemistry_Marks'),
        englishMarks: mark('12TH', 'English_Marks'), totalMarks: total('12TH'), percentage: mark('12TH', 'Percentage')
      };
    }
    if (changed('mark:COLLEGE_SEMESTER')) {
      const detail = (key: keyof Candidate) => changes[`detail:${key}`] ?? asText(stored[key]);
      profile.college = {
        collegeName: detail('College_Name'), degree: detail('Degree'), department: detail('Department'),
        academicYear: detail('Academic_Year'), currentSemester: detail('Current_Semester'), semesters: [],
        overallCGPA: mark('COLLEGE_SEMESTER', 'Overall_CGPA'), backlogs: mark('COLLEGE_SEMESTER', 'Backlogs'),
        arrearsHistory: base('COLLEGE_SEMESTER')?.Arrears_History || ''
      };
    }

    const changedExams = EXAMS.filter(exam => changed(`exam:${exam.name}:`)).map(exam => {
      const before = exams.find(e => e.Examination_Name === exam.name);
      const value = (key: (typeof EXAM_FIELDS)[number]) => asNumber(changes[`exam:${exam.name}:${key}`] ?? examOf(exam.name, key));
      return {
        Exam_Record_ID: before?.Exam_Record_ID || `ENT_${exam.name}_${id}`,
        Candidate_ID: id,
        Examination_Name: exam.name,
        Examination_Year: asText(before?.Examination_Year),
        Score: value('Score'), Percentile: value('Percentile'), Rank: value('Rank'),
        Scorecard_URL: before?.Scorecard_URL
      } as EntranceExamRecord;
    });

    const details: Partial<Candidate> = Object.fromEntries(
      DETAILS.filter(d => changes[`detail:${d.key}`] !== undefined).map(d => [d.key, changes[`detail:${d.key}`].trim()]));
    if (details.Primary_Email) details.Email = details.Primary_Email;

    try {
      if (Object.keys(details).length > 0 || Object.keys(profile).length > 0 || changedExams.length > 0) {
        ApiService.adminUpdateCandidateMaster(ADMIN_ID, id, {
          // Older versions of the Google Apps Script refuse an update without the email.
          candidate: { Primary_Email: stored.Primary_Email, ...details },
          ...(Object.keys(profile).length > 0 && { academicProfile: profile }),
          ...(changedExams.length > 0 && { entranceExams: changedExams })
        });
      }
      CONSOLIDATED_ASSESSMENTS.forEach(a => {
        const minutes = asNumber(changes[`minutes:${a.assessmentId}`]);
        const allowed = asNumber(changes[`allowed:${a.assessmentId}`]);
        if (minutes || allowed) {
          ApiService.adminOverrideAssessment(id, a.assessmentId, ADMIN_ID, {
            ...(minutes && { durationMinutes: minutes }), ...(allowed && { attemptsAllowed: allowed }), reason: 'Changed in the candidate details'
          });
        }
      });
      setAcademic(ApiService.getAcademicProfiles(id));
      setExams(ApiService.getEntranceExams(id));
      setChanges({});
      setMessage({ text: 'Changes saved.' });
      onCandidateUpdated?.();
    } catch (error: any) {
      setMessage({ text: error.message, isError: true });
    }
  };

  const reset = (assessmentId: string) => {
    ApiService.adminOverrideAssessment(id, assessmentId, ADMIN_ID, { unlockRetake: true, resetAttempt: true, reason: reason.trim() });
    setResetting('');
    setReason('');
    setMessage({ text: 'The candidate can take this assessment again, within the time window of their batch.' });
    onCandidateUpdated?.();
  };

  const downloadReport = async () => {
    try {
      const { ReportGenerator } = await import('../../services/reportGenerator');
      ReportGenerator.generatePsychometricPdf(stored);
    } catch {
      setMessage({ text: 'The report could not be created. Please try again.', isError: true });
    }
  };

  const input = 'mt-1 w-full px-3 py-2 text-sm font-normal rounded-xl border border-slate-300 bg-white disabled:bg-slate-100';
  const label = 'block text-xs font-bold text-slate-700';
  const card = 'p-5 rounded-2xl border border-slate-200 bg-slate-50';
  const recordNotice = loadState === 'LOADING'
    ? 'Loading the marks from the Google Sheet…'
    : loadState === 'FAILED' ? 'The marks could not be loaded from the Google Sheet, so they cannot be changed now.' : '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="candidate-title" className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start gap-3 flex-shrink-0">
          <div className="min-w-0 mr-auto">
            <h3 id="candidate-title" className="font-black text-slate-900">{stored.Full_Name}</h3>
            <p className="text-sm text-slate-600">{[id, stored.College_Name, stored.Department, stored.College_ID_Number].filter(Boolean).join(', ')}</p>
          </div>
          {hasResults && (
            <button type="button" onClick={downloadReport} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold whitespace-nowrap"><Download className="w-4 h-4" />PDF report</button>
          )}
          <button type="button" aria-label="Close" onClick={() => { if (!hasChanges || confirm('Close without saving your changes?')) onClose(); }} className="p-2 rounded-xl text-slate-600 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-4 border-b border-slate-200 flex gap-1 overflow-x-auto flex-shrink-0">
          {([
            ['PSYCHOMETRICS', 'Results', BrainCircuit], ['ACADEMIC_EXAMS', 'Marks and exams', GraduationCap], ['ADMIN_CONTROLS', 'Edit details and time limits', Sliders]
          ] as const).map(([key, text, Icon]) => (
            <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)} className={`py-3 px-3 text-sm font-bold border-b-2 inline-flex items-center gap-2 whitespace-nowrap ${tab === key ? 'border-blue-900 text-blue-900' : 'border-transparent text-slate-600'}`}>
              <Icon className="w-4 h-4" />{text}
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {message && (
            <p role={message.isError ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${message.isError ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>{message.text}</p>
          )}

          {tab === 'PSYCHOMETRICS' && (
            <>
              {CONSOLIDATED_ASSESSMENTS.map(a => {
                const attempt = currentAttempt(attempts, id, a.assessmentId);
                const isDone = attempt && isFinished(attempt);
                return (
                  <section key={a.assessmentId} className={card}>
                    <div className="flex items-baseline justify-between gap-3">
                      <h4 className="font-black text-slate-900">{a.name}</h4>
                      <span className="font-black text-slate-900 whitespace-nowrap">{isDone ? `${attempt.Score}/${attempt.Total_Marks} (${percentOf(attempt)}%)` : attempt ? 'In progress' : 'Not started'}</span>
                    </div>
                    {isDone && (
                      <>
                        <p className="text-sm text-slate-600">
                          {formatSetLabel(attempt.Set_Code)}, submitted {formatMoment(attempt.End_Timestamp)}, {attempt.Answered_Questions} of {attempt.Total_Questions} answered
                          {attempt.Tab_Switch_Warnings ? `, left the test tab ${attempt.Tab_Switch_Warnings} times` : ''}
                        </p>
                        <ul className="mt-3 space-y-2">
                          {results.filter(r => r.Attempt_ID === attempt.Attempt_ID).map(r => (
                            <li key={r.Result_ID}>
                              <div className="flex justify-between gap-3 text-sm"><span>{r.Section_Name}</span><span className="tabular-nums font-bold">{r.Score}/{r.Total_Marks} ({r.Percentage}%)</span></div>
                              <div className="mt-1 h-1.5 bg-slate-200 rounded-r"><div className="h-1.5 rounded-r bg-blue-700" style={{ width: `${r.Percentage}%` }} /></div>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>
                );
              })}
              {radar.length >= 3 && (
                <section className={`${card} flex flex-col items-center`}>
                  <h4 className="font-black text-slate-900">Psychometric profile</h4>
                  <p className="text-sm text-slate-600 mb-2">Percent of the marks available in each section</p>
                  <RadarChart data={radar} size={300} />
                </section>
              )}
            </>
          )}

          {tab === 'ACADEMIC_EXAMS' && (
            <>
              {recordNotice && <p role="status" className="text-sm text-slate-700">{recordNotice}</p>}
              <div className="grid md:grid-cols-2 gap-4">
                {MARKS.map(group => {
                  const record = academic.find(r => r.Education_Level === group.level);
                  return (
                    <section key={group.level} className={card}>
                      <h4 className="font-black text-slate-900">{group.title}</h4>
                      <p className="text-sm text-slate-600">{[record?.School_or_College, record?.Board_or_University, record?.Passing_Year].filter(Boolean).join(', ') || 'Not recorded'}</p>
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                        {group.fields.map(f => <div key={f.key}><dt className="text-slate-600">{f.label}</dt><dd className="font-bold text-slate-900">{markOf(group.level, f.key) || 'Not recorded'}</dd></div>)}
                      </dl>
                    </section>
                  );
                })}
                <section className={card}>
                  <h4 className="font-black text-slate-900">Entrance exams</h4>
                  {exams.length === 0 && <p className="text-sm text-slate-600">Not recorded</p>}
                  <ul className="mt-2 space-y-2 text-sm">
                    {exams.map(e => (
                      <li key={e.Examination_Name}><b>{EXAMS.find(x => x.name === e.Examination_Name)?.label || e.Examination_Name}</b>{e.Examination_Year ? ` ${e.Examination_Year}` : ''}: {EXAM_FIELDS.filter(f => asText(e[f])).map(f => `${f.toLowerCase()} ${e[f]}`).join(', ') || 'no scores recorded'}</li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}

          {tab === 'ADMIN_CONTROLS' && (
            <form onSubmit={save} className="space-y-5">
              <section className={card}>
                <h4 className="font-black text-slate-900">Time and attempts</h4>
                <div className="mt-3 grid md:grid-cols-3 gap-4">
                  {CONSOLIDATED_ASSESSMENTS.map(a => {
                    const assignment = assignments.find(x => x.Assessment_ID === a.assessmentId);
                    const minutes = assignment?.Duration_Minutes || ApiService.getAssessmentMaster().find(m => m.Assessment_ID === a.assessmentId)?.Duration_Minutes;
                    return (
                      <div key={a.assessmentId} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                        <p className="text-sm font-bold text-slate-900">{a.shortName}</p>
                        <label className={label}>Minutes<input type="number" min={5} max={300} required {...bind(`minutes:${a.assessmentId}`, asText(minutes))} className={input} /></label>
                        <label className={label}>Attempts allowed<input type="number" min={1} max={10} required {...bind(`allowed:${a.assessmentId}`, asText(assignment?.Attempt_Allowed || 1))} className={input} /></label>
                        {currentAttempt(attempts, id, a.assessmentId) && resetting !== a.assessmentId && (
                          <button type="button" onClick={() => { setResetting(a.assessmentId); setReason(''); }} className="inline-flex items-center gap-1.5 text-sm font-bold text-rose-800"><RotateCcw className="w-4 h-4" />Reset attempt</button>
                        )}
                        {resetting === a.assessmentId && (
                          <div className="space-y-2">
                            <label className={label}>Why? The current answers and score will not count.<input autoFocus value={reason} onChange={e => setReason(e.target.value)} className={input} /></label>
                            <div className="flex gap-3 text-sm font-bold">
                              <button type="button" disabled={reason.trim().length < 5} onClick={() => reset(a.assessmentId)} className="text-rose-800 disabled:text-slate-400">Reset</button>
                              <button type="button" onClick={() => setResetting('')} className="text-slate-700">Cancel</button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className={card}>
                <h4 className="font-black text-slate-900">Details</h4>
                <p className="text-sm text-slate-600">Changing the contact email does not change the email used to sign in.</p>
                <div className="mt-3 grid sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {DETAILS.map(d => (
                    <label key={d.key} className={label}>{d.label}<input type={d.type || 'text'} required={d.key === 'Full_Name' || d.key === 'Primary_Email'} {...bind(`detail:${d.key}`, asText(stored[d.key]))} className={input} /></label>
                  ))}
                </div>
              </section>

              <section className={card}>
                <h4 className="font-black text-slate-900">Marks and entrance exams</h4>
                <p className="text-sm text-slate-600">{recordNotice || 'Leave a field empty when the mark is not known.'}</p>
                {loadState === 'FAILED' && <button type="button" onClick={() => void load()} className="text-sm font-bold text-blue-800">Try again</button>}
                <fieldset disabled={loadState !== 'READY'} className="mt-3 space-y-4">
                  {MARKS.map(group => (
                    <div key={group.level}>
                      <p className="text-sm font-bold text-slate-900">{group.title}</p>
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                        {group.fields.map(f => <label key={f.key} className={label}>{f.label}<input type="number" step="any" min={0} max={f.max} {...bind(`mark:${group.level}:${f.key}`, markOf(group.level, f.key))} className={input} /></label>)}
                      </div>
                    </div>
                  ))}
                  {EXAMS.map(exam => (
                    <div key={exam.name}>
                      <p className="text-sm font-bold text-slate-900">{exam.label}</p>
                      <div className="grid grid-cols-3 gap-3">
                        {EXAM_FIELDS.map(f => <label key={f} className={label}>{f}<input type="number" step="any" max={f === 'Percentile' ? 100 : undefined} {...bind(`exam:${exam.name}:${f}`, examOf(exam.name, f))} className={input} /></label>)}
                      </div>
                    </div>
                  ))}
                </fieldset>
              </section>

              <div className="flex justify-end">
                <button disabled={!hasChanges} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold disabled:bg-slate-200 disabled:text-slate-500"><Save className="w-4 h-4" />Save changes</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
