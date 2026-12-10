import hashlib
import hmac
import html
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

from authlib.integrations.flask_client import OAuth
from dotenv import load_dotenv
from flask import Flask, render_template, url_for, request, session, redirect, flash
from werkzeug.security import generate_password_hash

if __package__:
    from .email_service import (
        EmailConfigurationError,
        EmailDeliveryError,
        send_html_email,
    )
    from .schema import DATABASE_PATH, initialize_database
else:
    from email_service import EmailConfigurationError, EmailDeliveryError, send_html_email
    from schema import DATABASE_PATH, initialize_database

app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
load_dotenv(Path(__file__).resolve().parent / ".env")

app.secret_key = os.getenv("FLASK_SECRET_KEY") or secrets.token_hex(32)
OTP_EXPIRY_SECONDS = 10 * 60
OTP_MAX_ATTEMPTS = 5
USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_]{3,30}$")

_initialized_database_paths: set[Path] = set()

oauth = OAuth(app)
oauth.register(
    name="google",
    client_id=os.getenv("GOOGLE_CLIENT_ID"),
    client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={
        "scope": "openid email profile"
    }
)
EVENTS_JSON = Path(__file__).resolve().parent.parent / "data" / "all_events.json"


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def otp_digest(email: str, code: str) -> str:
    key = app.secret_key.encode("utf-8")
    message = f"{email}:{code}".encode("utf-8")
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def send_verification_email(email: str, code: str) -> None:
    safe_code = html.escape(code)
    send_html_email(
        email,
        "Your EventHub verification code",
        (
            "<p>Use this code to verify your EventHub account:</p>"
            f"<p style=\"font-size:24px;font-weight:bold;letter-spacing:4px\">{safe_code}</p>"
            "<p>This code expires in 10 minutes. If you did not request this, "
            "you can ignore this email.</p>"
        ),
    )


def open_database():
    if DATABASE_PATH not in _initialized_database_paths:
        initialize_database(DATABASE_PATH)
        _initialized_database_paths.add(DATABASE_PATH)
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def clear_pending_signup(email: str) -> None:
    with closing(open_database()) as connection:
        with connection:
            connection.execute("DELETE FROM pending_signups WHERE email = ?", (email,))


def load_events():
    with EVENTS_JSON.open(encoding="utf-8") as event_file:
        rows = json.load(event_file)

    events = []
    for row in rows:
        event_date_range = row.get("event_date") or {}
        start_date = event_date_range.get("start", "")
        end_date = event_date_range.get("end", "")
        try:
            event_date = datetime.fromisoformat(start_date).date()
        except (TypeError, ValueError):
            event_date = None
        try:
            event_end_date = datetime.fromisoformat(end_date).date()
        except (TypeError, ValueError):
            event_end_date = None

        mode = (row.get("presence") or "").strip().lower()
        event_types = ["online", "offline"] if mode == "hybrid" else [mode] if mode else []

        if event_date and event_end_date and event_end_date != event_date:
            date_label = f"{event_date.strftime('%b %d')} - {event_end_date.strftime('%b %d, %Y')}"
        elif event_date:
            date_label = event_date.strftime("%b %d, %Y")
        else:
            date_label = "Date not specified"

        events.append({
            "title": row.get("title") or "Untitled event",
            "location": row.get("location") or "Location not specified",
            "event_date": event_date.isoformat() if event_date else "",
            "date_label": date_label,
            "registration_ends": row.get("registration_ends") or "",
            "organizer": row.get("organizer") or "",
            "cost": row.get("cost") or "Not specified",
            "type": event_types,
            "tags": row.get("tags") or [],
            "description": row.get("description") or "",
            "registration_url": row.get("url_to_the_registration") or row.get("event_url") or "",
            "image_url": row.get("image_url") or "",
        })

    return events

# ---------- Real route ----------
@app.route("/")
def home():
    return render_template("general/home.html")

@app.route("/login/google/callback")
def google_callback():
    token = oauth.google.authorize_access_token()

    user = token["userinfo"]

    return "Login successful"


@app.route("/login/google")
def google_login():

    redirect_uri = url_for(
        "google_callback",
        _external=True
    )

    return oauth.google.authorize_redirect(
        redirect_uri
    )

@app.route("/events")
def events():
    return render_template(
        "general/events.html",
        events=load_events(),
        today=date.today().isoformat(),
    )


@app.route("/signin", methods=["GET", "POST"])
def signin():
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password1", "")
        password_confirmation = request.form.get("password2", "")

        if not USERNAME_PATTERN.fullmatch(username):
            flash("Use a username with 3–30 letters, numbers, or underscores.", "error")
            return redirect("/signin")
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            flash("Enter a valid email address.", "error")
            return redirect("/signin")
        if len(password) < 8:
            flash("Your password must be at least 8 characters long.", "error")
            return redirect("/signin")
        if password != password_confirmation:
            flash("Passwords do not match.", "error")
            return redirect("/signin")

        with closing(open_database()) as connection:
            existing_user = connection.execute(
                "SELECT 1 FROM users WHERE email = ? OR username = ?",
                (email, username),
            ).fetchone()
            username_in_pending = connection.execute(
                "SELECT 1 FROM pending_signups WHERE username = ? AND email != ?",
                (username, email),
            ).fetchone()
            if existing_user or username_in_pending:
                flash("That email or username is already in use.", "error")
                return redirect("/signin")

            code = generate_otp()
            expires_at = int(time.time()) + OTP_EXPIRY_SECONDS
            password_hash = generate_password_hash(password)
            with connection:
                connection.execute(
                    """
                    INSERT INTO pending_signups
                        (email, username, password_hash, otp_hash, expires_at, attempts)
                    VALUES (?, ?, ?, ?, ?, 0)
                    ON CONFLICT(email) DO UPDATE SET
                        username = excluded.username,
                        password_hash = excluded.password_hash,
                        otp_hash = excluded.otp_hash,
                        expires_at = excluded.expires_at,
                        attempts = 0
                    """,
                    (email, username, password_hash, otp_digest(email, code), expires_at),
                )

        try:
            send_verification_email(email, code)
        except (EmailConfigurationError, EmailDeliveryError):
            app.logger.exception("Unable to send signup verification email")
            clear_pending_signup(email)
            flash("We couldn't send your verification email. Please try again later.", "error")
            return redirect("/signin")

        session["pending_email"] = email
        return redirect("/verify")
    return render_template("general/signin.html")


@app.route("/verify", methods=["GET", "POST"])
def verify():
    email = session.get("pending_email")
    if not email:
        return redirect("/signin")

    with closing(open_database()) as connection:
        pending = connection.execute(
            "SELECT * FROM pending_signups WHERE email = ?", (email,)
        ).fetchone()
    if pending is None:
        session.pop("pending_email", None)
        flash("Your signup has expired. Please register again.", "error")
        return redirect("/signin")

    if request.method == "POST":
        if int(time.time()) >= pending["expires_at"]:
            flash("Your verification code expired. Request a new one below.", "error")
            return redirect("/verify")

        code = request.form.get("code", "")
        if not hmac.compare_digest(otp_digest(email, code), pending["otp_hash"]):
            attempts = pending["attempts"] + 1
            with closing(open_database()) as connection:
                with connection:
                    if attempts >= OTP_MAX_ATTEMPTS:
                        connection.execute(
                            "DELETE FROM pending_signups WHERE email = ?", (email,)
                        )
                    else:
                        connection.execute(
                            "UPDATE pending_signups SET attempts = ? WHERE email = ?",
                            (attempts, email),
                        )
            if attempts >= OTP_MAX_ATTEMPTS:
                session.pop("pending_email", None)
                flash("Too many incorrect codes. Please register again.", "error")
                return redirect("/signin")
            flash("Invalid verification code. Please try again.", "error")
            return redirect("/verify")

        try:
            with closing(open_database()) as connection:
                with connection:
                    connection.execute(
                        """
                        INSERT INTO users (username, email, password_hash, created_at)
                        VALUES (?, ?, ?, ?)
                        """,
                        (pending["username"], email, pending["password_hash"], int(time.time())),
                    )
                    connection.execute(
                        "DELETE FROM pending_signups WHERE email = ?", (email,)
                    )
        except sqlite3.IntegrityError:
            clear_pending_signup(email)
            session.pop("pending_email", None)
            flash("That email or username is already in use. Please sign in.", "error")
            return redirect("/signin")

        session.clear()
        session["user"] = pending["username"]
        flash("Your email is verified and your account has been created.", "success")
        return redirect("/")
    return render_template("general/verify.html")


@app.route("/resend-code", methods=["POST"])
def resend_code():
    email = session.get("pending_email")
    if not email:
        return redirect("/signin")

    with closing(open_database()) as connection:
        pending = connection.execute(
            "SELECT 1 FROM pending_signups WHERE email = ?", (email,)
        ).fetchone()
    if pending is None:
        session.pop("pending_email", None)
        flash("Your signup has expired. Please register again.", "error")
        return redirect("/signin")

    code = generate_otp()
    try:
        send_verification_email(email, code)
    except (EmailConfigurationError, EmailDeliveryError):
        app.logger.exception("Unable to resend signup verification email")
        flash("We couldn't send a new code. Your current code is still valid.", "error")
        return redirect("/verify")

    with closing(open_database()) as connection:
        with connection:
            connection.execute(
                """
                UPDATE pending_signups
                SET otp_hash = ?, expires_at = ?, attempts = 0
                WHERE email = ?
                """,
                (otp_digest(email, code), int(time.time()) + OTP_EXPIRY_SECONDS, email),
            )
    flash("A new verification code has been sent.", "success")
    return redirect("/verify")


# TODO(backend): add real /profile, /recommended, /upcoming routes


if __name__ == "__main__":
    app.run(debug=True)