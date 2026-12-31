/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * reportGenerator.ts - Result report of one candidate as a PDF
 */

import { jsPDF } from 'jspdf';
import { AssessmentBatch, Candidate, CONSOLIDATED_ASSESSMENTS, FinalReport, formatSetLabel } from '../types';
import { currentAttempt, formatDuration, formatMoment, isFinished, percentOf } from '../utils/attempts';
import { evaluate } from '../utils/evaluation';
import { ProgressRow, STATE_LABELS } from '../utils/progress';
import { ApiService, windowText } from './apiService';

/** The built-in PDF fonts have Latin letters only. */
const plain = (text: string) => String(text || '-').replace(/₹/g, 'Rs ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\xFF]/g, '?');

type LineOptions = { size?: number; bold?: boolean; grey?: boolean; indent?: number; end?: string; gap?: number };

/** A page with the blue heading, and a function that writes one line and moves on. */
function openReport(title: string) {
  const doc = new jsPDF();
  const right = doc.internal.pageSize.getWidth() - 16;
  const bottom = doc.internal.pageSize.getHeight() - 20;
  const page = {
    doc, y: 40,
    room(height: number) { if (page.y > bottom - height) { doc.addPage(); page.y = 20; } },
    line(text: string, { size = 10, bold = false, grey = false, indent = 0, end, gap = 5.5 }: LineOptions = {}) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.setTextColor(grey ? 90 : 30, grey ? 100 : 41, grey ? 115 : 59);
      const parts: string[] = doc.splitTextToSize(plain(text), right - 16 - indent - (end ? 40 : 0));
      parts.forEach((part, index) => {
        page.room(0);
        doc.text(part, 16 + indent, page.y);
        if (end && index === 0) doc.text(plain(end), right, page.y, { align: 'right' });
        page.y += gap;
      });
    },
    save(name: string) {
      const pages = doc.getNumberOfPages();
      for (let n = 1; n <= pages; n++) {
        doc.setPage(n);
        doc.setFontSize(8);
        doc.setTextColor(90, 100, 115);
        doc.text(`Created ${plain(formatMoment(new Date().toISOString()))}, page ${n} of ${pages}`, right, doc.internal.pageSize.getHeight() - 10, { align: 'right' });
      }
      doc.save(name);
    }
  };
  doc.setFillColor(0, 26, 156);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TRUSTGRID.AI', 16, 16);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(title, right, 16, { align: 'right' });
  return page;
}

export const ReportGenerator = {
  /** Results of a batch, sorted by name. It has no ranking and no recommendation. */
  generateBatchPdf(batch: AssessmentBatch, rows: ProgressRow[]): void {
    const page = openReport('Batch assessment report');
    const papers = ApiService.getSetConfig(batch.Set_Code);
    const results = rows.flatMap(row => ApiService.getAssessmentResults(row.candidate.Candidate_ID));
    page.line(batch.Batch_Name, { size: 16, bold: true, gap: 7 });
    page.line(`${formatSetLabel(batch.Set_Code)}  |  ${windowText(batch)}  |  ${rows.length} ${rows.length === 1 ? 'candidate' : 'candidates'}`, { grey: true });
    page.y += 5;
    CONSOLIDATED_ASSESSMENTS.forEach((a, i) => {
      const done = rows.map(r => r.papers[i].attempt).filter(isFinished);
      const percents = done.map(attempt => percentOf(attempt!));
      const average = percents.length > 0 ? `average ${Math.round(percents.reduce((sum, p) => sum + p, 0) / percents.length)}%, ${Math.min(...percents)}% to ${Math.max(...percents)}%` : 'no results yet';
      page.line(a.name, { bold: true, end: `${done.length} of ${rows.length} submitted` });
      page.line(average, { grey: true, indent: 4 });
    });
    page.y += 5;
    [...rows].sort((a, b) => a.candidate.Full_Name.localeCompare(b.candidate.Full_Name)).forEach(row => {
      page.room(28);
      page.line(row.candidate.Full_Name, { size: 11, bold: true, end: `${row.completed} of 3 completed` });
      page.line(row.candidate.Candidate_ID, { size: 9, grey: true });
      row.papers.forEach((paper, i) => {
        const result = paper.attempt && evaluate(paper.attempt, results, papers[paper.id]);
        page.line(CONSOLIDATED_ASSESSMENTS[i].shortName, { indent: 4, end: result ? `${result.score}/${result.total} (${result.percent}%)` : STATE_LABELS[paper.state] });
        if (result) {
          page.line([
            result.correct === null ? `${result.answered} answered` : `${result.correct} correct, ${result.incorrect} incorrect`,
            `${result.unanswered} unanswered`,
            result.secondsTaken !== null && `time ${formatDuration(result.secondsTaken)}`,
            result.reachedPassMark !== null && (result.reachedPassMark ? 'pass mark reached' : 'below the pass mark')
          ].filter(Boolean).join(', '), { indent: 8, size: 9, grey: true });
        }
      });
      page.y += 3;
    });
    page.line('Scores follow fixed rules. They do not decide who is selected, and they are not a diagnosis.', { size: 9, grey: true });
    page.save(`Batch_Report_${batch.Batch_Name.replace(/[^\w-]+/g, '_')}.pdf`);
  },

  /** Contains stored results only. Assessments that were not taken are listed as such. */
  generatePsychometricPdf(candidate: Candidate): void {
    const page = openReport('Psychometric assessment report');
    const { line } = page;
    const attempts = ApiService.getAttempts();
    const results = ApiService.getAssessmentResults(candidate.Candidate_ID);
    const report: FinalReport | undefined = ApiService.getReports(candidate.Candidate_ID)[0];

    line(candidate.Full_Name, { size: 16, bold: true, gap: 7 });
    line([candidate.Candidate_ID, candidate.Primary_Email].filter(Boolean).join('  |  '), { grey: true });
    line([candidate.College_Name, candidate.Department, candidate.Current_Semester].filter(Boolean).join('  |  '), { grey: true });
    page.y += 5;

    CONSOLIDATED_ASSESSMENTS.forEach(a => {
      page.room(25);
      const attempt = currentAttempt(attempts, candidate.Candidate_ID, a.assessmentId);
      const isDone = attempt && isFinished(attempt);
      line(a.name, { size: 12, bold: true, gap: 6, end: isDone ? `${attempt.Score}/${attempt.Total_Marks} (${percentOf(attempt)}%)` : 'Not completed' });
      if (isDone) {
        line(`${formatSetLabel(attempt.Set_Code)}, submitted ${formatMoment(attempt.End_Timestamp)}, ${attempt.Answered_Questions} of ${attempt.Total_Questions} answered`, { size: 9, grey: true });
        const taken = evaluate(attempt, results, ApiService.getSetConfig(attempt.Set_Code || 'SET_A')[a.assessmentId]);
        if (taken) {
          line([taken.correct !== null && `${taken.correct} correct, ${taken.incorrect} incorrect`, `${taken.unanswered} unanswered`,
            taken.secondsTaken !== null && `time ${formatDuration(taken.secondsTaken)}`].filter(Boolean).join(', '), { size: 9, grey: true });
        }
        results.filter(r => r.Attempt_ID === attempt.Attempt_ID).forEach(r =>
          line(r.Section_Name, { indent: 4, end: `${r.Score}/${r.Total_Marks} (${r.Percentage}%)` }));
      }
      page.y += 5;
    });

    if (report) {
      ([['Highest section scores', report.Strengths], ['Lowest section scores', report.Development_Areas]] as const).forEach(([title, items]) => {
        if (!items?.length) return;
        line(title, { size: 12, bold: true, gap: 6 });
        items.forEach(item => line(`- ${item}`, { indent: 4 }));
        page.y += 4;
      });
    }
    line('Scores are the share of available marks. They are not compared with a norm group and are not a diagnosis.', { size: 9, grey: true });

    page.save(`Psychometric_Report_${candidate.Candidate_ID}.pdf`);
  }
};
