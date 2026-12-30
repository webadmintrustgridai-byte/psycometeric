/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * reportGenerator.ts - Result report of one candidate as a PDF
 */

import { jsPDF } from 'jspdf';
import { Candidate, CONSOLIDATED_ASSESSMENTS, FinalReport, formatSetLabel } from '../types';
import { currentAttempt, formatMoment, isFinished, percentOf } from '../utils/attempts';
import { ApiService } from './apiService';

/** The built-in PDF fonts have Latin letters only. */
const plain = (text: string) => String(text || '-').replace(/₹/g, 'Rs ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\xFF]/g, '?');

export const ReportGenerator = {
  /** Contains stored results only. Assessments that were not taken are listed as such. */
  generatePsychometricPdf(candidate: Candidate): void {
    const doc = new jsPDF();
    const right = doc.internal.pageSize.getWidth() - 16;
    const bottom = doc.internal.pageSize.getHeight() - 20;
    const attempts = ApiService.getAttempts();
    const results = ApiService.getAssessmentResults(candidate.Candidate_ID);
    const report: FinalReport | undefined = ApiService.getReports(candidate.Candidate_ID)[0];
    let y = 40;

    const line = (text: string, options: { size?: number; bold?: boolean; grey?: boolean; indent?: number; end?: string; gap?: number } = {}) => {
      const { size = 10, bold = false, grey = false, indent = 0, end, gap = 5.5 } = options;
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.setTextColor(grey ? 90 : 30, grey ? 100 : 41, grey ? 115 : 59);
      const parts: string[] = doc.splitTextToSize(plain(text), right - 16 - indent - (end ? 40 : 0));
      parts.forEach((part, index) => {
        if (y > bottom) { doc.addPage(); y = 20; }
        doc.text(part, 16 + indent, y);
        if (end && index === 0) doc.text(plain(end), right, y, { align: 'right' });
        y += gap;
      });
    };

    doc.setFillColor(0, 26, 156);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('TRUSTGRID.AI', 16, 16);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Psychometric assessment report', right, 16, { align: 'right' });

    line(candidate.Full_Name, { size: 16, bold: true, gap: 7 });
    line([candidate.Candidate_ID, candidate.Primary_Email].filter(Boolean).join('  |  '), { grey: true });
    line([candidate.College_Name, candidate.Department, candidate.Current_Semester].filter(Boolean).join('  |  '), { grey: true });
    y += 5;

    CONSOLIDATED_ASSESSMENTS.forEach(a => {
      if (y > bottom - 25) { doc.addPage(); y = 20; }
      const attempt = currentAttempt(attempts, candidate.Candidate_ID, a.assessmentId);
      const isDone = attempt && isFinished(attempt);
      line(a.name, { size: 12, bold: true, gap: 6, end: isDone ? `${attempt.Score}/${attempt.Total_Marks} (${percentOf(attempt)}%)` : 'Not completed' });
      if (isDone) {
        line(`${formatSetLabel(attempt.Set_Code)}, submitted ${formatMoment(attempt.End_Timestamp)}, ${attempt.Answered_Questions} of ${attempt.Total_Questions} answered`, { size: 9, grey: true });
        results.filter(r => r.Attempt_ID === attempt.Attempt_ID).forEach(r =>
          line(r.Section_Name, { indent: 4, end: `${r.Score}/${r.Total_Marks} (${r.Percentage}%)` }));
      }
      y += 5;
    });

    if (report) {
      ([['Highest section scores', report.Strengths], ['Lowest section scores', report.Development_Areas]] as const).forEach(([title, items]) => {
        if (!items?.length) return;
        line(title, { size: 12, bold: true, gap: 6 });
        items.forEach(item => line(`- ${item}`, { indent: 4 }));
        y += 4;
      });
    }
    line('Scores are the share of available marks. They are not compared with a norm group and are not a diagnosis.', { size: 9, grey: true });

    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setFontSize(8);
      doc.setTextColor(90, 100, 115);
      doc.text(`Created ${plain(formatMoment(new Date().toISOString()))}, page ${page} of ${pages}`, right, doc.internal.pageSize.getHeight() - 10, { align: 'right' });
    }
    doc.save(`Psychometric_Report_${candidate.Candidate_ID}.pdf`);
  }
};
