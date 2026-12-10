import os
import smtplib
from email.mime.text import MIMEText

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))


class EmailConfigurationError(RuntimeError):
    pass


class EmailDeliveryError(RuntimeError):
    pass


def send_html_email(to: str | list[str], subject: str, html: str) -> None:
    email = os.environ.get("SMTP_EMAIL", "")
    app_password = os.environ.get("SMTP_APP_PASSWORD", "")
    if not email or not app_password:
        raise EmailConfigurationError(
            "SMTP_EMAIL and SMTP_APP_PASSWORD must be set in backend/.env."
        )

    recipients = [to] if isinstance(to, str) else to
    try:
        with smtplib.SMTP("smtp.gmail.com", 587, timeout=30) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(email, app_password)
            for recipient in recipients:
                message = MIMEText(html, "html", "utf-8")
                message["Subject"] = subject
                message["From"] = email
                message["To"] = recipient
                server.send_message(message)
    except (OSError, smtplib.SMTPException) as error:
        raise EmailDeliveryError("The verification email could not be sent.") from error
