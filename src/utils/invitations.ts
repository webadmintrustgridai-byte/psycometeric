import { AssessmentBatch, Candidate, CONSOLIDATED_ASSESSMENTS, formatSetLabel } from '../types';
import { SetConfig } from './setConfig';

export interface MessageSettings {
  supportEmail: string;
  supportPhone: string;
  /** How long before the assessment ends a reminder goes out. */
  reminderHours: number;
  invitationSubject: string;
  invitationBody: string;
  reminderSubject: string;
  reminderBody: string;
}

export const PLACEHOLDERS = ['name', 'batch', 'set', 'start', 'end', 'link', 'assessments', 'support'] as const;

export const DEFAULT_SETTINGS: MessageSettings = {
  supportEmail: '',
  supportPhone: '',
  reminderHours: 24,
  invitationSubject: 'Your online assessment: {{batch}}',
  invitationBody: `Dear {{name}},

You are invited to take your online assessments in {{batch}}.

Opens: {{start}}
Closes: {{end}}
Link: {{link}}

How to sign in
Open the link and sign in with this email address and your password. If you do not know your password, ask us. The contact details are at the end of this message.

Your assessments
{{assessments}}

Before you start
- Use a computer with a steady internet connection and an up-to-date browser.
- The timer starts when you select Start and keeps running if you close the page.
- You have one attempt at each assessment. It is submitted automatically when the time ends.
- Stay on the assessment page. Leaving it is recorded.

Help
{{support}}

TRUSTGRID.AI Assessment Team`,
  reminderSubject: 'Reminder: your assessment closes on {{end}}',
  reminderBody: `Dear {{name}},

You have not completed all of your assessments in {{batch}} yet. They close on {{end}}.

Link: {{link}}

Help
{{support}}

TRUSTGRID.AI Assessment Team`
};

/** Saved settings over the standard ones. Empty texts fall back to the standard text. */
export const withDefaults = (saved: Partial<MessageSettings> = {}): MessageSettings => {
  const filled = Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== '' && value !== undefined && value !== null));
  return { ...DEFAULT_SETTINGS, ...filled };
};

const formatDay = (date: string, time: string) => {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${time} (India time)`;
};

export function renderMessage(
  type: 'INVITATION' | 'REMINDER',
  settings: MessageSettings,
  { candidate, batch, papers, origin }: { candidate: Candidate; batch: AssessmentBatch; papers: SetConfig; origin: string }
): { subject: string; body: string } {
  const help = [settings.supportEmail && `Email: ${settings.supportEmail}`, settings.supportPhone && `Phone: ${settings.supportPhone}`].filter(Boolean);
  const values: Record<(typeof PLACEHOLDERS)[number], string> = {
    name: candidate.Full_Name,
    batch: batch.Batch_Name,
    set: formatSetLabel(batch.Set_Code),
    start: formatDay(batch.Assessment_Date, batch.Start_Time),
    end: formatDay(batch.End_Date || batch.Assessment_Date, batch.End_Time),
    link: `${origin}/assessment/${batch.Set_Code.toLowerCase().replace(/_/g, '-')}`,
    assessments: CONSOLIDATED_ASSESSMENTS.map(a => `${a.order}. ${a.shortName}: ${papers[a.assessmentId].durationMinutes} minutes`).join('\n'),
    support: help.join('\n') || 'Please contact your assessment coordinator.'
  };
  // Replaced in one pass, so a name that looks like a placeholder is not filled in again.
  const fill = (text: string) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key) => values[key as keyof typeof values] ?? all);
  const isInvitation = type === 'INVITATION';
  return {
    subject: fill(isInvitation ? settings.invitationSubject : settings.reminderSubject).replace(/\s+/g, ' ').trim(),
    body: fill(isInvitation ? settings.invitationBody : settings.reminderBody)
  };
}

/** Placeholders that the text uses but nobody fills in, for example because of a typing mistake. */
export const unknownPlaceholders = (text: string): string[] =>
  [...new Set([...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(m => m[1]))].filter(key => !(PLACEHOLDERS as readonly string[]).includes(key));
