# DeepVector: workflow test and verification report

Date: 2026-12-31. The tests ran on one computer, before the deployment.

All data in this report is invented. The tests use a copy of the Google Sheet that exists only in memory. They did not touch the live sheet, the live sign-in database or real candidates, and they sent no email.

## Result

| Check | Result |
|---|---|
| Automated tests | 58 of 58 passed |
| Type check and production build | Passed |
| Browser check at 1400 px and 375 px, with sample data | Passed after the four corrections listed below |

Run them again with `npm test`. Open the app with sample data with `npm run demo`, then go to `http://127.0.0.1:3200/admin` and sign in as `admin@example.test`. Any password works, on this computer only.

## The workflow, step by step

| Step | What was checked | Test | Browser |
|---|---|---|---|
| Upload | CSV and Excel files, template, a clear result for every row | Yes | Yes, with a file saved by Excel |
| Duplicates | A registered person keeps their ID and account. Repeated and incomplete rows are refused | Yes | Yes |
| 75 of 130 | 75 invented people out of 130 are marked as shortlisted. No ID changes | Yes | No |
| Sets | Questions, minutes, marks, categories, pass mark, mixing, dates, versions | Yes | Settings opened, not saved |
| Batches | Start and end date, capacity, moving people, changing the set, closing | Yes | Viewed |
| Access | Only an active candidate with an open batch can start | Yes | Yes, a closed batch is locked |
| Sign-in | Requests without a valid signature are refused. A candidate gets only their own records | Yes | Demo sign-in only |
| Test | Timer, saved answers, refresh and resume, one attempt, submit | Yes | Yes |
| Automatic submission | The server measures the time and closes late attempts | Yes | Not repeated in this round |
| AI questions | Drafts, checks, duplicates, editing, approval, question bank | Yes, with sample answers | Yes, with sample answers |
| AI agents | Seven agents, on and off, token limit, history, failed runs | Yes | Yes |
| Evaluation | Marks by fixed rules, correct, incorrect, unanswered, time | Yes | Yes |
| Reports | PDF for a candidate and for a batch, CSV | Text only | Yes, both PDF files were opened |
| Dashboard | Every figure is counted from stored records and follows the filters | Yes | Yes |
| Invitations | Prepare, preview, approve, test mode, reminders, history | Yes | Yes |
| Storage | A second computer that has never seen the records shows the same figures | Yes | No |

## Sample data

`tests/support/sample-data.mjs` creates the records through the same steps as real ones, so they are connected.

| Records | Number |
|---|---|
| Candidates, batches, sets | 10 of each |
| Approved sample questions | 10 for each of the three assessments |
| Attempts | 11: 10 submitted and scored, 1 still running |
| Messages | 12: 10 invitations, 2 reminders. None was sent |
| Agent runs | Every one of the seven agents, and one run that fails on purpose |

The sample questions show that the steps work. They are not suitable for a real assessment.

## Found and corrected during this check

1. A new set could copy the placeholder questions of Set C. Questions that the set check calls unusable are now left out.
2. A passage that two sets share could bring the same question into a new set twice.
3. The batch chart overlapped its scroll bar.
4. "1 candidates" is now "1 candidate".

## Not tested

- **A real AI service.** No key is set. Only the built-in sample service was used, so the quality of real AI questions is unknown.
- **Real email delivery.**
- **The new script in Google Apps Script itself.** The tests run the same code in a simulator.
- **Load.** No test with many candidates at the same time.

## Known limits

- The built-in questions of Sets A, B and C are still scored in the browser. Questions stored in the sheet, which includes every new set and every approved AI question, are scored on the server.
- All 30 aptitude questions of Set C are placeholder text. Do not use Set C.
- The psychometric papers of Sets B and C repeat one set of options. They need new questions from a qualified professional.
- AI drafts for the psychometric assessment can be approved only with the name of the professional who reviewed them. The app records the name. It cannot check the qualification.
- Agents never select a candidate, change a score or make a diagnosis.
- The dashboard no longer has its laboratory and attendance filters. Attendance is still in Batch Management and in the CSV export.
