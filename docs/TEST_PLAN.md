# Test plan (spec scenarios)

`npm test` runs the automated checks (no database). Items marked **DB** must be tried once against MySQL after `npm run setup`.

| # | Scenario | Automated | Manual with the database |
|---|---|---|---|
| 1 | Student sees instructors from real enrollment | `flow.test` scenario 1+5, `rules.test` enrollment | Log in as `pilastrollo@` → dashboard lists Noel/Challiz/Ana; `anminulas@` lists Four/Five/Six |
| 2 | E-mail rules | `rules.test` (student 2-letter rule, staff full name, accents) | Admin → Add user, type a name, watch the e-mail fill in |
| 3 | Duplicate e-mails | `rules.test` alternatives | **DB** add the same name twice: alternatives appear, nothing is created; DB `UNIQUE` key is the last guard |
| 4 | Form persistence | `views.test` (values kept, passwords blank) | Enter a weak password / mismatch: other fields stay; stop MySQL and submit: draft restores after reload |
| 5 | Only relevant instructors notified | `flow.test` | Submit as Pia, log in as Instructor Four: no request |
| 6 | Compliance issue blocks dependents | `rules.test`, `flow.test` | Accounting places On Hold; Registrar's Clear is refused |
| 7 | Registrar restriction | `flow.test` | Try POSTing to `/staff/approvals/:id` early: refused by the server |
| 8 | Dean restriction | `flow.test` | same, before the Registrar signs |
| 9 | Final document only after the Dean | `flow.test` | Complete a request: certificate + QR + printable form appear |
| 10 | Overdue notifies, never approves | `flow.test` scheduler | Settings → due 1 h, "Run follow-up check now"; statuses unchanged |
| 11 | Advance only after verified resolution | `rules.test`, `flow.test` | Hold → Clear by the same office → Registrar becomes eligible |
| 12 | Role security | middleware + SQL scope (review) | **DB** student opens `/admin`: 403; instructor opens another instructor's approval id: 404 |
| 13 | Audit history | engine writes audit rows in the same transaction | **DB** Admin → Audit shows submit, holds, signatures, completion, revoke |
| 14 | Concurrency | design: `SELECT … FOR UPDATE` on the request, `UNIQUE(certificates.request_id)` | **DB** two browsers press *Clear* on the last two items at once: exactly one certificate |
| 15 | Mailbox not falsely verified | `views.test` | New users show "Not verified"; only the admin button changes it (audited) |

## Added: import (accounts; enrollments are derived), clearance form PDF, signature image
| Scenario | Automated | Manual with the database |
|---|---|---|
| CSV parsing and row validation (new / skipped / duplicate / unknown) | `importer.test` | Import `students-template.csv` after editing student numbers; run it twice: second time everything is "skipped". The import page offers no enrollment list |
| Student CSV with program, department and section | `importer.test` | Import 3 students of a new program: Academics lists the program, its department and the sections by themselves |
| Instructor CSV (subjects required), students in either order | `importer.test`, `views.test` | **DB** Import instructors with sections and subjects, then the students (or the other way round): Users → Subjects lists those subjects for each student, the instructor's inbox shows *My teaching assignments*, and a student's clearance lists exactly those instructors; a row without subjects is refused |
| Print vs Save to device | `views.test`, `pdf.test` | On a clearance form press **Print** (print dialog) and **Save to device (PDF)** (a .pdf file is downloaded and opens in a PDF reader with signatures and QR) |
| Signature image validation (PNG/JPEG only, size, magic bytes, no SVG) | `importer.test` | Draw and save; sign a clearance; change the signature; the old form still shows the old image |

## Added: accounts import, payments, lockout, enrollment purpose, themes
| Scenario | Automated | Manual with the database |
|---|---|---|
| Account upload creates users with temporary passwords | `importer.test`, `views.test` (done page) | Upload `students.csv`: accounts appear in Users; log in with the shown password; forced to change it |
| Student pays, office verifies, office cannot clear before | `payments.test`, `money.test`, `views.test` | Submit a Graduation clearance as a student: fees appear; Pay now with a reference; REG confirms; clearing works only afterwards. Reuse the same reference: refused |
| Waive a fee | `payments.test` | As an office, waive an unpaid fee with a reason: Clear becomes available |
| Deactivated account | `lockout.test` | Log in as a user, deactivate them as admin in another browser, click anything: signed out; login shows the deactivated message |
| Enrollment purpose | `flow.test` | Submit *Enrollment*: only JPCS and your college's council receive it; both sign: completed |
| Themes | `views.test` (picker present) | Pick each theme on the login page and inside the app; check contrast and the printable form stays light |
| Double click on Pay / Submit | row locks (`FOR UPDATE`) + `UNIQUE(method, wallet_ref)` | Two tabs submit the same payment: only one is accepted |

## Added: excuse letter
| Scenario | Automated | Manual with the database |
|---|---|---|
| PDF validation (real PDF only, 2 MB, safe file name) | `letter.test` | Try a renamed .jpg and a 3 MB PDF: both refused with a clear message |
| Leave of Absence needs a letter; signers must mark it read before clearing; On Hold never needs it | `flow.test` | **DB** Submit Leave of Absence as a student; as Accounting open the letter, try *Clear* first (refused), press *Mark as read and approved*, then clear |
| Screens (student form, signer panel, student status, printable form) | `views.test` | Student sees "Read and approved by …"; another student cannot open the letter URL (404) |
| "Others" is the last purpose | n/a (SQL `ORDER BY`) | **DB** New clearance page lists Graduation, Transfer, Leave of Absence, Enrollment, Others |

## Added: temporary passwords by e-mail, sticky header
| Scenario | Automated | Manual with the database |
|---|---|---|
| Message content, Brevo/Resend requests, refusal/timeout handling, escaping, parallel sending with partial failure | `mailer.test` | n/a |
| Screens show the password only when the e-mail did not go out | `views.test` | **DB + mail** Add a user and a bulk import with `MAIL_PROVIDER=console`, then with a wrong key: passwords appear only for rows that failed |
| Reset password (admin) | `views.test` | **DB** Users → Reset password; the person can log in with the new temporary password and is forced to change it |
| Header stays at the top | `views.test` (CSS) | Scroll a long page on a computer and on a phone; open a menu while scrolled |
