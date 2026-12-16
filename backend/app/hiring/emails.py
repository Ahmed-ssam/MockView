"""Outgoing e-mail: an outbox table plus an SMTP sender.

Messages are inserted in the same transaction as the change that needs them (so a crash can't lose one), then
`flush` sends what is queued. Without SMTP settings nothing is sent and the API tells the company, which can then
deliver invitation codes by hand. One-time codes are scrubbed from the stored message once it has been sent.

Settings (environment): SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASSWORD, SMTP_FROM, SMTP_SECURITY
(starttls | ssl | none), APP_DOWNLOAD_URL, PUBLIC_APP_URL.
"""
from __future__ import annotations

import html
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

from sqlalchemy.orm import Session

from app.db.models import EmailOutbox
from app.hiring.common import now

log = logging.getLogger("mockview.email")
DEFAULT_DOWNLOAD = "https://github.com/Ahmed-ssam/MockView/releases/latest/download/MockView_installer.exe"


def smtp_configured() -> bool:
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_FROM"))


def download_url() -> str:
    return os.getenv("APP_DOWNLOAD_URL") or DEFAULT_DOWNLOAD


def enqueue(db: Session, to: str, subject: str, text: str, html_body: str | None, kind: str,
            invitation_id: str | None = None) -> EmailOutbox:
    row = EmailOutbox(to_email=to, subject=subject[:250], body_text=text, body_html=html_body, kind=kind,
                      invitation_id=invitation_id)
    db.add(row)
    return row


def _send(row: EmailOutbox) -> None:
    msg = EmailMessage()
    msg["Subject"] = row.subject
    msg["From"] = formataddr((os.getenv("SMTP_FROM_NAME", "MockView Interviews"), os.environ["SMTP_FROM"]))
    msg["To"] = row.to_email
    msg["Message-ID"] = make_msgid(domain=os.environ["SMTP_FROM"].split("@")[-1])
    msg.set_content(row.body_text)
    if row.body_html:
        msg.add_alternative(row.body_html, subtype="html")
    host, port = os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "587"))
    security = os.getenv("SMTP_SECURITY", "starttls").lower()
    ctx = ssl.create_default_context()
    if security == "ssl":
        server: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=20, context=ctx)
    else:
        server = smtplib.SMTP(host, port, timeout=20)
    with server:
        if security == "starttls":
            server.starttls(context=ctx)
        if os.getenv("SMTP_USER"):
            server.login(os.environ["SMTP_USER"], os.getenv("SMTP_PASSWORD", ""))
        server.send_message(msg)


def flush(db: Session, limit: int = 200) -> dict:
    """Send queued messages. Safe to call often; returns counts. Never raises for a single bad message."""
    if not smtp_configured():
        return {"sent": 0, "failed": 0, "configured": False}
    sent = failed = 0
    rows = (db.query(EmailOutbox).filter(EmailOutbox.status == "queued", EmailOutbox.attempts < 5)
            .order_by(EmailOutbox.created_at).limit(limit).all())
    for row in rows:
        row.attempts += 1
        try:
            _send(row)
        except (smtplib.SMTPException, OSError) as e:
            row.last_error = f"{type(e).__name__}: {str(e)[:300]}"
            if row.attempts >= 5:
                row.status = "failed"
            failed += 1
            log.warning("email %s to %s failed (%s)", row.id, row.to_email.split("@")[-1], type(e).__name__)
        else:
            row.status, row.sent_at, row.last_error = "sent", now(), None
            if row.kind == "otp":  # the code is only useful for minutes; don't keep it at rest
                row.body_text, row.body_html = "(one-time code removed after sending)", None
            sent += 1
        _sync_invitation(db, row)
        db.commit()
    return {"sent": sent, "failed": failed, "configured": True}


def _sync_invitation(db: Session, row: EmailOutbox) -> None:
    if row.kind != "invitation" or not row.invitation_id:
        return
    from app.db.models import Invitation
    inv = db.get(Invitation, row.invitation_id)
    if inv is None:
        return
    if row.status == "sent":
        inv.email_status, inv.email_sent_at = "sent", row.sent_at
    elif row.status == "failed":
        inv.email_status = "failed"


# ------------------------------------------------------------------ templates
def _wrap_html(title: str, body: str) -> str:
    return (f"<!doctype html><html><body style=\"margin:0;background:#F8F4EC;font-family:Arial,sans-serif;color:#0B1F3B\">"
            f"<div style=\"max-width:560px;margin:0 auto;padding:28px\"><div style=\"font:700 22px Georgia,serif\">Mock"
            f"<span style=\"color:#376A90\">View</span></div><div style=\"background:#fff;border:1px solid #E3DCCB;"
            f"border-radius:12px;padding:24px;margin-top:16px\"><h1 style=\"font:700 20px Georgia,serif;margin:0 0 12px\">"
            f"{html.escape(title)}</h1>{body}</div><p style=\"font-size:12px;color:#5a6b80;margin-top:16px\">You received "
            f"this e-mail because you applied for a position. If this wasn't you, ignore it; nothing happens without the "
            f"code below.</p></div></body></html>")


def invitation_email(*, name: str, company: str, title: str, when_text: str, kinds_text: str, duration_min: int,
                     code: str, join_url: str | None) -> tuple[str, str, str]:
    dl = download_url()
    subject = f"Your interview for {title} at {company}: {when_text}"
    text = (
        f"Hello {name},\n\n{company} invites you to an online interview for the {title} position.\n\n"
        f"When: {when_text}\nInterviews: {kinds_text} (about {duration_min} minutes in total)\n"
        f"Your personal invitation code: {code}\n\n"
        f"Before the interview:\n"
        f"1. Download and install the MockView app: {dl}\n"
        f"2. Open it, choose \"I have an interview invitation\" and enter your code. You can do a practice interview "
        f"first to get used to the format.\n"
        f"3. At the interview time, sit alone in a quiet, well-lit room with your camera and microphone on. "
        f"We will e-mail a one-time code to this address to confirm it is you.\n\n"
        f"The interview is recorded by your camera and monitored for fairness. The code works once, for you only, "
        f"on one computer. Please do not share it.\n" + (f"\nJoin link: {join_url}\n" if join_url else "")
        + f"\nGood luck!\n{company} hiring team, via MockView\n")
    e = html.escape
    body = (f"<p>Hello {e(name)},</p><p><strong>{e(company)}</strong> invites you to an online interview for the "
            f"<strong>{e(title)}</strong> position.</p><table style=\"font-size:14px;margin:12px 0\">"
            f"<tr><td style=\"padding:4px 12px 4px 0;color:#5a6b80\">When</td><td><strong>{e(when_text)}</strong></td></tr>"
            f"<tr><td style=\"padding:4px 12px 4px 0;color:#5a6b80\">Interviews</td><td>{e(kinds_text)}, about {duration_min} minutes</td></tr>"
            f"<tr><td style=\"padding:4px 12px 4px 0;color:#5a6b80\">Your code</td><td style=\"font:700 18px monospace;"
            f"letter-spacing:1px\">{e(code)}</td></tr></table>"
            f"<p><a href=\"{e(dl)}\" style=\"display:inline-block;background:#0B1F3B;color:#F8F4EC;padding:10px 18px;"
            f"border-radius:8px;text-decoration:none\">Download MockView</a></p>"
            f"<ol style=\"font-size:14px;line-height:1.6\"><li>Install the app and open it.</li><li>Choose <em>I have an "
            f"interview invitation</em> and enter your code. You can try a practice interview first.</li><li>At the "
            f"interview time, sit alone in a quiet, well-lit room with your camera and microphone on. We'll e-mail a "
            f"one-time code to confirm it's you.</li></ol><p style=\"font-size:13px;color:#5a6b80\">Your camera records "
            f"the interview and it is monitored for fairness. The code works once, for you only, on one computer.</p>")
    return subject, text, _wrap_html(f"Interview invitation: {title}", body)


def otp_email(*, name: str, company: str, otp: str) -> tuple[str, str, str]:
    subject = f"{otp} is your MockView interview code"
    text = (f"Hello {name},\n\nYour one-time code to start your interview with {company} is: {otp}\n\n"
            "It expires in 10 minutes. If you didn't request it, someone may have your invitation code: reply to the "
            "company that invited you.\n")
    body = (f"<p>Hello {html.escape(name)},</p><p>Your one-time code to start your interview with "
            f"<strong>{html.escape(company)}</strong>:</p><p style=\"font:700 28px monospace;letter-spacing:6px\">{otp}</p>"
            "<p style=\"font-size:13px;color:#5a6b80\">It expires in 10 minutes. If you didn't request it, tell the "
            "company that invited you.</p>")
    return subject, text, _wrap_html("Confirm it's you", body)
