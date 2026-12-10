import os
import json
import subprocess
from datetime import date, datetime
from pathlib import Path

from authlib.integrations.flask_client import OAuth
from dotenv import load_dotenv
from flask import Flask, flash, jsonify, redirect, render_template, request, session, url_for

if __package__:
    from . import db
else:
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
ENGINE_DIR = Path(__file__).resolve().parent.parent / "recommendation_engine" / "01_embedding_to_qdrant"
ENGINE_PYTHON = ENGINE_DIR / ".venv" / "Scripts" / "python.exe"
ENGINE_SCRIPT = ENGINE_DIR / "actual_engine.py"


def normalize_event(row):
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

    raw_categories = row.get("type") or []
    if isinstance(raw_categories, str):
        raw_categories = [raw_categories]
    categories = [str(category).strip().lower() for category in raw_categories]

    today = date.today()
    if event_date and event_end_date:
        if today < event_date:
            status = "upcoming"
        elif today > event_end_date:
            status = "past"
        else:
            status = "ongoing"
    else:
        status = (row.get("status") or "").strip().lower()
        if not status:
            status = "upcoming" if event_date and event_date >= today else "past"

    cost = row.get("cost") or "Not specified"
    cost_category = "free" if str(cost).strip().lower().startswith("free") else "paid"

    return {
        "title": row.get("title") or "Untitled event",
        "location": row.get("location") or "Location not specified",
        "event_date": event_date.isoformat() if event_date else "",
        "event_end_date": event_end_date.isoformat() if event_end_date else "",
        "date_label": date_label,
        "registration_ends": row.get("registration_ends") or "",
        "organizer": row.get("organizer") or "",
        "cost": cost,
        "cost_category": cost_category,
        "type": event_types,
        "presence": "onsite" if mode == "offline" else "remote" if mode == "online" else mode,
        "tags": row.get("tags") or [],
        "description": row.get("description") or "",
        "registration_url": row.get("url_to_the_registration") or row.get("event_url") or "",
        "image_url": row.get("image_url") or "",
        "status": status,
        "categories": categories,
    }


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
    return [normalize_event(row) for row in rows]

def find_relevant_events(query, top_k=3):
    completed = subprocess.run(
        [
            str(ENGINE_PYTHON),
            str(ENGINE_SCRIPT),
            "--query",
            query,
            "--top-k",
            str(top_k),
        ],
        cwd=ENGINE_DIR,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=180,
    )
    return json.loads(completed.stdout)


def event_page_args(status=None):
    status = status or request.args.get("status")
    query = request.args.get("q", "")
    mode = request.args.get("mode")
    category = request.args.get("category")
    presence = request.args.get("presence")
    cost = request.args.get("cost")
    offset = max(0, request.args.get("offset", default=0, type=int))
    events, total = db.list_events(
        limit=6,
        offset=offset,
        status=status,
        query=query,
        mode=mode,
        category=category,
        presence=presence,
        cost=cost,
    )
    return events, total, offset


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
    event_rows, total, _ = event_page_args()
    return render_template(
        "general/events.html",
        events=event_rows,
        total_events=total,
    )


@app.route("/events/search", methods=["POST"])
def event_search():
    payload = request.get_json(silent=True)
    if request.is_json:
        if not isinstance(payload, dict):
            return jsonify({"error": "Search request must be a JSON object."}), 400
        query = str(payload.get("query", "")).strip()
    else:
        query = request.form.get("query", "").strip()

    if not query:
        if request.is_json:
            return jsonify({"error": "Enter a query describing the events you want."}), 400
        return redirect("/events")

    try:
        matches = find_relevant_events(query, top_k=3)
    except subprocess.CalledProcessError as error:
        app.logger.error("Event search engine failed: %s", error.stderr)
        if request.is_json:
            return jsonify({"error": "Event search is temporarily unavailable."}), 500
        raise
    except (json.JSONDecodeError, subprocess.TimeoutExpired, OSError) as error:
        app.logger.error("Event search failed: %s", error)
        if request.is_json:
            return jsonify({"error": "Event search is temporarily unavailable."}), 500
        raise

    semantic_events = [
        {
            "event": normalize_event(match["event"]),
            "score": match["score"],
        }
        for match in matches
    ]

    if request.is_json:
        return jsonify({
            "query": query,
            "events": semantic_events,
        })

    relevant_events = [normalize_event(match["event"]) for match in matches]

    return render_template(
        "general/events.html",
        events=relevant_events,
        total_events=len(relevant_events),
        today=date.today().isoformat(),
        search_query=query,
        semantic_search=True,
    )

@app.route("/upcoming")
def upcoming():
    upcoming_events, total, _ = event_page_args(status="upcoming")
    return render_template(
        "general/upcoming.html",
        events=upcoming_events,
        total_events=total,
    )


@app.route("/api/events")
def events_api():
    events, total, offset = event_page_args()
    return jsonify({
        "html": render_template("general/components/event_cards.html", events=events),
        "total": total,
        "next_offset": offset + len(events),
        "has_more": offset + len(events) < total,
    })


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
