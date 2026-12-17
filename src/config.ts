/**
 * TRUSTGRID.AI - MASTER APPLICATION CONFIGURATION
 *
 * The Google Apps Script address and its secret are server settings (see .env.example).
 */

/**
 * Master Administrator Alert Recipient Email
 * Receives automated alerts for:
 * 1. Candidate Registration
 * 2. Exam Taking (Test Started with Test Name & Paper Set)
 * 3. Test Completion & Evaluations (Full Score, Test, Set, Section Breakdown & Answers)
 */
export const ADMIN_ALERT_EMAIL: string =
  (import.meta as any).env?.VITE_ADMIN_ALERT_EMAIL ||
  'poojasri.trustgrid@gmail.com';
