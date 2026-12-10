import json
import os
import subprocess
import re
import uuid
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlsplit

from authlib.integrations.flask_client import OAuth
from dotenv import load_dotenv
from flask import Flask, abort, flash, jsonify, redirect, render_template, request, session, url_for
from werkzeug.utils import secure_filename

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

EVENT_UPLOAD_DIR = Path(__file__).resolve().parent.parent / "frontend" / "static" / "uploads" / "events"
EVENT_IMAGE_LIMITS = {"banner": 5 * 1024 * 1024, "organizer_logo": 2 * 1024 * 1024}
EVENT_IMAGE_SIGNATURES = {
    ".png": lambda content: content.startswith(b"\x89PNG\r\n\x1a\n"),
    ".jpg": lambda content: content.startswith(b"\xff\xd8\xff"),
    ".jpeg": lambda content: content.startswith(b"\xff\xd8\xff"),
    ".webp": lambda content: content.startswith(b"RIFF") and content[8:12] == b"WEBP",
}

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


def _valid_http_url(value):
    if not value:
        return True
    try:
        parsed = urlsplit(value)
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except ValueError:
        return False


def _image_upload(field, required, errors):
    upload = request.files.get(field)
    if upload is None or not upload.filename:
        if required:
            errors.append("Please upload an event banner.")
        return None

    safe_name = secure_filename(upload.filename)
    extension = Path(safe_name).suffix.lower()
    signature_check = EVENT_IMAGE_SIGNATURES.get(extension)
    if not signature_check:
        errors.append(f"{field.replace('_', ' ').title()} must be PNG, JPG, or WebP.")
        return None

    limit = EVENT_IMAGE_LIMITS[field]
    content = upload.stream.read(limit + 1)
    upload.stream.seek(0)
    if len(content) > limit:
        errors.append(f"{field.replace('_', ' ').title()} exceeds the upload size limit.")
        return None
    if not signature_check(content):
        errors.append(f"{field.replace('_', ' ').title()} is not a valid image file.")
        return None
    return upload, extension


def _collect_event_submission():
    form = request.form
    errors = []
    text_fields = [
        "title", "tagline", "description", "start_date", "end_date", "start_time",
        "end_time", "registration_deadline", "participation_mode", "venue_name",
        "venue_address", "city", "venue_latitude", "venue_longitude", "online_platform", "online_link",
        "pricing_type", "currency", "payment_instructions", "addons_description",
        "registration_url", "certificate", "meals_accommodation", "outcomes_other",
        "organizer_name", "organizer_type", "organizer_description", "official_email",
        "contact_number", "website", "facebook", "instagram", "linkedin", "twitter",
        "youtube", "discord", "other_link", "important_notes", "eligibility",
        "bring_items", "prerequisites", "rules", "refund_policy", "experience_level",
    ]
    event = {name: form.get(name, "").strip() or None for name in text_fields}
    repeated_fields = [
        "categories", "tags", "topics", "topics_other", "skills", "skills_other",
        "audience", "outcomes",
    ]
    repeated = {name: form.getlist(name) for name in repeated_fields}

    for name in (
        "title", "tagline", "description", "start_date", "end_date", "start_time",
        "end_time", "registration_deadline", "participation_mode",
        "pricing_type", "registration_url", "certificate", "organizer_name",
        "organizer_type", "organizer_description", "official_email", "experience_level",
    ):
        if not event.get(name):
            errors.append(f"{name.replace('_', ' ').capitalize()} is required.")

    for name in ("categories", "tags", "topics", "skills", "audience", "outcomes"):
        repeated[name] = [item.strip() for item in repeated[name] if item.strip()]
        if not repeated[name]:
            errors.append(f"Choose at least one {name.replace('_', ' ')} option.")
    for name in ("topics_other", "skills_other"):
        repeated[name] = [item.strip() for item in repeated[name] if item.strip()]
        if len(repeated[name]) > 10 or any(len(value) > 30 for value in repeated[name]):
            errors.append(f"{name.replace('_', ' ').capitalize()} can contain up to 10 items of 30 characters each.")
    if len(repeated["tags"]) > 10 or any(len(value) > 30 for value in repeated["tags"]):
        errors.append("Tags can contain up to 10 items of 30 characters each.")
    if event.get("title") and len(event["title"]) > 120:
        errors.append("Event title must be 120 characters or fewer.")
    if event.get("tagline") and len(event["tagline"]) > 140:
        errors.append("Event tagline must be 140 characters or fewer.")

    valid_choices = {
        "categories": {"workshops", "hackathons", "seminars", "meetups", "community"},
        "participation_mode": {"online", "offline", "hybrid"},
        "pricing_type": {"free", "paid", "free-with-addons"},
        "certificate": {"yes", "no"},
        "meals_accommodation": {"yes", "no", "partial"},
        "organizer_type": {"college", "club", "company", "ngo", "individual"},
        "experience_level": {"beginner", "intermediate", "advanced", "all-levels", "not-applicable"},
        "topics": {"ai-ml", "web-app-dev", "cybersecurity-networking", "data-science-analytics", "entrepreneurship-business"},
        "skills": {"programming", "ai-ml-cv", "data-science", "ui-ux-design", "communication-leadership"},
        "audience": {"school-students", "undergraduate", "graduate-researchers", "professionals", "everyone"},
        "outcomes": {"learn-skills", "hands-on", "portfolio", "networking", "career"},
    }
    for name, choices in valid_choices.items():
        values = repeated[name] if name in repeated else [event.get(name)]
        if any(value and value not in choices for value in values):
            errors.append(f"Invalid value for {name.replace('_', ' ')}.")

    mode = event.get("participation_mode")
    if mode in ("offline", "hybrid"):
        for name in ("venue_name", "venue_address", "city"):
            if not event.get(name):
                errors.append(f"{name.replace('_', ' ').capitalize()} is required for in-person events.")
        for name, lower, upper in (("venue_latitude", -90, 90), ("venue_longitude", -180, 180)):
            raw_coordinate = event.get(name)
            try:
                coordinate = Decimal(raw_coordinate) if raw_coordinate else None
                if coordinate is None or not coordinate.is_finite() or coordinate < lower or coordinate > upper:
                    raise InvalidOperation
                event[name] = float(coordinate)
            except (InvalidOperation, ValueError):
                event[name] = None
                errors.append(f"Select a valid venue {name.replace('venue_', '')} on the map.")
    else:
        event["venue_latitude"] = None
        event["venue_longitude"] = None
    if mode in ("online", "hybrid"):
        if not event.get("online_platform"):
            errors.append("Choose an online meeting platform.")
        if not _valid_http_url(event.get("online_link")):
            errors.append("Enter a valid online meeting URL.")
        elif not event.get("online_link"):
            errors.append("An online meeting URL is required for online events.")
    if event.get("online_platform") and event["online_platform"] not in {"zoom", "google-meet", "microsoft-teams", "other"}:
        errors.append("Invalid online meeting platform.")

    if event.get("pricing_type") == "paid":
        if event.get("currency") not in {"NPR", "USD", "INR", "EUR", "GBP"}:
            errors.append("Choose a valid ticket currency.")
        if not event.get("payment_instructions"):
            errors.append("Payment instructions are required for paid events.")

    for name in ("registration_url", "online_link", "website", "facebook", "instagram", "linkedin", "twitter", "youtube", "discord", "other_link"):
        if not _valid_http_url(event.get(name)):
            errors.append(f"Enter a valid URL for {name.replace('_', ' ')}.")
    if event.get("official_email") and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", event["official_email"]):
        errors.append("Enter a valid official email address.")

    parsed_dates = {}
    for name in ("start_date", "end_date"):
        try:
            parsed_dates[name] = date.fromisoformat(event[name])
        except (TypeError, ValueError):
            parsed_dates[name] = None
            errors.append(f"Enter a valid {name.replace('_', ' ')}.")
    parsed_times = {}
    for name in ("start_time", "end_time"):
        try:
            parsed_times[name] = time.fromisoformat(event[name])
        except (TypeError, ValueError):
            parsed_times[name] = None
            errors.append(f"Enter a valid {name.replace('_', ' ')}.")
    try:
        deadline = datetime.fromisoformat(event["registration_deadline"])
    except (TypeError, ValueError):
        deadline = None
        errors.append("Enter a valid registration deadline.")
    if parsed_dates.get("start_date") and parsed_dates.get("end_date"):
        if parsed_dates["end_date"] < parsed_dates["start_date"]:
            errors.append("The event end date cannot be before its start date.")
        if parsed_dates["start_date"] < date.today():
            errors.append("The event start date must be today or later.")
        if (parsed_dates["start_date"] == parsed_dates["end_date"] and
                parsed_times.get("start_time") and parsed_times.get("end_time") and
                parsed_times["end_time"] <= parsed_times["start_time"]):
            errors.append("The end time must be later than the start time on the same day.")
        if (deadline and parsed_times.get("start_time") and
                deadline > datetime.combine(parsed_dates["start_date"], parsed_times["start_time"])):
            errors.append("Registration must close before the event starts.")

    for name in ("regular_price", "early_bird_price"):
        raw = form.get(name, "").strip()
        try:
            value = Decimal(raw) if raw else None
            if value is not None and (not value.is_finite() or value < 0):
                raise InvalidOperation
            event[name] = float(value) if value is not None else None
        except (InvalidOperation, ValueError):
            event[name] = None
            errors.append(f"{name.replace('_', ' ').capitalize()} must be a valid non-negative number.")
    if event.get("pricing_type") == "paid" and event.get("regular_price") is None:
        errors.append("A regular ticket price is required for paid events.")
    if (event.get("early_bird_price") is not None and event.get("regular_price") is not None and
            event["early_bird_price"] > event["regular_price"]):
        errors.append("The early-bird price cannot exceed the regular price.")

    raw_capacity = form.get("max_capacity", "").strip()
    try:
        event["max_capacity"] = int(raw_capacity) if raw_capacity else None
        if event["max_capacity"] is not None and event["max_capacity"] < 1:
            raise ValueError
    except ValueError:
        event["max_capacity"] = None
        errors.append("Maximum capacity must be a positive whole number.")

    questions = form.getlist("faq_question")
    answers = form.getlist("faq_answer")
    if len(questions) > 15:
        errors.append("You can add at most 15 FAQ entries.")
    if len(questions) != len(answers):
        errors.append("FAQ questions and answers do not match.")
    faq_pairs = []
    for question, answer in zip(questions, answers):
        question, answer = question.strip(), answer.strip()
        if question and not answer:
            errors.append("Each FAQ question needs an answer.")
        elif answer and not question:
            errors.append("Each FAQ answer needs a question.")
        elif question and answer:
            faq_pairs.append((question, answer))

    uploads = {
        "banner": _image_upload("banner", required=True, errors=errors),
        "organizer_logo": _image_upload("organizer_logo", required=False, errors=errors),
    }
    return event, repeated, faq_pairs, uploads, errors


# ---------- pages ----------

@app.route("/")
def home():
    return redirect(url_for('events'))

@app.route("/recommendation")
def recommendation():
    return render_template("general/recommendation.html")

@app.route("/create-event", methods=["GET", "POST"])
def create_event():
    if request.method == "POST":
        event, repeated, faq_pairs, uploads, errors = _collect_event_submission()
        if errors:
            for error in errors:
                flash(error, "error")
            return redirect("/create-event")

        saved_files = []
        try:
            EVENT_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
            for field, file_info in uploads.items():
                if not file_info:
                    continue
                upload, extension = file_info
                filename = f"{uuid.uuid4().hex}{extension}"
                destination = EVENT_UPLOAD_DIR / filename
                upload.save(destination)
                saved_files.append(destination)
                relative_path = (Path("uploads") / "events" / filename).as_posix()
                event[field] = relative_path
                if field == "banner":
                    event["image_url"] = url_for("static", filename=relative_path)

            for name, values in repeated.items():
                event[name] = json.dumps(values, ensure_ascii=False)
            event["faq_question"] = json.dumps([question for question, _ in faq_pairs], ensure_ascii=False)
            event["faq_answer"] = json.dumps([answer for _, answer in faq_pairs], ensure_ascii=False)

            mode = event["participation_mode"]
            if mode == "online":
                event_location = "Online"
            else:
                event_location = ", ".join(
                    value for value in (
                        event.get("venue_name") or event.get("venue_address"),
                        event.get("city"),
                    ) if value
                )
            event.update({
                "location": event_location or "Location not specified",
                "event_start_date": event["start_date"],
                "event_end_date": event["end_date"],
                "registration_ends": event["registration_deadline"],
                "organizer": event["organizer_name"],
                "cost": (
                    f"{event['currency']} {event['regular_price']:.2f}"
                    if event["pricing_type"] == "paid" else "Free"
                ),
                "is_onsite": int(mode in ("offline", "hybrid")),
                "presence": mode,
                "tags": event["tags"],
                "type": event["categories"],
                "url_to_the_registration": event["registration_url"],
                "event_url": None,
                "status": "upcoming",
                "hide_link_until_confirmed": int(request.form.get("hide_link_until_confirmed") == "1"),
            })
            event_id = db.insert_event(event)
        except Exception:
            db.get_db().rollback()
            for path in saved_files:
                path.unlink(missing_ok=True)
            app.logger.exception("Failed to save event submission")
            flash("We couldn't save the event. Please try again.", "error")
            return redirect("/create-event")

        flash(f"Event submitted successfully (ID {event_id}).", "success")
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


def _safe_event_url(value):
    if not value:
        return None
    try:
        parsed = urlsplit(value)
        return value if parsed.scheme in ("http", "https") and parsed.netloc else None
    except ValueError:
        return None


def _display_event_date(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(value).strftime("%b %d, %Y")
    except (TypeError, ValueError):
        return value


def _display_event_datetime(value):
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
        return parsed.strftime("%b %d, %Y at %I:%M %p") if "T" in value else parsed.strftime("%b %d, %Y")
    except (TypeError, ValueError):
        return value


def _event_asset_url(value):
    if not value:
        return None
    safe_url = _safe_event_url(value)
    if safe_url:
        return safe_url
    if value.startswith("/static/"):
        return value
    return url_for("static", filename=value.lstrip("/"))


def _event_detail_sections(event):
    def make_fields(pairs):
        fields = []
        for label, value, href in pairs:
            if value is None or value == "" or value == []:
                continue
            if isinstance(value, list):
                items = [str(item) for item in value if item not in (None, "")]
                if not items:
                    continue
                fields.append({"label": label, "items": items})
            else:
                fields.append({"label": label, "value": str(value), "href": href})
        return fields

    start = event.get("start_date") or event.get("event_start_date")
    end = event.get("end_date") or event.get("event_end_date")
    event["display_start_date"] = _display_event_date(start)
    event["display_end_date"] = _display_event_date(end)
    event["display_registration_deadline"] = _display_event_datetime(
        event.get("registration_deadline") or event.get("registration_ends")
    )
    event["display_mode"] = (event.get("participation_mode") or event.get("presence") or "").title()
    event["display_is_onsite"] = (
        "Yes" if event.get("is_onsite") else "No"
    ) if not event["display_mode"] and event.get("is_onsite") is not None else None
    event["display_organizer"] = event.get("organizer_name") or event.get("organizer")
    event["display_categories"] = event.get("categories") or event.get("type")
    event["display_registration_url"] = _safe_event_url(
        event.get("registration_url") or event.get("url_to_the_registration") or event.get("event_url")
    )
    event["display_source_url"] = _safe_event_url(event.get("event_url"))
    if (event.get("hide_link_until_confirmed") and
            event.get("participation_mode") in ("online", "hybrid")):
        online_link_value = "Shared after registration is confirmed"
        online_link_href = None
    else:
        online_link_value = event.get("online_link")
        online_link_href = _safe_event_url(online_link_value)

    banner = event.get("image_url") or event.get("banner")
    event["banner_url"] = _event_asset_url(banner)
    event["organizer_logo_url"] = _event_asset_url(event.get("organizer_logo"))

    coordinates = None
    latitude, longitude = event.get("venue_latitude"), event.get("venue_longitude")
    if latitude is not None and longitude is not None:
        try:
            latitude, longitude = float(latitude), float(longitude)
            if -90 <= latitude <= 90 and -180 <= longitude <= 180:
                coordinates = f"{latitude:.6f}, {longitude:.6f}"
                event["map_latitude"], event["map_longitude"] = latitude, longitude
        except (TypeError, ValueError):
            pass

    event["detail_sections"] = [
        {"title": "About this event", "fields": make_fields([
            ("Tagline", event.get("tagline"), None),
            ("Description", event.get("description"), None),
            ("Categories", event.get("display_categories"), None),
            ("Tags", event.get("tags"), None),
            ("Status", event.get("status"), None),
            ("Event record", event.get("id"), None),
            ("Added to EventHub", event.get("created_at"), None),
        ])},
        {"title": "Date, time and location", "fields": make_fields([
            ("Starts", event.get("display_start_date"), None),
            ("Start time", event.get("start_time"), None),
            ("Ends", event.get("display_end_date"), None),
            ("End time", event.get("end_time"), None),
            ("Registration deadline", event.get("display_registration_deadline"), None),
            ("Participation mode", event.get("display_mode"), None),
            ("On-site", event.get("display_is_onsite"), None),
            ("Venue", event.get("venue_name"), None),
            ("Address", event.get("venue_address") or event.get("location"), None),
            ("City", event.get("city"), None),
            ("Country", event.get("country"), None),
            ("Venue coordinates", coordinates, None),
            ("Online platform", event.get("online_platform"), None),
            ("Online meeting link", online_link_value, online_link_href),
            ("Hide meeting link until confirmed",
             ("Yes" if event.get("hide_link_until_confirmed") else "No")
             if event.get("participation_mode") in ("online", "hybrid") else None, None),
        ])},
        {"title": "Registration and pricing", "fields": make_fields([
            ("Pricing", event.get("pricing_type"), None),
            ("Cost", event.get("cost"), None),
            ("Currency", event.get("currency"), None),
            ("Regular price", event.get("regular_price"), None),
            ("Early-bird price", event.get("early_bird_price"), None),
            ("Payment instructions", event.get("payment_instructions"), None),
            ("Optional paid add-ons", event.get("addons_description"), None),
            ("Maximum capacity", event.get("max_capacity"), None),
            ("Certificate", event.get("certificate"), None),
            ("Meals or accommodation", event.get("meals_accommodation"), None),
            ("Registration link", event.get("registration_url") or event.get("url_to_the_registration"),
             event.get("display_registration_url")),
        ])},
        {"title": "Audience and learning", "fields": make_fields([
            ("Topics", event.get("topics"), None),
            ("Additional topics", event.get("topics_other"), None),
            ("Relevant skills", event.get("skills"), None),
            ("Additional skills", event.get("skills_other"), None),
            ("Intended audience", event.get("audience"), None),
            ("Experience level", event.get("experience_level"), None),
            ("Learning outcomes", event.get("outcomes"), None),
            ("Additional outcomes", event.get("outcomes_other"), None),
        ])},
        {"title": "Organizer", "fields": make_fields([
            ("Organization", event.get("display_organizer"), None),
            ("Organizer type", event.get("organizer_type"), None),
            ("About the organizer", event.get("organizer_description"), None),
            ("Official email", event.get("official_email"),
             f"mailto:{event['official_email']}" if event.get("official_email") else None),
            ("Contact number", event.get("contact_number"),
             f"tel:{event['contact_number']}" if event.get("contact_number") else None),
            ("Website", event.get("website"), _safe_event_url(event.get("website"))),
            ("Facebook", event.get("facebook"), _safe_event_url(event.get("facebook"))),
            ("Instagram", event.get("instagram"), _safe_event_url(event.get("instagram"))),
            ("LinkedIn", event.get("linkedin"), _safe_event_url(event.get("linkedin"))),
            ("X / Twitter", event.get("twitter"), _safe_event_url(event.get("twitter"))),
            ("YouTube", event.get("youtube"), _safe_event_url(event.get("youtube"))),
            ("Discord / community", event.get("discord"), _safe_event_url(event.get("discord"))),
            ("Other link", event.get("other_link"), _safe_event_url(event.get("other_link"))),
        ])},
        {"title": "Additional information", "fields": make_fields([
            ("Important notes", event.get("important_notes"), None),
            ("Eligibility", event.get("eligibility"), None),
            ("What to bring", event.get("bring_items"), None),
            ("Prerequisites", event.get("prerequisites"), None),
            ("Rules and regulations", event.get("rules"), None),
            ("Cancellation / refund policy", event.get("refund_policy"), None),
            ("Original event page", event.get("event_url"), event.get("display_source_url")),
        ])},
    ]
    event["detail_sections"] = [section for section in event["detail_sections"] if section["fields"]]
    return event


@app.route("/events/<int:event_id>")
def event_detail(event_id):
    event = db.get_event_details(event_id)
    if event is None:
        abort(404)
    event = _event_detail_sections(event)
    return render_template("general/event_detail.html", event=event)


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
