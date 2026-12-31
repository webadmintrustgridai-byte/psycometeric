import React, { useEffect, useState } from 'react';
import { AgentTasks } from '../../services/agentTasks';
import { ApiService, windowText } from '../../services/apiService';
import { AutomationService, CandidateMessage, useAutomation } from '../../services/automationService';
import { formatMoment } from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { DEFAULT_SETTINGS, MessageSettings, PLACEHOLDERS, unknownPlaceholders, withDefaults } from '../../utils/invitations';
import { progressRows } from '../../utils/progress';
import { Badge, Dialog, Feedback, Notice, ui } from './ui';
import { Download, Mail, Settings2 } from 'lucide-react';

const STATUS: Record<CandidateMessage['Status'], [React.ComponentProps<typeof Badge>['tone'], string]> = {
  PREPARED: ['wait', 'Waiting for approval'], APPROVED: ['plain', 'Approved'], SENT: ['good', 'Sent'], TEST_NOT_SENT: ['plain', 'Test, not sent'],
  FAILED: ['bad', 'Failed'], CANCELLED: ['plain', 'Cancelled'], NOT_NEEDED: ['plain', 'Not needed']
};

const SettingsDialog: React.FC<{ start: MessageSettings; onClose: () => void }> = ({ start, onClose }) => {
  const [form, setForm] = useState(start);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const set = (changes: Partial<MessageSettings>) => setForm(current => ({ ...current, ...changes }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const wrong = unknownPlaceholders([form.invitationSubject, form.invitationBody, form.reminderSubject, form.reminderBody].join(' '));
    if (wrong.length > 0) return setFeedback({ text: `Unknown placeholder: ${wrong.join(', ')}`, isError: true });
    if (!form.invitationBody.includes('{{link}}')) return setFeedback({ text: 'The invitation needs {{link}}, or candidates cannot open the assessment.', isError: true });
    try {
      await AutomationService.saveMessageSettings(form);
      onClose();
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
  };
  return (
    <Dialog title="Message settings" onClose={onClose} wide>
      <Notice feedback={feedback} />
      <form onSubmit={save} className="space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className={ui.label}>Support email<input type="email" value={form.supportEmail} onChange={e => set({ supportEmail: e.target.value })} className={ui.input} /></label>
          <label className={ui.label}>Support phone<input value={form.supportPhone} onChange={e => set({ supportPhone: e.target.value })} className={ui.input} /></label>
          <label className={ui.label}>Reminder, hours before closing<input type="number" min={1} max={336} required value={form.reminderHours || ''} onChange={e => set({ reminderHours: Number(e.target.value) })} className={ui.input} /></label>
        </div>
        <p className="text-xs text-slate-600">Filled in for each candidate: {PLACEHOLDERS.map(p => `{{${p}}}`).join(', ')}. Never write a password into a message.</p>
        <label className={ui.label}>Invitation subject<input required value={form.invitationSubject} onChange={e => set({ invitationSubject: e.target.value })} className={ui.input} /></label>
        <label className={ui.label}>Invitation<textarea required rows={12} value={form.invitationBody} onChange={e => set({ invitationBody: e.target.value })} className={ui.input} /></label>
        <label className={ui.label}>Reminder subject<input required value={form.reminderSubject} onChange={e => set({ reminderSubject: e.target.value })} className={ui.input} /></label>
        <label className={ui.label}>Reminder<textarea required rows={8} value={form.reminderBody} onChange={e => set({ reminderBody: e.target.value })} className={ui.input} /></label>
        <div className="flex gap-2">
          <button className={ui.primary}>Save</button>
          <button type="button" onClick={() => setForm({ ...DEFAULT_SETTINGS, supportEmail: form.supportEmail, supportPhone: form.supportPhone, reminderHours: form.reminderHours })} className={ui.button}>Use the standard texts</button>
        </div>
      </form>
    </Dialog>
  );
};

/** Prepares, previews, approves and sends invitations and reminders, and keeps their history. */
export const Invitations: React.FC = () => {
  const state = useAutomation();
  const [batchId, setBatchId] = useState('');
  const [status, setStatus] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [preview, setPreview] = useState<CandidateMessage | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  useEffect(() => { void AutomationService.load(); }, []);

  const batches = ApiService.getBatches();
  const batch = batches.find(b => b.Batch_ID === batchId);
  const names = new Map(ApiService.getCandidates().map(c => [c.Candidate_ID, c.Full_Name]));
  const members = progressRows({
    candidates: ApiService.getCandidates(), batches, members: ApiService.getBatchCandidates(), attempts: ApiService.getAttempts(), logins: ApiService.getLogins()
  }).filter(r => r.batch?.Batch_ID === batchId && r.isActive);
  const invited = new Set(state.messages.filter(m => m.Batch_ID === batchId && m.Message_Type === 'INVITATION' && m.Status === 'SENT').map(m => m.Candidate_ID));
  const toInvite = members.filter(r => !invited.has(r.candidate.Candidate_ID));
  const toRemind = members.filter(r => r.completed < 3);
  const rows = state.messages.filter(m => (!batchId || m.Batch_ID === batchId) && (!status || m.Status === status));
  const selected = rows.filter(m => chosen.includes(m.Message_ID));
  const canSend = (m: CandidateMessage) => ['APPROVED', 'TEST_NOT_SENT', 'FAILED'].includes(m.Status);
  const isDue = (m: CandidateMessage) => !(new Date(m.Send_After || 0).getTime() > Date.now());
  const isLive = state.messageMode === 'LIVE';

  const work = async (action: () => Promise<Feedback>) => {
    setBusy(true);
    setFeedback(null);
    try {
      setFeedback(await action());
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
    setBusy(false);
  };
  const prepare = (type: CandidateMessage['Message_Type']) => void work(async () => {
    const people = (type === 'INVITATION' ? toInvite : toRemind).map(r => r.candidate.Candidate_ID);
    const results = await AgentTasks.prepareMessages(type, batchId, people, withDefaults(state.messageSettings));
    const skipped = results.filter(r => r.status !== 'PREPARED');
    setStatus('PREPARED');
    return { text: [`${results.length - skipped.length} messages are ready to check. Nothing has been sent.`, ...skipped.slice(0, 5).map(r => `${names.get(r.candidateId) || r.candidateId}: ${r.message}`)].join('\n') };
  });
  const review = (decision: 'APPROVED' | 'CANCELLED') => void work(async () => {
    await AutomationService.reviewMessages(selected.map(m => m.Message_ID), decision);
    setStatus('');
    return { text: decision === 'APPROVED' ? 'Approved. You can send them now.' : 'Cancelled.' };
  });
  const send = () => {
    const due = selected.filter(m => canSend(m) && isDue(m));
    if (isLive && !confirm(`Send ${due.length} real ${due.length === 1 ? 'email' : 'emails'} to candidates now?`)) return;
    void work(async () => {
      const { mode, counts } = await AutomationService.sendMessages(due.map(m => m.Message_ID));
      setChosen([]);
      return {
        text: mode === 'LIVE'
          ? `${counts.SENT || 0} sent, ${counts.FAILED || 0} failed, ${counts.NOT_NEEDED || 0} not needed any more.`
          : `Test mode: ${counts.TEST_NOT_SENT || 0} messages were processed and nobody received an email.`,
        isError: Boolean(counts.FAILED)
      };
    });
  };
  const exportCsv = () => downloadCsv('messages', [
    ['Type', 'Batch', 'Candidate_ID', 'Name', 'Email', 'Subject', 'Status', 'Send_After', 'Prepared', 'Approved_By', 'Approved', 'Sent', 'Error'],
    ...rows.map(m => [m.Message_Type, batches.find(b => b.Batch_ID === m.Batch_ID)?.Batch_Name || m.Batch_ID, m.Candidate_ID, names.get(m.Candidate_ID), m.Recipient_Email, m.Subject, STATUS[m.Status]?.[1], m.Send_After, m.Prepared_At, m.Approved_By, m.Approved_At, m.Sent_At, m.Error])
  ]);

  return (
    <div className="space-y-5">
      {state.problem && <Notice feedback={{ text: state.problem, isError: true }} />}
      {state.isLoaded && (
        <p className={`rounded-xl border px-4 py-3 text-sm ${isLive ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-700'}`}>
          {isLive ? <><b>Live mode.</b> Approved messages go to the candidates.</> : <><b>Test mode.</b> You can go through every step, and nobody receives an email.</>}
        </p>
      )}
      <Notice feedback={feedback} />
      <section className={`${ui.card} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-black text-slate-900 mr-auto flex items-center gap-2"><Mail className="w-5 h-5 text-blue-700" />Prepare messages</h2>
          <button type="button" onClick={() => setIsEditing(true)} disabled={!state.isLoaded} className={ui.button}><Settings2 className="w-4 h-4" />Texts and reminders</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Batch" value={batchId} onChange={e => { setBatchId(e.target.value); setChosen([]); }} className={ui.select}>
            <option value="">Choose a batch</option>{batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
          </select>
          <button type="button" disabled={busy || toInvite.length === 0} onClick={() => prepare('INVITATION')} className={ui.primary}>Prepare {batchId ? toInvite.length : ''} invitations</button>
          <button type="button" disabled={busy || toRemind.length === 0} onClick={() => prepare('REMINDER')} className={ui.button}>Prepare {batchId ? toRemind.length : ''} reminders</button>
        </div>
        {batch && <p className="text-sm text-slate-600">{windowText(batch)}. Reminders go only to people who have not completed all three assessments, {withDefaults(state.messageSettings).reminderHours} hours before the end.</p>}
      </section>

      <section className={`${ui.card} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-black text-slate-900 mr-auto">Messages{batch ? ` of ${batch.Batch_Name}` : ''}</h2>
          <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={ui.select}><option value="">All statuses</option>{Object.entries(STATUS).map(([id, [, text]]) => <option key={id} value={id}>{text}</option>)}</select>
          <button type="button" onClick={exportCsv} disabled={rows.length === 0} className={ui.button}><Download className="w-4 h-4" />Export CSV</button>
        </div>
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <b className="text-sm mr-auto">{selected.length} chosen</b>
            <button type="button" disabled={busy || !selected.some(m => m.Status !== 'SENT')} onClick={() => review('CANCELLED')} className={ui.button}>Cancel messages</button>
            <button type="button" disabled={busy || !selected.some(m => m.Status === 'PREPARED')} onClick={() => review('APPROVED')} className={ui.primary}>Approve</button>
            <button type="button" disabled={busy || !selected.some(m => canSend(m) && isDue(m))} onClick={send} className={ui.primary}>{isLive ? 'Send now' : 'Send in test mode'}</button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={ui.head}><tr>
              <th className="p-3 w-10"><input type="checkbox" aria-label="Choose all messages" disabled={rows.length === 0} checked={rows.length > 0 && selected.length === rows.length} onChange={() => setChosen(selected.length === rows.length ? [] : rows.map(m => m.Message_ID))} /></th>
              <th className="p-3">Candidate</th><th className="p-3">Message</th><th className="p-3">Status</th><th className="p-3">History</th>
            </tr></thead>
            <tbody>
              {rows.map(m => (
                <tr key={m.Message_ID} className="border-t border-slate-100 align-top">
                  <td className="p-3"><input type="checkbox" aria-label={`Choose the message to ${names.get(m.Candidate_ID) || m.Candidate_ID}`} checked={chosen.includes(m.Message_ID)} onChange={() => setChosen(ids => (ids.includes(m.Message_ID) ? ids.filter(id => id !== m.Message_ID) : [...ids, m.Message_ID]))} /></td>
                  <td className="p-3"><b>{names.get(m.Candidate_ID) || m.Candidate_ID}</b><span className="block text-xs text-slate-600">{m.Recipient_Email}</span></td>
                  <td className="p-3">{m.Message_Type === 'INVITATION' ? 'Invitation' : 'Reminder'}<button type="button" onClick={() => setPreview(m)} className="block text-left font-bold text-blue-800">{m.Subject}</button></td>
                  <td className="p-3"><Badge tone={STATUS[m.Status]?.[0]}>{STATUS[m.Status]?.[1] || m.Status}</Badge>{m.Error && <span className="block text-xs text-rose-800">{m.Error}</span>}</td>
                  <td className="p-3 text-xs">Prepared {formatMoment(m.Prepared_At)}{m.Approved_At && <><br />Approved {formatMoment(m.Approved_At)}, {m.Approved_By}</>}{m.Sent_At && <><br />Sent {formatMoment(m.Sent_At)}</>}{!isDue(m) && <><br />Not before {formatMoment(m.Send_After)}</>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="p-10 text-center text-slate-600">{state.isLoaded ? 'No messages.' : 'Loading…'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {preview && (
        <Dialog title="Preview" onClose={() => setPreview(null)}>
          <p className="text-sm"><b>To:</b> {preview.Recipient_Email}<br /><b>Subject:</b> {preview.Subject}</p>
          <div className="whitespace-pre-line text-sm border border-slate-200 rounded-xl p-4 bg-slate-50 break-words">{preview.Body}</div>
        </Dialog>
      )}
      {isEditing && <SettingsDialog start={withDefaults(state.messageSettings)} onClose={() => setIsEditing(false)} />}
    </div>
  );
};
