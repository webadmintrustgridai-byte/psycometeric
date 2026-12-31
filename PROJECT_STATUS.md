# Project status: Psychometric Assessment enhancement

Read this file before resuming work. Update it after each phase.
This repository is public: never write passwords, keys or exploit details here.

Last updated: 2026-12-31

| Phase | Scope | Status |
|---|---|---|
| P1 | Repository analysis and plan | Done |
| P2 | Candidate portal cleanup, UI spelling | Done |
| P3 | Assessment structure, Sets A/B/C | Options are shuffled. New questions still needed (F5, F6, F23) |
| P4 | Database and batch management | Deployed 2026-12-29 |
| P5 | Secure access and examination engine | Autosave, offline retry and server time checks done. Scoring still in the browser (F12) |
| P6 | Admin dashboard and evaluation | Deployed 2026-12-29 |
| P7 | Question bank, validation, constraints | Deployed 2026-12-29. No version history |
| P8 | Functional, security and load testing | Functional tests done. Load test not started |
| P9 | Deployment and pilot (first batch of 20) | Not started |

Deploy the Apps Script first and the web app second: see `PSYCHOMETRIC_APPS_SCRIPT/DEPLOYMENT_GUIDE.md`.

Commands: `npm test` runs the tests. `npm run demo` opens the app with invented data at `http://127.0.0.1:3200` and contacts no live service.

Do not use `npx vite --mode isolated` for testing. Vite also reads `.env.local` in that mode, so a computer with live settings there reaches the live service.

## Update of 2026-12-31 (Apps Script 6.1.0)

The Apps Script is deployed (deployment version 9). The web app is deployed from this branch. Results and limits: `VERIFICATION_REPORT.md`.

| Area | Added |
|---|---|
| Candidate Database | CSV and Excel upload, template, shortlisting, activate and deactivate, sign-in status, export |
| Assessment Sets | Questions, minutes, marks, categories, pass mark, mixing, dates and versions per set |
| Batches | Start and end date, moving people, changing the set |
| Dashboard | Progress from stored records, with filters and charts |
| AI Questions | Drafts from Gemini or an OpenAI-compatible service, checks, approval |
| AI Agents | Seven agents with on/off, token limit and history |
| Evaluation | Correct, incorrect, unanswered, time, PDF report of a batch, CSV |
| Invitations | Preview, approval, reminders, history. Test mode until `CANDIDATE_EMAIL_MODE` is `LIVE` |

| Finding | Now |
|---|---|
| F12 | Partly open. Questions stored in the sheet are scored on the server. The built-in questions are still scored in the browser |
| F5, F6, F7, F8, F23 | Open. They need new questions. New sets no longer copy the unusable ones |

## Update of 2026-12-29 (Apps Script 6.0.0)

Sections 1 to 5 describe the state of 2026-12-16. This section says what changed since. Both logins are unchanged by this work.

| Finding | Now |
|---|---|
| F1, F14 | Fixed. Sets, batches, batch members and question edits are stored in the Google Sheet |
| F3 | Fixed for candidates. Each attempt has its own option order; the stored answer keeps the author's letter |
| F13 | Fixed. IDs no longer depend on the number of rows |
| F15 | Batches are validated, and unfinished papers give a warning. The laboratory name is kept |
| F16 | Reduced with `EMAIL_ALERT_MODE` |
| F17 | Fixed. The PDF report and the details window show stored values only |
| F20 | Fixed. Candidates receive only their own records |
| F5, F6, F7, F8 | Open. They need new questions. The admin portal now shows F5 and F8 per paper |
| F12 | Partly open. The server checks the time window, the time limit and the attempts. Scoring and the answer key are still in the browser |
| F23 (new) | Open. All 30 aptitude questions of Set C are placeholder text. Do not use Set C |

New tabs differ from section 4: `DB_17_Assessment_Sets`, `DB_18_Batches`, `DB_19_Batch_Candidates`, `DB_20_Answer_Drafts`.

## 1. How the app works today

- Frontend: React 18, Vite, TypeScript, Tailwind. Hosted on Vercel as static files with no server code.
- Data layer: `src/services/apiService.ts`. Every read and write uses the browser's `localStorage`. Writes are then sent to Apps Script in `no-cors` mode, so the app never sees whether they worked.
- Backend: `PSYCHOMETRIC_APPS_SCRIPT/AllInOneCode.gs` over one Google Sheet. The other `.gs` files are older split versions of the same code.
- On 2026-12-16 the deployed backend was v5.1.0. Since 2026-12-29 it is v6.0.0 (deployment version 8). Apps Script is deployed by hand.
- Live data on 2026-12-16: 5 candidates (2 rows repeat an email already used), 3 assignments, 1 completed attempt with no set recorded, 0 questions.
- Tests: `tests/*.test.mjs`, run with `npm test`.

## 2. Findings

Tested = reproduced by running the code in isolation, or by a read-only check of the live system.

| ID | Finding | Evidence | Fixed in |
|---|---|---|---|
| F1 | Batches and sets exist only in the admin's browser. The six backend actions they call do not exist. Candidates on other devices would see "Not assigned" and could not start. | Code | P4 |
| F2 | Batches, sets and question edits are erased on every page reload. The start-up cleanup in `apiService.ts` removes all `tg_` keys not ending in `_v5`. | Tested | **Fixed in P2** |
| F3 | The correct answer is "A" for all 270 questions and options are never shuffled. Choosing A throughout scores 30/30 in all nine papers. | Tested | P3 |
| F4 | Assessment labels are swapped in the uncommitted changes. `ASM_APTITUDE` (mathematics) is titled Communication; `ASM_COMPREHENSION` (reading) is titled Aptitude. | Tested | **Fixed in P2** (app). Emails in Apps Script still use the old titles: P4 |
| F5 | Psychometric Sets B and C reuse one identical set of four options for all 30 questions, and have no psychometric weights. Only Set A (30 questions) is usable. | Tested | P3, needs new content |
| F6 | Communication papers contain reading passages only. The bank has 7 verbal or grammar items, all inside the aptitude papers. | Tested | P3, needs new content |
| F7 | Aptitude difficulty is not comparable: 10 difficult questions in Set A, 1 in Set B, 10 in Set C. | Tested | P3 |
| F8 | The correct option is the longest one in 210 of 270 questions, so shuffling alone will not hide the key. | Tested | P3, admin review |
| F9 | The backend does not authenticate any request, and returns candidate contact details to anyone who has the URL. | Tested | P5, see section 6 |
| F10 | Admin sign-in is checked in the browser against a value that ships in the public bundle. | Tested | P5, see section 6 |
| F11 | Candidate sign-in needs only an email, ID or name. There is no password. | Tested | P5, decision D2 |
| F12 | Timer, scoring, attempt limits and set checks all run in the browser, and the answer key ships in the bundle. | Code, tested | P5 |
| F13 | Candidate IDs come from the local candidate count. Two people registering at the same time get the same ID, and the second overwrites the first in the sheet. | Tested (ID clash), code (overwrite) | P4 |
| F14 | `DB_6_Question_Bank` has no column for set, passage or option weights, so the backend cannot hold set-based papers. | Code | P4 |
| F15 | `AssessmentBatch` has a Laboratory Name field, which the specification excludes. Batches are created as active, with no check for being empty or incomplete. | Code | P4 |
| F17 | The admin's candidate profile showed the same fixed scores for everyone, and the PDF report prints invented scores and strengths. | Code | Screen **fixed in P2**. PDF button hidden until P6 rebuilds it |
| F18 | Portal choice depended on the URL as well as the role, and a missing profile fell back to another candidate. | Tested | **Fixed in P2** (app). Server checks: P5 |
| F19 | The administrator sign-in form contained saved values. | Tested | **Fixed in P2** |
| F20 | Every browser, including candidates', downloads the full candidate list. | Code | P5 |
| F21 | The old sign-up form pre-filled academic marks, so stored marks may be defaults and not real values. | Code | Form removed in P2. Do not rely on stored marks |
| F22 | Questions use US spelling (behavior, judgment) while the UI uses UK spelling. No misspelled words found in the 270 questions or the UI. | Tested | Admin review in P7; questions not changed |
| F16 | Each assessment sends two emails. A batch of 20 sends 120, above the 100 per day limit for a consumer Google account. | Code, Google quota page | P5 |

## 3. Decisions

| ID | Decision | Outcome |
|---|---|---|
| D1 | Where exam data lives | **Decided 2026-12-16: keep Google Sheets and Apps Script** |
| D2 | What a candidate enters to sign in | Open, needed for P5. Recommended: current email sign-in plus a personal code issued by the admin |
| D3 | New content for F5 and F6 | Open, needed for P3. Recommended: draft as unpublished questions for admin review |
| D4 | How 1,120 candidates are registered, now that public sign-up is gone | Open, needed for P4. Recommended: CSV import in the Candidates screen |

## 4. Target design on Google Sheets

Assessment IDs keep their meaning so the historical attempt stays valid: `ASM_COMPREHENSION` is Assessment 1, `ASM_APTITUDE` is Assessment 2, `ASM_EI_SITUATIONAL` is Assessment 3. Titles and order come only from `CONSOLIDATED_ASSESSMENTS` in `src/types/index.ts`.

Principle: Apps Script makes every decision (identity, set, batch, timer, scoring, limits). The browser only displays. The app must read each response and stop using `no-cors`.

New tabs, added by the existing `ensureDatabaseSheets` migration; existing tabs only gain trailing columns:

| Tab | Purpose |
|---|---|
| `DB_17_Assessment_Sets` | Set code, name, DRAFT, PUBLISHED or RETIRED |
| `DB_18_Set_Questions` | Set, assessment, question, version, position |
| `DB_19_Batches` | Batch ID, name, capacity, set, date, start, end, status |
| `DB_20_Batch_Candidates` | Batch, candidate, attendance |
| `DB_21_Answer_Drafts` | One row per attempt for autosave; copied to `DB_9` on submission |
| `DB_6_Question_Bank` | Adds set, passage, scenario, option weights, version |

Sheets has no constraints or transactions, so these are replaced as follows:

| Specification | Replacement | Limit |
|---|---|---|
| UNIQUE, foreign key, CHECK, NOT NULL | One validation module, checked inside a script lock before each write | Does not cover manual edits in the Sheet, so tabs are protected |
| Transactions | Validate everything first, then write under one short lock | A crash between two writes is repaired by a check, not rolled back |
| Parameterised queries | Not applicable. Values that start with `=`, `+`, `-` or `@` are stored as text to stop formula injection | |
| Indexes | Cached lookups by ID | Cache refreshes after each write |

Keeping within Google's limits (30 simultaneous runs per user):

- Answers are sent in groups at random intervals, and kept in the browser until the server confirms them.
- Question papers and batch data come from the cache. Reading takes no lock.
- Emails leave the request path. A timed job sends one summary per batch.
- Starts are spread over a few seconds, and refused requests retry automatically.
- Until the P8 load test passes at 120, plan for no more than 60 candidates at the same time.

Load testing needs a separate copy of the Sheet and its own Apps Script deployment, created by the owner, so that tests never touch live data.

## 5. Work per phase

- **P2**: Done. Unused components (`CandidateComparisonMatrix`, `AdminVideoReview`, `ReportViewerModal`, `AssessmentTemplateBuilder`) are left in the repository; they are not part of the build.
- **P3**: Fix F3 and F7. Move verbal items into Communication. Draft content for F5 and F6.
- **P4**: New tabs and columns, batch and set actions in Apps Script, batch screens connected to them, candidate import (D4), a local Apps Script emulator for tests. Fix F1, F13, F14, F15.
- **P5**: Server sessions, access checks, `/assessment/<set>` routes, timer, autosave with offline retry, idempotent submit, audited admin reset. Fix F9 to F12, F16 and F20.
- **P6**: Replace the Candidates screen statistics (highest score, average score, fixed benchmarks). Database-driven statistics, monitoring table with filters, evaluation view. Attendance kept separate from completion.
- **P7**: Versioned question editor, bulk import, duplicate and spelling flags, publishing checks, shared validation.
- **P8**: API tests for isolation, capacity and attempts; load tests at 20, 60 and 120; desktop and mobile checks.
- **P9**: Deploy, then release Batch 001 (20 candidates) after approval.

Publishing is blocked for any set that still contains F3 or F5 defects.

## 6. Urgent actions for the owner

1. Make the GitHub repository private. It is public.
2. Change the admin password anywhere it is reused. The current one is in the public code and its history.
3. Revoke the GitHub access token stored in this computer's git remote URL, and sign in with a credential manager instead.
4. Restrict the Apps Script web app until P5 is live, if no assessment is running.

## 7. Change log

| Phase | Files modified | Database changes | Tests |
|---|---|---|---|
| 2026-12-31 | `AllInOneCode.gs`, `api/central.js`, `apiService.ts`, `reportGenerator.ts`, admin and candidate screens. New: `api/_ai/`, `automationService.ts`, `agentTasks.ts`, eight admin screens, helpers in `src/utils/`, `tests/demo/`, three test files | Five new tabs (`DB_21` to `DB_25`), new columns at the end of five tabs | 58 of 58 tests passed; type-check and build passed; checked in a browser with invented data |
| 2026-12-29 | `AllInOneCode.gs`, `api/central.js`, `apiService.ts`, `scoringEngine.ts`, `reportGenerator.ts`, admin, recruiter and candidate screens. New: `src/utils/`, `AssessmentSets.tsx`, `EvaluationView.tsx`, `LiveMonitor.tsx`, `ResultsAnalysis.tsx`, three test files | Four new tabs, new columns | 39 of 39 tests passed; type-check and build passed; both portals checked in a browser against an in-memory server |
| P2 | `index.html`, `package.json` (test command), `App.tsx`, `Header.tsx`, `AuthScreen.tsx`, `UserPortal.tsx`, `PsychometricTestStation.tsx`, `AdminPortal.tsx`, `QuestionBankManager.tsx`, `CandidateDetailModal.tsx`, `RecruiterDashboard.tsx`, `initialSeedData.ts`, `apiService.ts`, `types/index.ts`. New: `tests/candidate-dashboard.test.mjs`, `.env.isolated`, `.claude/launch.json` | None | 14 of 14 tests passed; type-check and build passed; full candidate attempt, refresh, submission, timed auto-submission and all admin tabs checked in a browser at 375 px and 1280 px |
| P1 | `PROJECT_STATUS.md` (new) | None | Type-check passed; production build passed; isolated checks for F2, F3, F11, F13; read-only live checks |
