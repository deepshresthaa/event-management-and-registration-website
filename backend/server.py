from flask import Flask, render_template, url_for, request, session, redirect, flash
from authlib.integrations.flask_client import OAuth
import os
from dotenv import load_dotenv

import json
import os
from datetime import date, datetime
from pathlib import Path

from flask import Flask, render_template, request, session, redirect, flash

app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
load_dotenv()

app.secret_key = os.getenv("FLASK_SECRET_KEY")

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

# ---------- Real route ----------
@app.route("/")
def home():
    return render_template("general/home.html")


@app.route("/login/google/callback")
def google_callback():
    token = oauth.google.authorize_access_token()
    user = token["userinfo"]

    session["user"] = {
        "id": user["sub"],
        "name": user.get("name"),
        "email": user.get("email"),
        "picture": user.get("picture")
    }

    return redirect("/preferences")



@app.route("/login/google")
def google_login():

    redirect_uri = url_for(
        "google_callback",
        _external=True
    )

    return oauth.google.authorize_redirect(
        redirect_uri
    )



@app.context_processor
def inject_user():
    return {
        "current_user": session.get("user")
    }

@app.route("/profile")
def profile():
    return render_template(
        "general/profile.html",)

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


# ---------- TEMPORARY STUBS (frontend testing only) ----------
# ===== TEMPORARY FRONTEND STUBS: backend, replace each with the real logic =====

# TODO(backend): real signup, see the notes at the top of signin.html
@app.route("/signin", methods=["GET", "POST"])
def signin():
    if request.method == "POST":
        session["pending_email"] = request.form["email"]
        session["pending_username"] = request.form["username"]
        return redirect("/verify")
    return render_template("general/signin.html")

# TODO(backend): generate, email and verify the real 6-digit code (stub accepts 123456)
@app.route("/verify", methods=["GET", "POST"])
def verify():
    if "pending_email" not in session:
        return redirect("/signin")
    if request.method == "POST":
        if request.form["code"] == "123456":
            session["user"] = session.pop("pending_username")
            session.pop("pending_email")
            return redirect("/")
        flash("Invalid or expired code. Please try again.", "error")
        return redirect("/verify")
    return render_template("general/verify.html")

# TODO(backend): send a new code by email
@app.route("/resend-code", methods=["POST"])
def resend_code():
    flash("A new code has been sent.", "success")
    return redirect("/verify")


# TODO(backend): add real /profile, /recommended, /upcoming routes

# TODO(backend): save these lists to the database against the logged-in user
@app.route("/preferences", methods=["GET", "POST"])
def preferences():
    if "user" not in session:
        return redirect("/signin")
    if request.method == "POST":
        session["preferences"] = {
            "interests": request.form.getlist("interests"),
            "skills": request.form.getlist("skills"),
            "goals": request.form.getlist("goals"),
            "event_categories": request.form.getlist("event_categories"),
            "participation_mode": request.form.getlist("participation_mode"),
        }
        return redirect("/")      # later: redirect("/recommended")
    return render_template("general/preferences.html", saved=session.get("preferences", {}))

if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)