<div align="center">

<img src="assets/banner.svg" alt="MockView. Practice technical interviews out loud with an AI interviewer." width="100%">

<br>

![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-F4C992?style=flat-square&labelColor=0B1F3B)
![Stack](https://img.shields.io/badge/Stack-Electron%20%2B%20Next.js%20%2B%20FastAPI-8FB6D9?style=flat-square&labelColor=0B1F3B)
![Fields](https://img.shields.io/badge/Specializations-64-F4C992?style=flat-square&labelColor=0B1F3B)
![Questions](https://img.shields.io/badge/Questions-10%20%2B%20follow--ups-8FB6D9?style=flat-square&labelColor=0B1F3B)
![Cost](https://img.shields.io/badge/Hosting%20cost-None-F4C992?style=flat-square&labelColor=0B1F3B)

<a href="../../releases/latest/download/MockView_installer.exe"><img src="assets/btn-windows.svg" alt="Download for Windows" height="56"></a>
<a href="../../releases/latest"><img src="assets/btn-releases.svg" alt="All downloads" height="56"></a>

</div>

<br>

**MockView** is a desktop app for practicing technical interviews out loud. Pick one of 64 specializations, choose an interviewer, and hold a spoken interview made of a short introduction and exactly 10 main questions, with adaptive follow-ups when an answer is thin. When you finish, you get a scored report that shows what to fix first.

It runs on **your own computer** with **your own free Gemini API key**. There is no MockView server, no account and no hosting bill, and your interviews stay on your machine.

MockView has **two sections**, chosen on the first screen:

- **Practice interviews**: the personal coach described below, with progress tracking and a daily interview challenge.
- **Company hiring**: companies create positions, import applicants from Google Forms, schedule and invite them, and review proctored interviews on a ranked dashboard. Applicants take the interview in the MockView desktop app. This section needs the hosted server (see *Company hiring*).

<div align="center">
<img src="docs/img/dashboard.png" alt="The MockView dashboard with your reports, score trend and interviewers" width="100%">
</div>

<div align="center">
<img src="assets/features.svg" alt="Features: speak your answers, adaptive follow-ups, deterministic scoring, four interviewer roles, resume and job description, private by design" width="100%">
</div>

## How an interview works

```mermaid
flowchart LR
    A["Pick a field<br/>(64 to choose from)"] --> B["Set level, difficulty,<br/>language and length"]
    B --> C["Optional: add your resume<br/>or a job description"]
    C --> D["Choose an interviewer<br/>and personality"]
    D --> E["Introduction"]
    E --> F{"10 main questions"}
    F -- "thin answer" --> G["Adaptive follow-up"]
    G --> F
    F -- "all answered" --> H["Scored report<br/>and practice plan"]
    H --> I["History, progress<br/>and comparison"]
```

## What you get in the report

Every finished interview produces a report you can keep, export as a PDF and compare with earlier ones:

| Section | What it shows |
|---|---|
| Overall result | A score out of 100, a performance level and how many questions and follow-ups were asked |
| Skills radar | Your score on each skill area of the chosen field |
| Strengths and gaps | What you did well and where answers were weak |
| Recommendations and roadmap | A short practice plan, ordered by what to fix first |
| Progress and compare | Score over time, and side-by-side comparison of two interviews |

Scores come from **fixed scoring rules** (version 1.0), not from the model's mood: the same answers always produce the same score. The AI only supplies a judgment for each criterion. The report is a practice summary, not a hiring prediction.

<div align="center">
<img src="docs/img/report.png" alt="An interview report with the overall score and skills radar" width="100%">
</div>

## Practice: progress and daily challenges

| Feature | What it does |
|---|---|
| Progress tracking | Practice streak, a weekly goal you set, 12 weeks of activity, score and response-style trend, your weakest skills first (with change since last time) and milestones |
| Daily interview challenge | One new question a day in your field, scored with feedback, a stronger sample answer and a streak |
| Response style | Every report and challenge rates *how* you answered: unnecessary verbosity, hesitation (filler words, speaking pace), use of technical terminology and how well ideas are organized, with feedback |

## Company hiring

```mermaid
flowchart LR
    A["Create a position<br/>(title, description, interviews)"] --> B["Import applicants<br/>(Google Forms CSV or Sheet)"]
    B --> C["Questions: AI-written,<br/>your own (AI-reviewed) or both"]
    C --> D["Schedule one applicant<br/>or a group"]
    D --> E["E-mail invitations<br/>(code, time, app link)"]
    E --> F["Applicant verifies<br/>(code + e-mailed OTP + device)"]
    F --> G["Proctored interview<br/>in the desktop app"]
    G --> H["Ranked dashboard<br/>and detailed reports"]
```

| Area | Details |
|---|---|
| Positions | Job title and description, field, seniority, language; technical interview, HR interview or both, in one sitting (HR starts right after technical) or on separate schedules; expected applicants and how many to accept |
| Applicants | Import a Google Forms response export (CSV) or a shared Google Sheet link. Name, e-mail, phone and CV columns are found automatically (English or Arabic headers); every other answer is kept. Repeated submissions from the same e-mail are skipped |
| Questions | The AI writes questions from the job title and description, or the company adds its own. Every company question is reviewed by the AI for clarity, fairness and whether it can be answered in an interview, with a suggested fix |
| Live coding | The company picks the category (algorithms and data structures, debugging, SQL, backend, frontend, refactoring, object-oriented design, data processing, concurrency) from a dropdown, the language (10 to choose from) and the difficulty, or writes its own task with examples and hidden tests. The applicant writes code in an editor where pasting is blocked; the AI traces the hidden tests and reviews complexity and quality |
| Scenario simulation | Realistic work situations (an incident, a difficult stakeholder, a design trade-off) with logs or messages, answered as the applicant would act |
| Scheduling and invitations | Individual or group times, optional staggering, join window; e-mails with the date and time, a personal code and the app download link. Without an e-mail server the company can copy the codes |
| Identity | One applicant, one attempt: a personal invitation code, a one-time code sent to the applicant's own e-mail, consent, and the invitation is locked to the first computer used. A code cannot be used on a second computer, and an interview cannot be taken twice |
| Proctoring | Camera checks (no face, more than one person, looking away, covered camera, virtual camera), leaving the window, pasting, screen-capture protection and developer tools. Each problem shows a warning immediately; at 5 warnings (configurable) the interview ends |
| Other windows and tabs | Switching to another window or tab, any new window that appears on the screen during the interview (a browser, a chat app, an overlay that doesn't take focus), and links that would open a new tab or window (blocked). The applicant is warned at once, and the report lists each incident with its time and the window title or link. Leaving and opening a window seconds later count as one warning |
| Report | Three percentages per applicant: **answer accuracy**, **cheating suspicion** (camera and window signals, plus pasted or AI-generated-looking written answers) and **response style**, with the list of other windows and tabs |
| Dashboard | All applicants ranked, the best ones highlighted, filters, per-applicant detail with answers, code review, warnings timeline, identity photo, CV and form answers, and an accept / shortlist / reject decision |
| Recordings | The camera is recorded during the interview, but the recording is **kept only** when an applicant scores high **and** has a high cheating suspicion, so a person can review it. All other recordings are deleted when the report is ready. Kept recordings expire after 30 days (configurable) |

Cheating suspicion is a signal for a human reviewer, not proof. MockView never rejects anyone automatically.

## Automatic updates

The desktop app updates itself from this repository's GitHub Releases, silently and **without restarting**:

- **Live updates** (almost every release): new pages and a new local API. The app checks every hour, downloads only the parts that changed, checks them against the release's SHA-512 checksums, starts the new version next to the running one and switches over once it answers. Requests already running finish on the old version, so nothing is cut off. The page that is open keeps working; the next page you open comes from the new version. Nothing switches while an interview is open. If a new version doesn't start, the app keeps the current one, and it falls back to the installed version at the next start.
- **Full updates** (only when the app shell itself changes, see `shellApi` in `electron/package.json`): the installer downloads in the background and installs the next time MockView is closed. The app never restarts on its own.

No prompts or notifications. Set `MOCKVIEW_DISABLE_UPDATES=1` to turn both off. Update activity is logged to `update.log` in the app's data folder.

## Screenshots

<table>
  <tr>
    <td><img src="docs/img/wizard-field.png" alt="Choosing one of 64 specializations"><br><sub>Choose from 64 specializations in 11 categories</sub></td>
    <td><img src="docs/img/interviewer.png" alt="Choosing an interviewer and personality"><br><sub>Pick an interviewer and a personality</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/room.png" alt="The interview room"><br><sub>The interview room</sub></td>
    <td><img src="docs/img/settings.png" alt="Settings with the API key steps and model list"><br><sub>Connect your key and pick a model from your own list</sub></td>
  </tr>
</table>

## Specializations

64 fields across 11 categories: Software Development and Engineering, Artificial Intelligence and Machine Learning, Data and Analytics, Cybersecurity, Cloud and Infrastructure, Design and User Experience, Blockchain and Web3, Hardware and Emerging Technologies, Testing and Quality Assurance, Technical Management and Systems, and Specialized Technologies.

## The interviewers

Four interviewer roles, shown by their role only: **Engineering Manager**, **Staff Engineer**, **Technical Recruiter** and **Principal Engineer**. Each can be set to a personality (friendly, professional, strict or senior technical), which changes how questions are asked and how many follow-ups you get, not just how the interviewer looks. The interviewer speaks with a voice installed on your computer, and you can choose a male or female voice in English or Arabic.

## Features

| Area | Details |
|---|---|
| Spoken interview | The interviewer talks; you answer by voice or by typing. Voice answers are recorded in the app and transcribed with your Gemini key |
| Adaptive | Level, difficulty and personality shape the questions; follow-ups target weak answers |
| Tailored | Optional resume (PDF) and job description make the questions specific to you |
| Reports | Score, skills radar, strengths, gaps, roadmap, PDF export |
| Progress | Interview history, score over time and side-by-side comparison |
| Bilingual | English and Arabic interviews |
| Honest demo mode | With no key the app runs a clearly labeled demo with scripted questions. Demo scores are excluded from your progress |
| Private | Your key and data stay on your computer. Audio is never stored |

## Download and install

| Option | How |
|---|---|
| **Windows** | Download [`MockView_installer.exe`](../../releases/latest/download/MockView_installer.exe), double-click it, choose the install folder and wait for the progress bar. A **MockView** icon appears on your desktop and in the Start menu |
| **macOS** | No installer yet. Run from source (see *For developers*) |
| **Linux** | Download `MockView.AppImage` from [Releases](../../releases/latest), make it executable and double-click it |

The installers are **not code-signed**, so Windows may show *Windows protected your PC*. Choose **More info**, then **Run anyway**. MockView has its own window and taskbar icon and does not open in a browser.

### First launch

1. Open **API key & settings** and get a free key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Paste the key and press **Check key & load my models**. MockView lists the models your key can use.
3. Pick a model, press **Test key**, then **Save**.
4. Press **Start New Interview**.

Without a key you can still try the **demo mode**: it uses simulated questions and scores, and says so on screen. Google sets the usage limits for your key, so MockView does not promise unlimited use.

Your data and key are stored in `%APPDATA%\MockView` (Windows), `~/Library/Application Support/MockView` (macOS) or `~/.config/MockView` (Linux). The key is never shown in full again, only its last 4 characters. To start fresh, close the app and delete that folder.

## Privacy

- Your Gemini key is stored only on your computer and is sent only to Google.
- Interview answers go to Google's Gemini API to generate questions and judgments, under your own key and Google's terms.
- For voice answers, a short recording is sent to Google for transcription with your key. MockView does not save the audio.
- Resumes are used only with your consent, and you can delete an interview, a resume or all your data at any time.
- **Company interviews** (hosted server): applicants agree before starting that their camera, the interview window and their answers are monitored, including the titles of other windows that appear on their screen during the interview (windows already open before it starts are never reported). Camera recordings are kept only for applicants flagged for human review and expire automatically; everything else is deleted when the report is ready. Companies can delete an applicant and all of their data at any time.

## Technical notes

- **Desktop shell:** Electron, which starts the local API and the web interface and shows them in a native window.
- **Interface:** Next.js (App Router), TypeScript, Tailwind CSS and Recharts.
- **Local API:** FastAPI, SQLAlchemy and Alembic, packaged with PyInstaller. SQLite is used on your computer.
- **Scoring:** deterministic engine in `backend/app/scoring/engine.py` (version 1.0). The model supplies per-criterion judgments only.
- **AI:** Google Gemini through your own API key. Models are listed from your key, and keys starting with `AQ.` or `AIza` both work.
- **Brand:** Navy `#0B1F3B`, Slate `#376A90`, Soft Blue `#8FB6D9`, Sand `#F4C992`, Cream `#F8F4EC`. Playfair Display and Inter.

## Honest status

Verified by the author: backend tests (SQLite and PostgreSQL), frontend tests, type-check, production build, and a Playwright end-to-end and axe accessibility suite. The company hiring flow (position, CSV import, AI question review, scheduling, invitation, verification, interview room with coding and scenario questions, warnings, report and dashboard) was also run end to end in a browser against a local server in demo mode.

Limits of the hiring features, stated plainly: coding answers are not executed on the server (the AI traces the hidden tests); camera face checks rely on the face detector built into the desktop app's browser engine and fall back to covered-camera checks where it is unavailable; AI-text detection is an estimate; identity is tied to the applicant's e-mail and computer, not to an ID document; new windows are detected on Windows and on Linux with X11 (on Wayland and macOS listing windows would show a permission prompt, so only leaving the interview window is detected there), and a new tab inside a browser window that was already open shows up as leaving the interview, not by its title. E-mail delivery needs an SMTP server, and automatic updates need a GitHub Release built by the release workflow. **Not verified by the author:** real Gemini calls, real microphones and voices, the Linux build, expert review of the question content for all 64 specializations, and legal review of the privacy and terms pages. The logo is an SVG recreation of the brand artwork.

## For developers

### Run from source on your own computer
You need **Python 3.10+**, **Node.js 20+** and **Chrome or Edge**.

- **Mac / Linux:** run `./start.sh` in this folder.
- **Windows:** double-click `start.bat`.

The first run installs and builds everything, then opens http://localhost:3000. Local mode (`LOCAL_MODE=1`, set by the scripts) has no accounts and no usage limits, and only answers requests addressed to localhost.

### Build the desktop installer
Push a tag such as `v1.0.0`, or run **Actions → release → Run workflow**. `.github/workflows/release.yml` builds the Windows and Linux installers with electron-builder on GitHub's free runners. To build locally:

```bash
cd frontend && NEXT_PUBLIC_API_URL=http://localhost:8000 npm run build
cd .. && python desktop/package_web.py desktop/dist
pyinstaller desktop/mockview.spec --distpath desktop/dist
cd electron && npm install && npx electron-builder
```
Icons come from `desktop/assets/make_icons.py` (copy its outputs into `electron/build/`).

To run the desktop shell against the API source without PyInstaller (development only):
```bash
cd electron && MOCKVIEW_SERVER=python MOCKVIEW_SERVER_ARGS='["../desktop/server_main.py"]' \
  MOCKVIEW_WEB=../desktop/dist/web npx electron . --user-data-dir=/tmp/mockview-dev
```
`--user-data-dir` keeps a development run away from your installed app's data. Development runs never register the `mockview://` link handler and never update themselves.

### Hosted mode (Supabase login)
```bash
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
cp .env.example .env && alembic upgrade head && uvicorn app.main:app --reload     # :8000
cd ../frontend && cp .env.example .env.local && npm ci && npm run dev               # :3000
```
Sign-in needs Supabase (below). `./e2e/run.sh` runs the whole app with a mock login if you just want to click through.

### Configure (hosted mode)
1. **Supabase:** create a project; put URL + anon key in `frontend/.env.local`, and the **JWT secret** in `backend/.env` (`SUPABASE_JWT_SECRET`). Optional `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (server only) lets "Delete my account" remove the login too.
2. **AI provider** (`backend/.env`): `LLM_PROVIDER=openai_compatible | anthropic | gemini | demo`, plus `LLM_MODEL`, `LLM_API_KEY` (and `LLM_BASE_URL` for OpenAI-compatible). Gemini keys from Google AI Studio start with `AQ.` (newer) or `AIza` (older); both work. `AQ.` keys are tried on the Gemini API first and on Vertex AI second.
   Check it from your own machine: `cd backend && python -m app.tools.check_llm` (never prints the key).
3. **Database:** `alembic upgrade head` (the Docker image does this on start). Use Postgres in production.
4. **Admin:** in Supabase → Authentication → Users → edit the user's **app_metadata** to `{"role":"admin"}` (not user_metadata, which users can edit). Admins see metadata only, never answers or resumes.
5. **Cost limits:** `DAILY_INTERVIEW_LIMIT` per user (default 3), `GLOBAL_DAILY_INTERVIEW_LIMIT` site-wide (default 300, 0 = off).


### Docker
```bash
docker compose up --build     # db + backend :8000 + frontend :3000
```
`NEXT_PUBLIC_*` values are baked in at build time (compose passes them as build args).


## Tests
```bash
cd backend && pytest -q                                   # SQLite
TEST_DATABASE_URL=postgresql+psycopg://u:p@host/db pytest -q   # PostgreSQL
cd frontend && npx tsc --noEmit && npm test && npm run build
cd electron && npm test                                   # desktop app: links, window watch, proxy, live updates
./e2e/run.sh                                              # needs Chromium: npx playwright install chromium
```


### Company hiring setup
Company interviews run on the **hosted** server (they are switched off in local mode). In addition to the hosted-mode steps above, set in `backend/.env`: `SMTP_*` for invitation e-mails, `PUBLIC_APP_URL` (your web address), and optionally `HIRING_TOKEN_SECRET`, `MOCKVIEW_STORAGE_DIR` (a persistent volume for CVs and recordings) and `RECORDING_RETENTION_DAYS`. Add `http://localhost:3000` to `CORS_ORIGINS` so the desktop app can reach the server. Build the desktop app with `NEXT_PUBLIC_HIRING_API_URL` pointing at that server. See `backend/.env.example`, `frontend/.env.example` and `docs/DEPLOYMENT.md`. For AWS, `deploy/aws/README.md` walks through one Lightsail server with a Route 53 domain and Amazon SES.

### Operations notes
- Run the backend with **one worker**: the write rate limiter is in-memory. Scale out only after moving it to Redis.
- Behind a proxy you control, set `TRUST_PROXY=1`. Set `APP_ENV=production` (hides API docs). Optional `SENTRY_DSN`.
- Scoring is deterministic (`app/scoring/engine.py`, version 1.0); the LLM only supplies per-criterion judgments.
- See `docs/DEPLOYMENT.md`.

## Credits

Created by **Ahmed Elmasry** ([@Ahmed-ssam](https://github.com/Ahmed-ssam)). Fonts: Playfair Display and Inter, under the SIL Open Font License.
