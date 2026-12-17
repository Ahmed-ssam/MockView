# MockView on AWS

The company workspace (website and MockView server) on one **Amazon Lightsail** server, a domain from
**Route 53**, e-mail through **Amazon SES** and sign-in through **Supabase** (free). Applicants keep using the
desktop app, which talks to this server.

```
                      Route 53 (your domain)
                               |
  company staff (browser) --> https://DOMAIN ------\
                                                    >-- Lightsail server: Caddy (HTTPS) -> website, MockView server, PostgreSQL
  applicants (desktop app) --> https://api.DOMAIN --/                                       |
                                                                  Amazon SES (e-mail) <-----+-----> Gemini (AI), Supabase (sign-in)
```

## What it costs (approximate, check the prices AWS shows)

| Item | Price |
|---|---|
| Lightsail server, 4 GB RAM, 2 vCPU, 80 GB disk | about $24 / month |
| Static IP | free while attached to the server |
| Automatic snapshots (daily backup of the disk) | about $0.05 per GB per month |
| Route 53 domain | about $15 / year for .com (other endings differ) |
| Route 53 hosted zone | $0.50 / month |
| Amazon SES | $0.10 per 1,000 e-mails |
| Supabase | free plan |
| Gemini | depends on your Google plan |

Use **one region** for Lightsail and SES. This guide uses **Frankfurt (eu-central-1)**, close to Egypt and the
Middle East. If you pick another, set `AWS_REGION` to match.

## 1. Domain (Route 53)

1. AWS console -> **Route 53** -> **Registered domains** -> **Register domains**. Search, pick a name, check out.
2. Open the e-mail AWS sends to the registrant address and **confirm it within 15 days**, or the domain is suspended.
3. Route 53 creates a **hosted zone** for the domain. DNS records go there (step 3).

## 2. Server (Lightsail)

1. **Lightsail** -> **Create instance**: region **Frankfurt**, **Linux/Unix** -> **OS Only** -> **Ubuntu 24.04 LTS**,
   plan **4 GB**, name `mockview`.
2. **Networking** tab: **Create static IP** and attach it to `mockview`. Note the IP address.
3. Same tab, **IPv4 firewall**: add **HTTPS (TCP 443)**. Keep HTTP (80) for certificates. For SSH (22), you can choose
   **Restrict to Lightsail browser SSH**.
4. **Snapshots** tab: turn on **Automatic snapshots**.

## 3. DNS records (Route 53 -> Hosted zones -> your domain -> Create record)

| Record name | Type | Value |
|---|---|---|
| *(empty)* | A | the static IP |
| `www` | A | the static IP |
| `api` | A | the static IP |
| `_dmarc` | TXT | `"v=DMARC1; p=none;"` |

## 4. E-mail (Amazon SES, region Frankfurt)

1. **SES** -> **Identities** -> **Create identity** -> **Domain** -> your domain. Keep **Easy DKIM**. Because the domain
   is in Route 53 in the same account, SES offers **Publish DNS records to Route 53**: keep it on. The domain shows
   **Verified** after a few minutes.
2. **Account dashboard** -> **Request production access**. New accounts can only send to addresses they verified
   themselves until AWS approves this. Describe the use honestly: transactional e-mail only (interview invitations
   and one-time sign-in codes to applicants of a company), no marketing. AWS usually answers within a day.
3. **SMTP settings** -> **Create SMTP credentials**. Copy the SMTP user name and password; the password is shown once.

## 5. Sign-in (Supabase)

1. Create a project at supabase.com (region **Central EU (Frankfurt)**).
2. **Authentication -> URL Configuration**: Site URL `https://DOMAIN`, Redirect URLs `https://DOMAIN/**`.
3. **Authentication -> Emails -> SMTP Settings**: turn on custom SMTP. Host `email-smtp.eu-central-1.amazonaws.com`,
   port `587`, the SES SMTP user name and password, sender `interviews@DOMAIN`. Supabase's own mail service only
   sends to your project team, so company sign-ups need this.
4. Note the **project URL** and the **anon** key (Project Settings -> API Keys -> Legacy API keys), or the
   **publishable** key.

## 6. Install MockView on the server

Lightsail -> `mockview` -> **Connect using SSH**. In that window:

```bash
sudo git clone --branch feature/aws-deployment https://github.com/Ahmed-ssam/MockView.git /opt/mockview
sudo bash /opt/mockview/deploy/aws/setup.sh
sudo nano /opt/mockview/deploy/aws/.env
```

In the editor, fill in `DOMAIN`, `CONTACT_EMAIL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `LLM_API_KEY` and the SES
values (`SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`). Save with **Ctrl+O**, **Enter**, then **Ctrl+X**. The database
password and the applicant-token secret are already generated; leave them. The file is readable by root only.

```bash
sudo /opt/mockview/deploy/aws/deploy.sh
```

The first build takes about 10 minutes. It ends with `MockView is up: https://DOMAIN`.

## 7. Connect the desktop app

1. GitHub -> repository **Settings** -> **Secrets and variables** -> **Actions** -> **Variables**:
   `HIRING_API_URL` = `https://api.DOMAIN`, `WEB_URL` = `https://DOMAIN`.
2. Publish a new release (a higher tag, such as `v1.1.1`). Installed copies of 1.1.0 or later update themselves; the
   company workspace page in the app then opens your website, and invitations work.

## 8. Check it end to end

Create a company account on `https://DOMAIN`, a position, import a small CSV with your own e-mail, schedule yourself
a few minutes ahead, send the invitation, join from the desktop app with the code and the e-mailed one-time code,
finish the interview, and open the report on the dashboard.

## Running it

| Task | Command (in Lightsail's SSH window) |
|---|---|
| Update to a release | `sudo /opt/mockview/deploy/aws/deploy.sh v1.1.1` |
| Restart after editing `.env` | `sudo /opt/mockview/deploy/aws/deploy.sh` |
| See what's running | `sudo docker compose -f /opt/mockview/deploy/aws/docker-compose.yml ps` |
| Logs | `sudo docker compose -f /opt/mockview/deploy/aws/docker-compose.yml logs --tail 100 backend` |
| Database backups | daily at 03:15 in `/var/backups/mockview`, kept 14 days (restore command in `backup.sh`) |

**Security.** Only ports 80 and 443 (and SSH) are open; the database and the MockView server are reachable only
through Caddy, which serves HTTPS with HSTS. Secrets live in `.env` (root only), never in the repository. Ubuntu
installs security updates by itself. Rotate a key in `.env` and run `deploy.sh` again if it was ever exposed.
