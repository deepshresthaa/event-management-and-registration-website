import os
import smtplib
from email.mime.text import MIMEText
from pathlib import Path
from typing import List, Union

from dotenv import load_dotenv


def send_html_email(to: Union[str, List[str]], subject: str, html: str) -> None:
    """Send an HTML email through the configured Gmail SMTP account."""
    load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env")
    email = os.environ.get("SMTP_EMAIL", "").strip()
    app_password = (
        os.environ.get("SMTP_APP_PASSWORD")
    ).replace(" ", "").strip()
    if not email:
        raise RuntimeError("SMTP_EMAIL must be set to the Gmail address used to send mail.")
    if not app_password:
        raise RuntimeError("SMTP_APP_PASSWORD must be set to the Gmail app password.")

    recipients = [to] if isinstance(to, str) else to
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=20) as server:
        server.starttls()
        server.login(email, app_password)
        for recipient in recipients:
            message = MIMEText(html, "html", "utf-8")
            message["Subject"] = subject
            message["From"] = email
            message["To"] = recipient
            server.send_message(message)
