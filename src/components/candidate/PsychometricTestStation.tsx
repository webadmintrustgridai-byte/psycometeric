/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * PsychometricTestStation.tsx - One running assessment
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { AssessmentAttempt, Candidate, formatSetLabel } from '../../types';
import { ApiService, isFinished, serverNow, SYNC_REFUSED_EVENT, SyncProblem } from '../../services/apiService';
import { OptionKey, optionOrder } from '../../utils/optionOrder';
import {
  AlertTriangle, ArrowLeft, ArrowRight, Bookmark, BookOpen, CheckCircle2, Clock, CloudOff, Maximize2, Send, ShieldAlert
} from 'lucide-react';

interface PsychometricTestStationProps {
  candidate: Candidate;
  /** The stored attempt. The portal reads it again after each download, so more time or a reset arrives here. */
  attempt: AssessmentAttempt | undefined;
  onSync: () => void;
  onClose: (message?: string) => void;
}

type Delivery = 'SENDING' | 'SENT' | 'WAITING' | 'REFUSED';

const TIME_WARNINGS = [600, 300, 60];
const THEMES = [
  { badge: 'bg-blue-700 text-white', border: 'border-blue-300' },
  { badge: 'bg-emerald-700 text-white', border: 'border-emerald-300' },
  { badge: 'bg-purple-700 text-white', border: 'border-purple-300' }
];

const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

/** Tells the candidate whether the answers have arrived, and keeps sending them until they have. */
const SubmittedScreen: React.FC<{ attempt: AssessmentAttempt; title: string; candidate: Candidate; onClose: () => void }> = ({
  attempt, title, candidate, onClose
}) => {
  const [delivery, setDelivery] = useState<Delivery>('SENDING');
  const [reason, setReason] = useState('');

  useEffect(() => {
    let isOpen = true;
    const update = (refusal?: string) => {
      if (!isOpen) return;
      if (refusal) {
        setReason(refusal);
        setDelivery('REFUSED');
      } else setDelivery(ApiService.getWaitingCount() > 0 ? 'WAITING' : 'SENT');
    };
    const refused = (event: Event) => {
      const problem = (event as CustomEvent<SyncProblem>).detail;
      if (problem.action === 'submitAssessment' && problem.attemptId === attempt.Attempt_ID) update(problem.message);
    };
    window.addEventListener(SYNC_REFUSED_EVENT, refused);
    // The refusal event may have fired before this screen opened, so the reply is checked too.
    void Promise.resolve(ApiService.getSubmissionReply(attempt.Attempt_ID)).then(reply =>
      update(reply && !reply.success && ApiService.getWaitingCount() === 0 ? reply.message || 'The submission was not accepted.' : undefined));
    return () => {
      isOpen = false;
      window.removeEventListener(SYNC_REFUSED_EVENT, refused);
    };
  }, [attempt.Attempt_ID]);

  useEffect(() => {
    if (delivery === 'SENT' && attempt.Attempt_Status === 'COMPLETED') {
      void confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 }, disableForReducedMotion: true });
    }
  }, [delivery, attempt.Attempt_Status]);

  useEffect(() => {
    if (delivery !== 'WAITING') return;
    const retry = async () => {
      await ApiService.flushSyncQueue();
      if (ApiService.getWaitingCount() === 0) setDelivery(current => (current === 'WAITING' ? 'SENT' : current));
    };
    const timer = setInterval(() => void retry(), 15_000);
    window.addEventListener('online', retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
    };
  }, [delivery]);

  useEffect(() => {
    if (delivery === 'SENT' || delivery === 'REFUSED') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [delivery]);

  const text = {
    SENDING: ['Sending your answers…', 'Please keep this page open for a moment.'],
    SENT: ['Your answers have been received', 'They can no longer be changed.'],
    WAITING: ['Your answers are saved on this computer, but not sent yet', 'There is a problem with the connection. Keep this page open. The answers are sent as soon as the connection is back.'],
    REFUSED: ['Your answers were not accepted', `${reason} Please tell your assessment coordinator before you leave.`]
  }[delivery];

  return (
    <div className="max-w-2xl mx-auto bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-5">
      {delivery === 'WAITING' ? <CloudOff className="w-10 h-10 text-amber-600 mx-auto" />
        : delivery === 'REFUSED' ? <AlertTriangle className="w-10 h-10 text-rose-700 mx-auto" />
        : delivery === 'SENDING' ? <Clock className="w-10 h-10 text-slate-500 mx-auto" />
        : <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" />}
      <div>
        <h1 className="text-xl font-black text-slate-900">{title}</h1>
        <p className="text-sm text-slate-600 mt-1">{candidate.Full_Name}, {formatSetLabel(attempt.Set_Code)}, {attempt.Answered_Questions} of {attempt.Total_Questions} answered</p>
        {attempt.Attempt_Status === 'TIME_EXPIRED' && <p className="text-sm text-slate-600">Submitted automatically because the time ended.</p>}
      </div>
      <div role="status">
        <p className="font-bold text-slate-900">{text[0]}</p>
        <p className="text-sm text-slate-700">{text[1]}</p>
      </div>
      <button type="button" onClick={onClose} className="px-5 py-3 bg-blue-800 hover:bg-blue-900 text-white rounded-xl text-sm font-bold inline-flex items-center gap-2">
        Return to my assessments<ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
};

export const PsychometricTestStation: React.FC<PsychometricTestStationProps> = ({ candidate, attempt: storedAttempt, onSync, onClose }) => {
  // The last known attempt keeps the screen stable while the stored one is replaced.
  const lastAttempt = useRef(storedAttempt);
  if (storedAttempt) lastAttempt.current = storedAttempt;
  const attempt = lastAttempt.current as AssessmentAttempt;
  const attemptId = attempt.Attempt_ID;
  const assessment = ApiService.getAssessmentMaster().find(a => a.Assessment_ID === attempt.Assessment_ID);
  const title = assessment?.Assessment_Name || 'Assessment';

  // Fixed at the start, so a change in the question bank cannot move questions during the test.
  const questions = useMemo(
    () => ApiService.getTestQuestions(attempt.Assessment_ID, attempt.Set_Code || 'SET_A', attemptId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attemptId]
  );
  const startView = useMemo(() => ApiService.getTestView(attemptId), [attemptId]);

  const [index, setIndex] = useState(() => Math.min(startView.index, Math.max(0, questions.length - 1)));
  const [marked, setMarked] = useState<string[]>(startView.marked);
  const [warnings, setWarnings] = useState(startView.warnings);
  const warningCount = useRef(startView.warnings);
  const [answers, setAnswers] = useState<Record<string, OptionKey | ''>>(() =>
    Object.fromEntries(ApiService.getResponsesForAttempt(attemptId).map(r => [r.Question_ID, r.Selected_Answer])));
  const [submitted, setSubmitted] = useState<AssessmentAttempt | null>(isFinished(attempt) ? attempt : null);
  const hasSubmitted = useRef(isFinished(attempt));
  const [isConfirming, setIsConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const [timeNotice, setTimeNotice] = useState('');
  const [textSize, setTextSize] = useState<'text-sm' | 'text-base' | 'text-lg'>('text-base');
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [waiting, setWaiting] = useState(0);

  const readSeconds = useCallback(
    () => Math.max(0, Math.ceil((new Date(attempt.End_Timestamp_Deadline).getTime() - serverNow()) / 1000)),
    [attempt.End_Timestamp_Deadline]
  );
  const [secondsLeft, setSecondsLeft] = useState(readSeconds);

  const question = questions[index];
  const isRunning = !submitted && Boolean(question);

  /** Questions with the same passage, in the order of the test. */
  const passages = useMemo(() => {
    const groups: { key: string; from: number; to: number }[] = [];
    questions.forEach((q, i) => {
      if (!q.Passage_Text && !q.Passage_ID) return;
      const key = q.Passage_ID || q.Passage_Text!;
      const last = groups[groups.length - 1];
      if (last?.key === key && last.to === i - 1) last.to = i;
      else groups.push({ key, from: i, to: i });
    });
    return groups;
  }, [questions]);
  const passageIndex = passages.findIndex(p => index >= p.from && index <= p.to);
  const passageText = question?.Passage_Text ||
    (question?.Passage_ID && questions.find(q => q.Passage_ID === question.Passage_ID && q.Passage_Text)?.Passage_Text) || '';
  const theme = THEMES[Math.max(0, passageIndex) % THEMES.length];

  const answeredCount = questions.filter(q => answers[q.Question_ID]).length;
  const unanswered = questions.map((q, i) => (answers[q.Question_ID] ? 0 : i + 1)).filter(Boolean);

  // ---- Submission ----
  const submit = useCallback((type: 'MANUAL' | 'AUTO_TIME_EXPIRED') => {
    if (hasSubmitted.current) return;
    hasSubmitted.current = true;
    setIsConfirming(false);
    try {
      const { attempt: result } = ApiService.submitAssessmentAttempt(attemptId, type, { tabSwitchWarnings: warningCount.current });
      setSubmitted(result);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } catch {
      hasSubmitted.current = false;
      onClose('This attempt is no longer open. Please tell your assessment coordinator if you did not expect this.');
    }
  }, [attemptId, onClose]);

  // ---- Changes from the coordinator ----
  useEffect(() => {
    if (hasSubmitted.current) return;
    if (!storedAttempt || storedAttempt.Attempt_Status === 'SCHEDULED') {
      onClose('Your assessment coordinator reset this assessment. You can start it again when it is available.');
    } else if (isFinished(storedAttempt)) {
      hasSubmitted.current = true;
      setSubmitted(storedAttempt);
    }
  }, [storedAttempt, onClose]);

  useEffect(() => {
    const refused = (event: Event) => {
      const problem = (event as CustomEvent<SyncProblem>).detail;
      if (problem.attemptId !== attemptId || hasSubmitted.current) return;
      if (problem.action === 'startAssessment') {
        ApiService.discardAttempt(attemptId);
        onClose(problem.message);
      } else onSync();
    };
    window.addEventListener(SYNC_REFUSED_EVENT, refused);
    return () => window.removeEventListener(SYNC_REFUSED_EVENT, refused);
  }, [attemptId, onClose, onSync]);

  // ---- Time ----
  const previousSeconds = useRef(Infinity);
  useEffect(() => {
    if (!isRunning) return;
    const tick = () => {
      const left = readSeconds();
      const before = previousSeconds.current;
      previousSeconds.current = left;
      setSecondsLeft(left);
      setWaiting(ApiService.getWaitingCount());
      const passed = TIME_WARNINGS.filter(limit => before !== Infinity && before > limit && left <= limit).pop();
      if (passed) setTimeNotice(`${passed / 60} ${passed === 60 ? 'minute' : 'minutes'} left`);
      else if (left > before + 30) setTimeNotice('Your coordinator gave you more time');
      // A last look for extra time before the test submits itself.
      if (before > 45 && left <= 45) onSync();
      if (left <= 0) submit('AUTO_TIME_EXPIRED');
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isRunning, readSeconds, submit, onSync]);

  useEffect(() => {
    if (!timeNotice) return;
    const timer = setTimeout(() => setTimeNotice(''), 8000);
    return () => clearTimeout(timer);
  }, [timeNotice]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (isRunning) ApiService.saveTestView(attemptId, { index, marked, warnings });
  }, [attemptId, index, marked, warnings, isRunning]);

  // ---- Leaving the page and blocked actions ----
  useEffect(() => {
    if (!isRunning) return;
    const visibility = () => {
      if (!document.hidden) return;
      void ApiService.sendAnswers(attemptId);
      warningCount.current += 1;
      setWarnings(warningCount.current);
      setNotice(`You left the assessment tab. This has been recorded (${warningCount.current}).`);
      ApiService.logAudit(candidate.Candidate_ID, 'CANDIDATE', 'TAB_VISIBILITY_LOSS', 'ATTEMPT', attemptId, `Tab switch detected. Warning count: ${warningCount.current}`);
    };
    const fullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      if (!document.fullscreenElement && !hasSubmitted.current) setNotice('Please return to full screen to continue the assessment.');
    };
    const leave = () => void ApiService.sendAnswers(attemptId);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('fullscreenchange', fullscreen);
    window.addEventListener('pagehide', leave);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('fullscreenchange', fullscreen);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', warn);
    };
  }, [attemptId, candidate.Candidate_ID, isRunning]);

  const order = useMemo(() => (question ? optionOrder(attemptId, question) : []), [attemptId, question]);

  const choose = (answer: OptionKey | '') => {
    if (!isRunning) return;
    setAnswers(current => ({ ...current, [question.Question_ID]: answer }));
    ApiService.saveResponse({
      attemptId, candidateId: candidate.Candidate_ID, assessmentId: attempt.Assessment_ID, questionId: question.Question_ID, selectedAnswer: answer
    });
  };
  const toggleMark = () => setMarked(list =>
    (list.includes(question.Question_ID) ? list.filter(id => id !== question.Question_ID) : [...list, question.Question_ID]));
  const goTo = (target: number) => setIndex(Math.min(questions.length - 1, Math.max(0, target)));

  useEffect(() => {
    if (!isRunning) return;
    const keyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ['c', 'v', 'x', 'u', 's', 'p', 'a'].includes(key)) {
        event.preventDefault();
        setNotice('Copying, pasting, printing and selecting text are disabled during the assessment.');
        return;
      }
      if (event.key === 'PrintScreen') {
        event.preventDefault();
        setNotice('Screen capture is not permitted during the assessment.');
        return;
      }
      if (isConfirming) {
        if (event.key === 'Escape') setIsConfirming(false);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const position = '1234'.includes(key) ? '1234'.indexOf(key) : 'abcd'.indexOf(key);
      if (key.length === 1 && position >= 0) choose(order[position]);
      else if (event.key === 'ArrowRight') goTo(index + 1);
      else if (event.key === 'ArrowLeft') goTo(index - 1);
      else if (key === 'm') toggleMark();
    };
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  });

  if (submitted) return <SubmittedScreen attempt={submitted} title={title} candidate={candidate} onClose={() => onClose()} />;

  if (!question) {
    return (
      <div role="alert" className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
        <p className="font-bold text-slate-900">The questions of this assessment could not be loaded.</p>
        <p className="text-sm text-slate-700">Please tell your assessment coordinator. The time is running.</p>
        <button type="button" onClick={() => onClose()} className="px-5 py-3 bg-blue-800 text-white rounded-xl text-sm font-bold">Back</button>
      </div>
    );
  }

  const isMarked = marked.includes(question.Question_ID);
  const numberButton = (i: number) => {
    const q = questions[i];
    const isAnswered = Boolean(answers[q.Question_ID]);
    const hasMark = marked.includes(q.Question_ID);
    return (
      <button
        key={q.Question_ID}
        type="button"
        onClick={() => goTo(i)}
        aria-current={i === index ? 'step' : undefined}
        aria-label={`Question ${i + 1}, ${isAnswered ? 'answered' : 'not answered'}${hasMark ? ', marked for review' : ''}`}
        className={`relative h-10 rounded-lg text-sm font-bold border ${isAnswered ? 'bg-emerald-700 border-emerald-700 text-white' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'} ${i === index ? 'ring-2 ring-blue-800 ring-offset-2' : ''}`}
      >
        {i + 1}
        {hasMark && <span aria-hidden="true" className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-purple-600 border-2 border-white" />}
      </button>
    );
  };

  const navigator = (
    <section aria-label="Question navigator" className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-700" />Answered ({answeredCount})</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded border border-slate-400" />Not answered ({unanswered.length})</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-purple-600" />Marked ({marked.length})</span>
      </div>
      {passages.length > 0
        ? passages.map((p, n) => (
            <div key={p.from}>
              <p className="text-xs font-bold text-slate-700 mb-2">Passage {n + 1}</p>
              <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-5 xl:grid-cols-10 gap-2">{questions.slice(p.from, p.to + 1).map((_, i) => numberButton(p.from + i))}</div>
            </div>
          ))
        : <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-5 gap-2">{questions.map((_, i) => numberButton(i))}</div>}
      <button type="button" onClick={() => setIsConfirming(true)} className="w-full py-3 bg-blue-800 hover:bg-blue-900 text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2">
        <Send className="w-4 h-4" />Submit assessment
      </button>
      <p className="hidden lg:block text-xs text-slate-600">Keyboard: 1 to 4 choose an option, the arrow keys change the question, M marks it for review.</p>
    </section>
  );

  return (
    <div onContextMenu={event => event.preventDefault()} className="max-w-6xl mx-auto space-y-4 select-none">
      <div className="sticky top-[var(--header-height,64px)] z-20 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
        <div className="min-w-0 mr-auto">
          <h1 className="text-sm font-black text-slate-900 truncate">{title}</h1>
          <p className="text-xs text-slate-600">{formatSetLabel(attempt.Set_Code)}, {answeredCount} of {questions.length} answered</p>
        </div>
        {!isFullscreen && (
          <button type="button" aria-label="Enter full screen" title="Enter full screen" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})} className="p-2.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200">
            <Maximize2 className="w-4 h-4" />
          </button>
        )}
        <div role="timer" aria-label="Time left" className={`px-3 py-2 rounded-xl tabular-nums text-base font-black inline-flex items-center gap-2 ${secondsLeft < 300 ? 'bg-rose-100 text-rose-900' : 'bg-slate-900 text-white'}`}>
          <Clock className="w-4 h-4" />{formatTime(secondsLeft)}
        </div>
      </div>

      <div aria-live="polite" className="space-y-2 empty:hidden">
        {timeNotice && <p className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-sm font-bold text-amber-900">{timeNotice}</p>}
        {notice && <p className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-900 flex gap-2"><ShieldAlert className="w-4 h-4 mt-0.5 flex-shrink-0" />{notice}</p>}
        {waiting > 0 && <p className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex gap-2"><CloudOff className="w-4 h-4 mt-0.5 flex-shrink-0" />No connection at the moment. Your answers are saved on this computer. You can continue.</p>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {passageText && (
          <section aria-label="Reading passage" className={`lg:col-span-6 flex flex-col bg-white p-5 rounded-2xl border-2 max-h-[45vh] lg:max-h-[calc(100vh-190px)] lg:sticky lg:top-[calc(var(--header-height,64px)+76px)] ${theme.border}`}>
            <div className="flex flex-wrap items-center gap-2 pb-3 mb-3 border-b border-slate-200">
              {passages.map((p, n) => (
                <button key={p.from} type="button" aria-current={n === passageIndex ? 'true' : undefined} onClick={() => goTo(p.from)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${n === passageIndex ? theme.badge : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                  Passage {n + 1} ({p.from + 1}–{p.to + 1})
                </button>
              ))}
              <div role="group" aria-label="Text size" className="ml-auto flex bg-slate-100 rounded-lg p-0.5">
                {([['text-sm', 'A-', 'Small'], ['text-base', 'A', 'Normal'], ['text-lg', 'A+', 'Large']] as const).map(([size, text, name]) => (
                  <button key={size} type="button" aria-label={name} aria-pressed={textSize === size} onClick={() => setTextSize(size)} className={`px-2.5 py-1 text-xs font-bold rounded ${textSize === size ? 'bg-white shadow text-slate-900' : 'text-slate-600'}`}>{text}</button>
                ))}
              </div>
            </div>
            {/* The key puts a new passage back to its beginning. */}
            <div key={passages[passageIndex]?.key || question.Question_ID} tabIndex={0} className={`overflow-y-auto pr-3 leading-relaxed text-slate-900 whitespace-pre-line ${textSize}`}>{passageText}</div>
          </section>
        )}

        <div className={`space-y-4 ${passageText ? 'lg:col-span-6' : 'lg:col-span-8'}`}>
          {question.Situation_Text && !passageText && (
            <section className="bg-slate-50 p-5 rounded-2xl border border-slate-200 max-h-72 overflow-y-auto">
              <h2 className="flex items-center gap-2 text-sm font-bold text-blue-900"><BookOpen className="w-4 h-4" />Situation</h2>
              <p className="mt-2 text-sm text-slate-800 leading-relaxed whitespace-pre-line">{question.Situation_Text}</p>
            </section>
          )}

          <section className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm text-slate-600">Question <b className="text-slate-900">{index + 1}</b> of {questions.length}<span className="block text-xs">{question.Section_Name}</span></p>
              <button type="button" aria-pressed={isMarked} onClick={toggleMark} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap ${isMarked ? 'bg-purple-100 text-purple-900 border-purple-300' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
                <Bookmark className="w-4 h-4" />{isMarked ? 'Marked for review' : 'Mark for review'}
              </button>
            </div>
            <h2 id="question-text" className="text-base font-bold text-slate-900 leading-relaxed whitespace-pre-line">{question.Question_Text}</h2>
            <div role="group" aria-labelledby="question-text" className="space-y-3">
              {order.map((key, position) => {
                const isChosen = answers[question.Question_ID] === key;
                return (
                  <button key={key} type="button" aria-pressed={isChosen} onClick={() => choose(key)} className={`w-full text-left p-4 rounded-xl border-2 text-sm flex items-start gap-3 ${isChosen ? 'border-blue-800 bg-blue-50 text-blue-950 font-bold' : 'border-slate-200 text-slate-800 hover:border-slate-400'}`}>
                    <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${isChosen ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-700'}`}>{'ABCD'[position]}</span>
                    <span className="mt-0.5">{question[`Option_${key}`]}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 pt-4 border-t border-slate-200">
              <button type="button" disabled={index === 0} onClick={() => goTo(index - 1)} className="px-3 py-2.5 text-sm font-bold rounded-xl inline-flex items-center gap-1.5 text-slate-800 hover:bg-slate-100 disabled:text-slate-400"><ArrowLeft className="w-4 h-4" />Previous</button>
              {answers[question.Question_ID]
                ? <button type="button" onClick={() => choose('')} className="px-3 py-2.5 text-sm font-bold text-slate-700 underline underline-offset-4">Clear answer</button>
                : <span className="text-sm text-slate-600">Not answered</span>}
              {index < questions.length - 1
                ? <button type="button" onClick={() => goTo(index + 1)} className="px-5 py-2.5 text-sm font-bold bg-blue-800 hover:bg-blue-900 text-white rounded-xl inline-flex items-center gap-1.5">Next<ArrowRight className="w-4 h-4" /></button>
                : <button type="button" onClick={() => setIsConfirming(true)} className="px-5 py-2.5 text-sm font-bold bg-blue-800 hover:bg-blue-900 text-white rounded-xl inline-flex items-center gap-1.5"><Send className="w-4 h-4" />Submit</button>}
            </div>
          </section>
          {passageText && navigator}
        </div>
        {!passageText && <div className="lg:col-span-4">{navigator}</div>}
      </div>

      {isConfirming && (
        <div role="dialog" aria-modal="true" aria-labelledby="submit-title" className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <h3 id="submit-title" className="text-lg font-black text-slate-900">Submit this assessment?</h3>
            <p className="text-sm text-slate-700">You cannot change your answers after submitting. You have {formatTime(secondsLeft)} left.</p>
            {unanswered.length > 0 ? (
              <div>
                <p className="text-sm font-bold text-rose-800">{unanswered.length} {unanswered.length === 1 ? 'question is' : 'questions are'} not answered</p>
                <div className="mt-2 flex flex-wrap gap-2">{unanswered.map(n => <button key={n} type="button" aria-label={`Go to question ${n}`} onClick={() => { goTo(n - 1); setIsConfirming(false); }} className="w-10 h-9 rounded-lg border border-slate-300 text-sm font-bold">{n}</button>)}</div>
              </div>
            ) : <p className="text-sm font-bold text-emerald-800">All {questions.length} questions are answered.</p>}
            {marked.length > 0 && <p className="text-sm text-slate-700">Marked for review: {marked.map(id => questions.findIndex(q => q.Question_ID === id) + 1).filter(Boolean).sort((a, b) => a - b).join(', ')}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setIsConfirming(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">Keep working</button>
              <button type="button" onClick={() => submit('MANUAL')} className="px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-800 hover:bg-blue-900 text-white">Submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
