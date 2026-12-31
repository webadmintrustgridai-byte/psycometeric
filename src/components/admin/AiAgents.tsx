import React, { useEffect, useState } from 'react';
import { AgentTasks, standardCounts } from '../../services/agentTasks';
import { ApiService } from '../../services/apiService';
import { Agent, AgentId, AutomationService, useAutomation } from '../../services/automationService';
import { CONSOLIDATED_ASSESSMENTS, QuestionSetCode } from '../../types';
import { formatMoment } from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { SetProposal } from '../../utils/setBuilder';
import { Badge, Dialog, Feedback, Notice, ui } from './ui';
import { Bot, Download, Power } from 'lucide-react';

const WORK: Record<AgentId, string> = {
  QUESTION_GENERATION: 'Writes draft questions with AI. Start it under AI Questions.',
  QUESTION_VALIDATION: 'Solves drafts without seeing the key and reports doubts. Start it under AI Questions.',
  SET_GENERATION: 'Puts a new set together from approved questions. You approve it before it is created.',
  CANDIDATE_MANAGEMENT: 'Finds repeated or incomplete records and people without a batch. It changes nothing.',
  EVALUATION: 'Compares every score with the stored answers by fixed rules. It does not change a score or judge a person.',
  COMMUNICATION: 'Prepares invitations and reminders. Start it under Invitations. You approve every message.',
  REPORTING: 'Creates the PDF report of a batch.'
};
const APPROVAL = { PENDING: ['wait', 'Waiting'], APPROVED: ['good', 'Approved'], REJECTED: ['bad', 'Rejected'], NOT_NEEDED: ['plain', 'Not needed'] } as const;
const number = (n: number) => n.toLocaleString('en-IN');

/** Switches, settings, limits and history of the agents. */
export const AiAgents: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const state = useAutomation();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState('');
  const [findings, setFindings] = useState<{ title: string; list: string[] } | null>(null);
  const [batchId, setBatchId] = useState('');
  const [isBuilding, setIsBuilding] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [counts, setCounts] = useState(standardCounts);
  const [proposal, setProposal] = useState<(SetProposal & { runId: string }) | null>(null);
  const [agentFilter, setAgentFilter] = useState('');
  useEffect(() => { void AutomationService.load(); }, []);

  const work = async (id: string, action: () => Promise<string>) => {
    setBusy(id);
    setFeedback(null);
    try {
      setFeedback({ text: await action() });
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
    setBusy('');
  };
  const save = (agent: Agent, changes: Partial<Agent>) => void work(agent.Agent_ID, async () => {
    await AutomationService.saveAgent({ ...agent, ...changes });
    return `${agent.Agent_Name} saved.`;
  });
  const setCode_ = () => { const typed = code.trim().toUpperCase(); return (typed.startsWith('SET_') ? typed : `SET_${typed}`) as QuestionSetCode; };

  const propose = (event: React.FormEvent) => {
    event.preventDefault();
    void work('SET_GENERATION', async () => {
      if (ApiService.getAssessmentSets().some(s => s.Set_Code === setCode_())) throw new Error('That set code is already used.');
      setProposal(await AgentTasks.proposeSet(name.trim(), setCode_(), counts));
      return 'The proposal is ready. Check it before you approve.';
    });
  };
  const decide = (isApproved: boolean) => void work('SET_GENERATION', async () => {
    if (!proposal) return '';
    if (isApproved) await AgentTasks.approveSet(name.trim(), setCode_(), proposal);
    else await AutomationService.reviewRun(proposal.runId, 'REJECTED');
    setProposal(null);
    setIsBuilding(false);
    onChange();
    return isApproved ? `${name} was created with ${proposal.questions.length} questions. Check it under Assessment Sets.` : 'The proposal was rejected.';
  });

  const startAgent = (id: AgentId) => {
    if (id === 'SET_GENERATION') { setProposal(null); setIsBuilding(true); return; }
    void work(id, async () => {
      if (id === 'REPORTING') { await AgentTasks.createBatchReport(batchId); return 'The report was downloaded.'; }
      const list = id === 'EVALUATION' ? await AgentTasks.checkScores() : await AgentTasks.checkCandidates();
      setFindings({ title: id === 'EVALUATION' ? 'Score check' : 'Candidate records', list });
      return list.length > 0 ? 'Finished. The findings are shown.' : 'Finished. No problems found.';
    });
  };

  const runs = state.runs.filter(r => !agentFilter || r.Agent_ID === agentFilter);
  const nameOf = (id: string) => state.agents.find(a => a.Agent_ID === id)?.Agent_Name || id;
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = state.runs.filter(r => r.Started_At.startsWith(month));
  const exportCsv = () => downloadCsv('agent_history', [
    ['Run_ID', 'Agent', 'Started', 'Finished', 'Status', 'Summary', 'Error', 'Provider', 'Model', 'API_Calls', 'Input_Tokens', 'Output_Tokens', 'Items', 'Approval', 'Approved_By'],
    ...runs.map(r => [r.Run_ID, nameOf(r.Agent_ID), r.Started_At, r.Finished_At, r.Status, r.Summary, r.Error, r.Provider, r.Model, r.API_Calls, r.Input_Tokens, r.Output_Tokens, r.Items, r.Approval_Status, r.Approved_By])
  ]);

  return (
    <div className="space-y-5">
      {state.problem && <Notice feedback={{ text: state.problem, isError: true }} />}
      <Notice feedback={feedback} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['AI service', state.ai.isReady ? `${state.ai.provider}, ${state.ai.model}` : 'Not set up'],
          ['Tokens this month', number(AutomationService.tokensThisMonth())],
          ['AI calls this month', number(thisMonth.reduce((sum, r) => sum + r.API_Calls, 0))],
          ['Failed runs this month', number(thisMonth.filter(r => r.Status === 'FAILED').length)]
        ].map(([label, value]) => <div key={label} className="bg-white border border-slate-200 rounded-2xl p-4"><p className="text-xs font-bold text-slate-600">{label}</p><p className="text-lg font-black text-slate-900 mt-1 break-words">{value}</p></div>)}
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {state.agents.map(agent => {
          const last = state.runs.find(r => r.Agent_ID === agent.Agent_ID);
          const isOn = agent.Status === 'ACTIVE';
          const isElsewhere = ['QUESTION_GENERATION', 'QUESTION_VALIDATION', 'COMMUNICATION'].includes(agent.Agent_ID);
          return (
            <section key={agent.Agent_ID} className={`${ui.card} flex flex-col gap-3`}>
              <div className="flex items-start gap-2">
                <Bot className="w-5 h-5 text-blue-700 flex-shrink-0" />
                <h3 className="font-black text-slate-900 flex-1">{agent.Agent_Name}</h3>
                <Badge tone={isOn ? 'good' : 'plain'}>{isOn ? 'On' : 'Off'}</Badge>
              </div>
              <p className="text-sm text-slate-700">{WORK[agent.Agent_ID]}</p>
              <p className="text-xs text-slate-600">{agent.Uses_AI ? `Uses AI. ${number(AutomationService.tokensThisMonth(agent.Agent_ID))} tokens this month.` : 'Works by fixed rules, without AI.'} {last ? `Last run ${formatMoment(last.Started_At)}: ${last.Status === 'FAILED' ? `failed. ${last.Error}` : last.Summary}` : 'No run yet.'}</p>
              {agent.Uses_AI && (
                <label className={ui.label}>Monthly token limit
                  <input
                    key={agent.Settings.monthlyTokenLimit} type="number" min={0} step={1000} placeholder="No limit" defaultValue={agent.Settings.monthlyTokenLimit || ''} className={ui.input}
                    onBlur={e => { const limit = Number(e.target.value) || undefined; if (limit !== agent.Settings.monthlyTokenLimit) save(agent, { Settings: { ...agent.Settings, monthlyTokenLimit: limit } }); }}
                  />
                </label>
              )}
              {agent.Agent_ID === 'REPORTING' && (
                <select aria-label="Batch for the report" value={batchId} onChange={e => setBatchId(e.target.value)} className={ui.select}><option value="">Choose a batch</option>{ApiService.getBatches().map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}</select>
              )}
              <div className="flex gap-2 mt-auto">
                {!isElsewhere && <button type="button" disabled={!isOn || Boolean(busy) || (agent.Agent_ID === 'REPORTING' && !batchId)} onClick={() => startAgent(agent.Agent_ID)} className={ui.primary}>{busy === agent.Agent_ID ? 'Working…' : 'Run'}</button>}
                <button type="button" disabled={Boolean(busy)} onClick={() => save(agent, { Status: isOn ? 'INACTIVE' : 'ACTIVE' })} className={ui.button}><Power className="w-4 h-4" />{isOn ? 'Switch off' : 'Switch on'}</button>
              </div>
            </section>
          );
        })}
        {!state.isLoaded && !state.problem && <p className="text-sm text-slate-600">Loading…</p>}
      </div>

      <section className={ui.card}>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <h2 className="font-black text-slate-900 mr-auto">History</h2>
          <select aria-label="Agent" value={agentFilter} onChange={e => setAgentFilter(e.target.value)} className={ui.select}><option value="">All agents</option>{state.agents.map(a => <option key={a.Agent_ID} value={a.Agent_ID}>{a.Agent_Name}</option>)}</select>
          <button type="button" onClick={exportCsv} disabled={runs.length === 0} className={ui.button}><Download className="w-4 h-4" />Export CSV</button>
        </div>
        <div className="overflow-x-auto max-h-[32rem]">
          <table className="w-full text-sm">
            <thead className={`sticky top-0 ${ui.head}`}><tr><th className="p-3">Started</th><th className="p-3">Agent</th><th className="p-3">Result</th><th className="p-3">AI use</th><th className="p-3">Approval</th></tr></thead>
            <tbody>
              {runs.map(r => (
                <tr key={r.Run_ID} className="border-t border-slate-100 align-top">
                  <td className="p-3 text-xs whitespace-nowrap">{formatMoment(r.Started_At)}</td>
                  <td className="p-3">{nameOf(r.Agent_ID)}</td>
                  <td className="p-3"><Badge tone={r.Status === 'FAILED' ? 'bad' : 'good'}>{r.Status === 'FAILED' ? 'Failed' : 'Finished'}</Badge> {r.Status === 'FAILED' ? r.Error : r.Summary}</td>
                  <td className="p-3 text-xs">{r.API_Calls > 0 ? <>{r.Provider}, {r.Model}<br />{r.API_Calls} calls, {number(r.Input_Tokens + r.Output_Tokens)} tokens</> : 'None'}</td>
                  <td className="p-3">
                    <Badge tone={APPROVAL[r.Approval_Status]?.[0]}>{APPROVAL[r.Approval_Status]?.[1]}</Badge>
                    {r.Approved_By && <span className="block text-xs text-slate-600">{r.Approved_By}</span>}
                    {r.Approval_Status === 'PENDING' && r.Agent_ID === 'QUESTION_GENERATION' && <span className="block text-xs text-slate-600">Decide under AI Questions</span>}
                    {r.Approval_Status === 'PENDING' && r.Agent_ID === 'SET_GENERATION' && r.Run_ID !== proposal?.runId && <button type="button" disabled={Boolean(busy)} onClick={() => void work('SET_GENERATION', async () => { await AutomationService.reviewRun(r.Run_ID, 'REJECTED'); return 'The proposal was rejected.'; })} className="block text-xs font-bold text-blue-800">Reject</button>}
                  </td>
                </tr>
              ))}
              {runs.length === 0 && <tr><td colSpan={5} className="p-10 text-center text-slate-600">No runs yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {findings && findings.list.length > 0 && (
        <Dialog title={findings.title} onClose={() => setFindings(null)} wide><ul className="text-sm space-y-2 list-disc pl-5">{findings.list.map(text => <li key={text}>{text}</li>)}</ul></Dialog>
      )}
      {isBuilding && (
        <Dialog title="Put a new set together" onClose={() => { if (!busy) setIsBuilding(false); }} wide>
          <Notice feedback={feedback} />
          {!proposal ? (
            <form onSubmit={propose} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className={ui.label}>Set name<input required value={name} onChange={e => setName(e.target.value)} placeholder="Set D" className={ui.input} /></label>
                <label className={ui.label}>Set code<input required pattern="[A-Za-z0-9_]+" value={code} onChange={e => setCode(e.target.value)} placeholder="D" className={ui.input} /></label>
                {CONSOLIDATED_ASSESSMENTS.map(a => <label key={a.assessmentId} className={ui.label}>Questions for {a.shortName}<input type="number" min={1} max={100} required value={counts[a.assessmentId] || ''} onChange={e => setCounts({ ...counts, [a.assessmentId]: Number(e.target.value) })} className={ui.input} /></label>)}
              </div>
              <button disabled={Boolean(busy)} className={ui.primary}>Propose a set</button>
            </form>
          ) : (
            <>
              <ul className="text-sm space-y-1">
                {proposal.papers.map(p => <li key={p.assessmentId}><b>{p.name}:</b> {p.found} of {p.wanted} questions, {p.sections} sections, {Object.entries(p.difficulty).map(([level, n]) => `${n} ${level.toLowerCase()}`).join(', ')}{p.found < p.wanted && <b className="text-rose-800"> The bank has too few questions.</b>}</li>)}
              </ul>
              <div className="max-h-72 overflow-auto border border-slate-200 rounded-xl text-sm">
                {proposal.questions.map(q => <p key={q.Question_ID} className="p-2 border-b border-slate-100"><span className="text-xs text-slate-600">{q.Source?.replace('Copied from ', '')}, {q.Section_Name}</span><br />{q.Question_Text}</p>)}
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={Boolean(busy)} onClick={() => decide(true)} className={ui.primary}>Approve and create</button>
                <button type="button" disabled={Boolean(busy)} onClick={() => decide(false)} className={ui.button}>Reject</button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
};
