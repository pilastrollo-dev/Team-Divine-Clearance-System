# Team Divine · CSPC Digital Clearance (CCIT 106)

Digital version of the CSPC paper clearance: students submit a clearance for a purpose, the system generates the
signatories from the student's **actual enrollment** and the school's configuration, signatories clear or hold their
requirement with an **e-signature**, the Registrar and then the Dean sign last, and the completed clearance gets a
**QR code** anyone can verify.

Stack (Weeks 1–8): Node.js · Express · EJS · MySQL/MariaDB (XAMPP works) · Git/GitHub · AI-assisted development.

## Run it
```bash
npm install                   # run it again after an update: the PDF download uses the new pdf-lib package
cp .env.example .env          # set DB_PASSWORD (empty on XAMPP) and SESSION_SECRET
npm run setup                 # creates the database teamrene_clearance, its tables and SAMPLE data
npm run dev                   # http://localhost:3001
npm test                      # 93 tests, no database needed
```
Generate a session secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

> **Honest status:** the business rules, services, notifications, scheduler and all views are covered by automated
> tests. The SQL in `models/` has **not** yet been run against a live MySQL server by the author of this code
> (no database was available when it was generated). Run through `docs/TEST_PLAN.md` once after `npm run setup`.

## Sample accounts (made-up names, marked "Sample" in the admin list)
All emails end in `@my.cspc.edu.ph`. `npm run setup` prints every name, email and password; the full list is in `database/sampleUsers.js`.
Already set up before? Run `npm run rename-samples` to give your existing sample users the new names (passwords, enrollments and clearances are kept).

| Role | Names (email = full name, no spaces) | Password |
|---|---|---|
| Admin | System Admin (`systemadmin@`) | Admin@Teamrene1 |
| Students | Pia Jane Lastrollo (`pilastrollo@`, BSIT 2C) · Analiza Minulas (`anminulas@`, BSIT 2D) | stud123 · stud234 |
| Instructors | Noel Paguio, Ana Reyes, Challiz Omorog (teach 2C) · Maribel Nacario, Ramon Buenaflor, Jocelyn Ordoñez (teach 2D) · Eduardo Belmonte (unassigned) | instructor1 … instructor7 |
| Accounting | Rowena Cabrera · Teodoro Salazar · Marites Fuentes | Acct1#Cspc26 … Acct3#Cspc26 |
| Guidance | Lourdes Alcantara · Benjamin Rosales · Cynthia Mercado | Guid1#Cspc26 … |
| SAS | Armando Villareal · Glenda Pascual · Rodel Santiago | Sas1#Cspc26 … |
| Alumni Treasurer | Felicidad Navarro · Gilbert Aguilar · Imelda Castillo | Alum1#Cspc26 … |
| CSC Treasurer | Jerome Dizon · Katrina Valdez · Paolo Manalo | Csc1#Cspc26 … |
| Library | Teresita Bautista · Rolando Esguerra · Analyn Soriano | Lib1#Cspc26 … |
| Laboratory | Dennis Pineda · Josephine Ramos · Arnel Tolentino | Lab1#Cspc26 … |
| Cashier (verifies the first payment, never signs) | Lorna Villanueva · Ricardo Dela Pena · Mylene Estrada | Cash1#Cspc26 … |
| Registrar | Corazon Evangelista · Wilfredo Mendoza · Shirley Panganiban | Reg1#Cspc26 … |
| PTA | Remedios Abellana · Ernesto Sarmiento · Luisa Ocampo | Pta1#Cspc26 … |
| JPCS | Mark Joseph Tabuena · Bianca Reyes · Jericho Llaneza | Jpcs1#Cspc26 … |
| Department Student Council (CCS) | Sofia Marasigan · Lance Orbista · Trisha Balane | Sc1#Cspc26 … |
| Dean (CCS) · Dept. head | Rosel Onesa (`roselonesa@`) · Gregorio Almazan | Dean#2026 · DeptHead#2026 |

Pia (2C) and Analiza (2D) take the same subjects with **different instructors**, so you can see that Noel Paguio is
never notified about Analiza's request.

## Bulk import: only accounts
Admin → **People → Bulk import** has three lists (students, instructors, office staff). There is **no enrollment list**. Nothing else needs to be set up by hand: **programs, sections and departments** appear when you import students, **subjects** appear when you import instructors, **students are enrolled automatically** in the subjects their section's instructors handle, and **teaching assignments** are listed by themselves (instructors see them under *My teaching assignments*).

| List | Columns | Created |
|---|---|---|
| **Student accounts** | `given_name,family_name,student_no,email,program,department,section` | at once, with a one-time temporary password |
| **Instructor accounts** | `given_name,family_name,employee_id,email,department,program,section,subjects` | at once, with a one-time temporary password |
| **Office staff accounts** | `given_name,family_name,employee_id,office,email,department` | at once, with a one-time temporary password |

* **Students** must have their ID, institutional e-mail, program, department and section (the password is generated and shown or e-mailed once). The **department** is the college whose **Dean, Student Council and Department Head** sign for that student, so write it the same way for everyone (`CCS`; capitals and spacing do not matter, the first spelling used is kept). A program that does not exist yet is created with that department, and so is the section (`2C` = year 2, section C; `BSIT 2C` also works). A row that puts an existing program under a different department is refused.
* **Instructors** must have ID, institutional e-mail, department, program, section **and subjects**. Write several sections as `2C; 2D` (or `BSIT 2C; BSCS 1A`), several programs as `BSIT; BSCS`, several subjects as `CCIT 106; IT 201`. Every listed subject is taught in every listed section. A subject that does not exist yet is created from this column; add a title with `CCIT 106: Application Development` (otherwise the code is the title). An instructor can be imported before the students of that section exist: the students are enrolled as soon as they are imported. Importing an instructor who already has an account leaves the account unchanged and only **adds** the subjects and sections in the row.
* **Enrollment is derived, never imported.** A student is enrolled in every subject that an instructor handles in the student's section, for the current term. This runs after every student import, every instructor import, when a student is added or edited under Users, and when the current term changes. Existing enrollments are never changed or removed, so clearance history stays traceable. If no current term is set, enrollment starts as soon as you set one.
* **Teaching assignments** = *instructor handles the section and subject* + *students of that section are enrolled in it this term*. They are refreshed together with the enrollments. A student's instructor signatures come from them, exactly as before.
* Rows that cannot be created (already exist, missing column, unknown department mix-ups) are listed with the reason. Tick *Show me a preview first* to check an account list before anything is saved.
* **PDF lists** (students, instructors) need selectable text and are best-effort. A PDF has no program, department, section or subjects, so type them once in the boxes above the list (for instructors, add the subjects in the CSV or preview text). The surname is taken as the last word of a name; fix any wrong name under Users → Edit.
* E-mail must be the institutional address (`@my.cspc.edu.ph`). Student and instructor rows must carry it; staff rows may leave it blank to have it generated.
* Templates are downloadable on the import page. **Users → Subjects** shows a student's enrolled subjects (read-only).

## Fees and e-wallet payments
**Step 1 – the Cashier (₱100).** Every Graduation / Transfer / Leave of Absence / Others clearance starts with a ₱100 payment to the **Cashier**, paid online by GCash or Landbank. The Cashier verifies it under **Payments** and the student receives a receipt (`OR-2026-000123`). The Cashier **does not sign** the clearance: the receipt itself clears that step, and only then do the offices (and instructors) receive the request and start signing. PTA and Alumni fees can be paid only after the Cashier receipt. The **Registrar no longer charges a fee** (it only signs at Stage 2).

**Only the Cashier, the Alumni Treasurer and the PTA ask for payment.** The Registrar and every other office have no fee. Running `npm run setup` on an existing database enforces this: students who already paid are marked **paid**, unpaid fees of other offices are waived, and their clearances continue.

**Instructors sign only for Transfer.** For a Transfer, the instructor of every subject the student is enrolled in (subject + section + term) must sign at Stage 1, after the Cashier receipt. For all other purposes only offices sign. An admin can change this per purpose under Purposes.

The **PTA and the Alumni Treasurer** still charge a fee (Admin → School setup → *Fees and e-wallets*), and so can any other office.
1. The fee is copied onto the student's clearance when it is submitted (later price changes never alter it).
2. On the clearance page the student presses **Pay now**, sees the office's **GCash / Landbank** number (and QR), sends the exact amount, and types the **reference number** from the receipt.
3. The office opens **Payments**, checks its own wallet, and **confirms** (a receipt `OR-2026-000123` is issued) or **rejects** with a reason. A reference number can be used only once.
4. An office **cannot clear** a student while its fee is unpaid or waiting to be verified. The rule is enforced in the backend transaction. The office may instead **waive** the fee (reason required, audited), for example for a scholar.
> This is a **verified-by-the-office** flow: the system never touches money. A live payment gateway (automatic confirmation) needs your own merchant account and is not included. Sample fees and wallet numbers are marked *Sample*: replace them with the real ones.

## Clearance purposes
Graduation, Transfer, Leave of Absence, Others, and **Enrollment**. For *Enrollment* only the **JPCS** and the **Department Student Council** sign (no instructors, Registrar or Dean). The Student Council works like the Dean: each department has its own council, and a request goes to the staff of the **student's own college** (create council accounts with office *Department Student Council* and that college). Change who signs under Admin → School setup → Clearance purposes.

## Temporary passwords by e-mail
* New accounts (one at a time or imported in bulk) and **Reset password** (Admin → Users) e-mail the person a login link and a one-time temporary password. They must choose their own at first login.
* Set it up with `MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM` in `.env` / Render: step by step in `MAIL_SETUP.md` (Brevo, free). With `MAIL_PROVIDER=off` (default) passwords are shown on the admin screen as before; if one e-mail fails, only that password is shown.
* `MAIL_PROVIDER=console` prints the e-mail in the terminal for trying it on your own computer.
* The top bar now stays visible while you scroll (compact on phones).

## Excuse letter (Leave of Absence)
* Purposes are listed with **Others always last**.
* A purpose can require an **excuse letter**. *Leave of Absence* does by default; admins can switch it on or off per purpose under **School setup → Clearance purposes** ("Student must attach an excuse letter (PDF)").
* The student picks the PDF (max 2 MB, must be a real PDF) on the *New clearance* page. It is stored with the request.
* Every signer opens the letter from their request page and presses **✔ Mark as read and approved**. The system will not let them *Clear and sign* until they have (they can still place the request On Hold).
* The student sees who has read it, and the printable form lists the offices that marked it.
* Existing database: run `npm run setup` again, or run `database/upgrade-production.sql` once in your database tool.

## Colours: light and dark themes
Press **🎨 Theme** (top right, also on the login page): *Light* Ocean, Forest, Sunset · *Dark* Midnight, Charcoal, Night forest · or *Match my device*. The choice is remembered in your browser.

## Deactivated accounts
A deactivated account cannot log in, and anyone already logged in is **signed out on their next click**. They are also skipped when notifications are sent.

## Easier to use
Menus are grouped (People, School setup, Monitor); students see a one-line **"what to do next"** card; admins get a **getting-started checklist**; new accounts default to a temporary password; long explanations are tucked into "How does this work?" panels.

## E-signature image
Instructors and office staff open **My signature** (header) to draw or upload a signature (PNG/JPEG, max 200 KB). It is copied onto each clearance **at the moment they sign** and printed on the form, so changing it later never alters past signatures. The image alone signs nothing: every signature still needs the confirmation tick and the signer's password.

## Upgrading an existing database
The database is called **teamrene_clearance** (`DB_NAME=teamrene_clearance` in your `.env`). `npm run setup` creates it and keeps existing data.
Run `npm run setup` again. It keeps your data and adds the new `signature_image` columns and the `instructor_sections` table. On a hosted database run `database/upgrade-production.sql` once, then `npm install`. Instructors created before this version have no sections yet: import their list again with the section column. Existing accounts are not changed, only the sections are added.

## E-mail rules
* Student: first **two** letters of the first name + surname → `Pia Jane Lastrollo` = `pilastrollo@my.cspc.edu.ph`.
* Instructor, staff, registrar, dean…: full name without spaces → `juandelacruz@my.cspc.edu.ph`.
* Spaces, accents and punctuation are removed; always lowercase. The form fills it in live as the admin types.
* Taken? The form shows the alternatives (with middle initial, then numbers) and keeps everything else. Uniqueness is
  also enforced by a database `UNIQUE` key, so a double click or two admins can never create a duplicate.
* A generated address is **not** a real mailbox. Accounts start as "Not verified"; an admin can record
  "I confirmed this mailbox exists" (audited). No mailbox is ever claimed to exist otherwise.

## How the workflow works
1. **Submit** – student picks a purpose (Graduation, Transfer, Leave of Absence, Others + explanation). The system builds
   the signatory list = offices required for that purpose (admin-configurable, with a stage per office) + the instructors who
   teach the student's enrolled subject **and** section this term. One open clearance per student.
2. **Stages** – default: Stage 0 Cashier receipt (₱100, no signature) → Stage 1 offices (plus the student's own subject instructors for Transfer only) (any order) → Stage 2 Registrar → Stage 3 Dean. An approval is
   signable only if every approval in an earlier stage is **Cleared** and no compliance issue is open. Enforced in the
   backend transaction, not by hiding buttons. Admins can change stages per purpose under **Purposes**.
3. **Statuses** – *Pending*, *On Hold* (reason required, creates a compliance record, blocks later stages), *Cleared*
   (re-verified by the same signatory), *Overdue* (derived from the deadline; the real Pending/On Hold state is kept),
   *Completed* (Registrar and Dean signed → certificate and QR issued).
4. **E-signature** – clearing needs a confirmation tick **and the signer's password**; a typed name is not a signature.
   Each signature stores signer, role, office, stage, time, IP and an HMAC. Admins cannot sign or bypass anything; the only
   admin override is *revoking* an issued certificate (reason + password + audit).
5. **Notifications** – every role has a 🔔 inbox with request number and a link. Signers hear about a request only when it
   reaches them (Registrar/Dean when they become eligible). Students hear about every change.
6. **Deadlines** – each approval is due after `due_hours` from when it becomes actionable; a notice goes out before the
   deadline, reminders when overdue, and one escalation to the admin (and department head if enabled). Reminders never
   approve anything. Admin → **Settings**.
7. **Final clearance** – the form (`/forms/:id`) has two buttons: **🖨 Print** (to a printer) and **⬇ Save to device (PDF)** (`/forms/:id/download`, a real PDF file with signatures, timestamps, fees and QR, saved on the phone or computer). Unfinished, cancelled and revoked forms carry a watermark in both.
   `/verify/<token>` shows **VALID / EXPIRED / REVOKED / ALREADY USED**.

## Where each requirement lives
| Spec module | Code |
|---|---|
| Roles, access control | `middleware/auth.js`, SQL `scope()` in `models/clearances.js` |
| E-mail generation, duplicates | `lib/emailGen.js`, `routes/admin.js`, `public/js/app.js` |
| Account forms, field-level errors, password checklist, drafts | `views/admin/user_form.ejs`, `views/partials/*`, `public/js/app.js` |
| Bulk import, programs/sections/subjects, teaching assignments | `routes/academics.js`, `lib/importer.js`, `models/academics.js`, `lib/enrollment.js` |
| Clearance form PDF | `routes/forms.js`, `services/pdfForm.js` |
| Purposes and required signatories | `routes/academics.js` (Purposes), `models/purposes.js` |
| Sequential workflow, compliance | `lib/rules.js`, `models/clearances.js#decideAtomic` |
| E-signatures, audit trail | `services/clearanceService.js`, `models/audit.js`, tables `signatures`, `audit_logs` |
| Notifications, deadlines, escalation | `services/scheduler.js`, `models/notifications.js`, Settings page |
| Dashboards and reports (+CSV) | `routes/staff.js`, `routes/admin.js`, `routes/reports.js` |
| Final document, QR | `routes/forms.js`, `services/pdfForm.js`, `routes/verify.js`, `models/certificates.js` |

## Week 1–8 checklist
Week 1 setup, `.gitignore`, `.env.example` · Week 3 privacy note (only name, student no., e-mail; kept one academic year) ·
Week 4 `docs/REQUIREMENTS.md` · Week 5–6 Express/EJS/MySQL, parameterised queries, no `SELECT *`, error handler ·
Week 7 `CONTRIBUTING.md` (branches + Conventional Commits) · Week 8 `docs/AI_DEVELOPMENT_LOG.md`.

## Not done / simplified (Won't this round)
Automatic e-wallet confirmation through a payment gateway (payments are verified by the office) · Sending real e-mail or SMS (notifications are in-app) · e-mail verification link (needs an authorised mail service;
manual admin confirmation instead) · signing on behalf of someone
(delegation) · automatic deletion after one academic year · per-user permission editor (permissions follow role + office).
