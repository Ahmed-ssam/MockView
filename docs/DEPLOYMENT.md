# Deployment checklist

**On AWS:** `deploy/aws/README.md` sets up the whole company workspace on one Lightsail server (Route 53 domain, SES e-mail, automatic HTTPS, backups). The checklist below is the general version.

1. **Supabase**: create project → copy URL, anon key, JWT secret. Set Site URL and redirect URLs to your frontend origin.
2. **Backend** (any container host: Render, Fly, Railway, Cloud Run): build `backend/Dockerfile`; set `DATABASE_URL` (Postgres), `CORS_ORIGINS` (exact frontend origin), `SUPABASE_JWT_SECRET`, `APP_ENV=production`, `TRUST_PROXY=1` if behind a proxy, LLM variables. **One instance/worker.** Health: `/health`, readiness: `/health/ready`.
3. **Frontend** (Vercel or container): set `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_CONTACT_EMAIL` **at build time**. The CSP in `next.config.mjs` only allows the API and Supabase origins — update if you add others.
4. **HTTPS is required** for microphone access (except localhost).
5. **Admin**: set `app_metadata.role = "admin"` on your user in Supabase.
6. **Smoke test**: `python -m app.tools.check_llm`, sign up, run one interview end to end, open the report, download the PDF.
7. **Before public launch**: have counsel review `/privacy` and `/terms`; fill in the contact email; have domain experts spot-check the question bank; rotate any API key that was ever pasted into chat or committed; set provider budget alerts.
8. **Backups**: enable Postgres backups; deleted-user data is hard-deleted, only anonymous `usage_events` counters persist.

## Company hiring interviews

Company interviews run only on the hosted server (local mode returns 404 for them).

1. **E-mail**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (and optionally `SMTP_FROM_NAME`). Without them, invitations are marked "manual" and the company copies the codes. Never set `HIRING_DEV_SHOW_OTP` in production.
2. **Links in e-mails**: `PUBLIC_APP_URL` (your web origin, used for `/join?code=…`) and `APP_DOWNLOAD_URL` (defaults to the latest Windows installer on GitHub Releases).
3. **Storage**: CVs, identity photos and retained recordings are written under `MOCKVIEW_STORAGE_DIR` (default `<MOCKVIEW_DATA_DIR>/storage`). Mount a **persistent volume** there and include it in backups. `RECORDING_RETENTION_DAYS` (default 30) controls how long a recording flagged for review is kept.
4. **Applicant tokens**: optionally set `HIRING_TOKEN_SECRET`; otherwise a key derived from `SUPABASE_JWT_SECRET` is used.
5. **CORS**: applicants use the desktop app, whose pages are served from `http://localhost:3000`. Add that origin to `CORS_ORIGINS` next to your web origin.
6. **Migrations**: `alembic upgrade head` (revision `0007`, `migrations/versions/0007_hiring_platform.py`) adds the organization, position, applicant, invitation, proctoring and recording tables and keeps existing practice data. `alembic downgrade 0006` reverses it.
7. **Smoke test**: create a company account, a position, import a CSV, schedule yourself a few minutes ahead, send the invitation, join from the desktop app, finish both interviews, and check the dashboard and applicant report.

## Desktop releases and silent updates

1. Optional repository **variables** (Settings → Secrets and variables → Actions → Variables) used when building the desktop app: `HIRING_API_URL` (your hosted API, for company interviews) and `WEB_URL` (your website, linked for company workspaces).
2. Push a tag such as `v1.2.0`. The release workflow sets the app version from the tag, builds the installers and attaches to the GitHub Release:
   - `live-win32-x64.json`, `live-linux-x64.json` and the `live-web-*.tar.gz` / `live-server-*.tar.gz` archives: **live updates**, applied while the app runs, with no restart;
   - `latest.yml` / `latest-linux.yml` and the `.blockmap` files: **full updates** through the installer, installed when the app is closed.
3. Installed apps check every hour, download only the parts whose source changed (pages, local API or both), verify them, and switch to them in the background when no interview is open. Open pages pick up the new version on the next page change. **Always publish a higher version number** than the last release, and keep the release public, or installed apps cannot see it.
4. **When you change `electron/main.js` or `electron/preload.js`** in a way the pages or the API rely on, raise `shellApi` in `electron/package.json`. Apps with an older shell then skip the live update and get that release through the full installer when they are next closed.
5. To roll back a bad release, publish a new tag with the previous code and a higher version number (updates never go to a lower version). A live version that fails to start is never tried again; the app keeps the version it had.
6. Apps installed from releases before live updates existed (v1.0.0) install the next release by hand once.
