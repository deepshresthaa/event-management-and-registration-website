import json
import os
from datetime import date, datetime
from pathlib import Path

from authlib.integrations.flask_client import OAuth
from dotenv import load_dotenv
from flask import Flask, flash, redirect, render_template, request, session, url_for

import db

load_dotenv()

app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
app.secret_key = os.getenv("FLASK_SECRET_KEY")

# Database: create tables on startup, close the connection after each request
db.init_db()
app.teardown_appcontext(db.close_db)

oauth = OAuth(app)
oauth.register(
    name="google",
    client_id=os.getenv("GOOGLE_CLIENT_ID"),
    client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope": "openid email profile"},
)

EVENTS_JSON = Path(__file__).resolve().parent.parent / "data" / "all_events.json"


# ---------- helpers ----------

def current_user():
    """The logged-in user's row as a dict, or None. The session only stores the id."""
    user_id = session.get("user_id")
    if user_id is None:
        return None
    user = db.get_user(user_id)
    if user is None:          # user was deleted from the DB; clear the stale session
        session.pop("user_id", None)
    return user


def log_in(user_id):
    session.clear()
    session["user_id"] = user_id


def after_login_redirect(user_id):
    """New users pick preferences first; returning users go home."""
    return redirect("/" if db.get_preferences(user_id) else "/preferences")


@app.context_processor
def inject_user():
    return {"current_user": current_user()}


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

        # Categories come from the JSON "type" list, e.g. ["workshops", "meetups"]
        raw_categories = row.get("type") or []
        if isinstance(raw_categories, str):
            raw_categories = [raw_categories]
        categories = [str(c).strip().lower() for c in raw_categories]

        # Status comes from the JSON; if it is missing, work it out from the start date
        status = (row.get("status") or "").strip().lower()
        if not status:
            status = "upcoming" if event_date and event_date >= date.today() else "past"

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
            "status": status,
            "categories": categories,
        })

    return events


# ---------- pages ----------

@app.route("/")
def home():
    return redirect(url_for('events'))

@app.route("/recommendation")
def recommendation():
    return render_template("general/recommendation.html")

# TODO(backend): validate, save the event and the uploaded images, then redirect
@app.route("/create-event", methods=["GET", "POST"])
def create_event():
    if request.method == "POST":
        print(request.form.to_dict(flat=False))   # every submitted field (lists included)
        print(request.files)                      # banner and organizer_logo
        flash("Event submitted. (Test mode: nothing was saved.)", "success")
        return redirect("/create-event")
    return render_template("general/create_event.html")

@app.route("/profile")
def profile():
    user = current_user()
    if user is None:
        return redirect("/signin")
    return render_template(
        "general/profile.html",
        user=user,
        preferences=db.get_preferences(user["id"]),
    )


@app.route("/events")
def events():
    return render_template(
        "general/events.html",
        events=load_events(),
        today=date.today().isoformat(),
    )


@app.route("/upcoming")
def upcoming():
    upcoming_events = [e for e in load_events() if e["status"] == "upcoming"]
    upcoming_events.sort(key=lambda e: e["event_date"] or "9999-12-31")  # soonest first
    return render_template(
        "general/upcoming.html",
        events=upcoming_events,
        today=date.today().isoformat(),
    )


# ---------- Google login ----------

@app.route("/login/google")
def google_login():
    redirect_uri = url_for("google_callback", _external=True)
    return oauth.google.authorize_redirect(redirect_uri)


@app.route("/login/google/callback")
def google_callback():
    token = oauth.google.authorize_access_token()
    info = token["userinfo"]

    user_id = db.upsert_google_user(
        google_sub=info["sub"],
        email=info.get("email"),
        name=info.get("name"),
        picture=info.get("picture"),
    )
    log_in(user_id)
    return after_login_redirect(user_id)


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect("/")


# ---------- email signup ----------

# TODO(backend): real signup, see the notes at the top of signin.html
@app.route("/signin", methods=["GET", "POST"])
def signin():
    if request.method == "POST":
        session["pending_email"] = request.form["email"].strip().lower()
        session["pending_username"] = request.form["username"].strip()
        return redirect("/verify")
    return render_template("general/signin.html")


# TODO(backend): generate, email and verify the real 6-digit code (stub accepts 123456)
@app.route("/verify", methods=["GET", "POST"])
def verify():
    if "pending_email" not in session:
        return redirect("/signin")
    if request.method == "POST":
        if request.form["code"] == "123456":
            user_id = db.get_or_create_email_user(
                email=session["pending_email"],
                name=session.get("pending_username"),
            )
            log_in(user_id)   # also clears pending_email / pending_username
            return after_login_redirect(user_id)
        flash("Invalid or expired code. Please try again.", "error")
        return redirect("/verify")
    return render_template("general/verify.html")


# TODO(backend): send a new code by email
@app.route("/resend-code", methods=["POST"])
def resend_code():
    flash("A new code has been sent.", "success")
    return redirect("/verify")


# ---------- preferences ----------

@app.route("/preferences", methods=["GET", "POST"])
def preferences():
    user = current_user()
    if user is None:
        return redirect("/signin")
    if request.method == "POST":
        prefs = {field: request.form.getlist(field) for field in db.PREFERENCE_FIELDS}
        db.save_preferences(user["id"], prefs)
        return redirect("/")      # later: redirect("/recommended")
    return render_template("general/preferences.html", saved=db.get_preferences(user["id"]))



# TODO(backend): validate, store files privately, save with status "pending"
@app.route("/become-organizer", methods=["GET", "POST"])
def become_organizer():
    user = current_user()
    if user is None:
        return redirect("/signin")
    if request.method == "POST":
        print(request.form.to_dict(flat=False))
        print(request.files.to_dict(flat=False))
        flash("Application received (test only, not saved).", "success")
        return redirect("/become-organizer")
    return render_template("general/organizer_apply.html")


if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)