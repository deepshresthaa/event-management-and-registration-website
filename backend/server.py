import json
import hashlib
import hmac
import secrets
import os
import subprocess
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlsplit

from authlib.integrations.flask_client import OAuth
from dotenv import load_dotenv
from flask import Flask, abort, flash, jsonify, redirect, render_template, request, send_file, session, url_for
from werkzeug.utils import secure_filename
from werkzeug.security import check_password_hash, generate_password_hash

if __package__:
    from . import db
else:
    import db

load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env")
load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env")

if __package__:
    from .email_service import send_html_email
else:
    from email_service import send_html_email

app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
app.secret_key = os.getenv("FLASK_SECRET_KEY")
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=7)
app.config["SESSION_REFRESH_EACH_REQUEST"] = False
ADMIN_EMAILS = {
    email.strip().lower()
    for email in os.getenv("ADMIN_EMAILS", "").split(",")
    if email.strip()
}

# Database: create tables on startup, close the connection after each request
db.init_db()
app.teardown_appcontext(db.close_db)

EVENT_UPLOAD_DIR = Path(__file__).resolve().parent.parent / "frontend" / "static" / "uploads" / "events"
ORGANIZATION_LOGO_DIR = Path(__file__).resolve().parent.parent / "frontend" / "static" / "uploads" / "organizations"
ORGANIZATION_DOCUMENT_DIR = Path(__file__).resolve().parent / "private_uploads" / "organizations"
ORGANIZATION_FILE_LIMIT = 10 * 1024 * 1024
ORGANIZATION_FILE_SIGNATURES = {
    ".png": lambda content: content.startswith(b"\x89PNG\r\n\x1a\n"),
    ".jpg": lambda content: content.startswith(b"\xff\xd8\xff"),
    ".jpeg": lambda content: content.startswith(b"\xff\xd8\xff"),
    ".pdf": lambda content: content.startswith(b"%PDF-"),
}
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
    else:
        user.pop("password_hash", None)
        email = (user.get("email") or "").strip().lower()
        user["is_admin"] = bool(user.get("is_admin")) or email in ADMIN_EMAILS
        organization = db.get_organization(user["id"])
        user["organization_status"] = organization.get("status") if organization else None
        user["is_organizer"] = user["organization_status"] == "approved"
    return user


def log_in(user_id):
    session.clear()
    session.permanent = True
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


def sync_event_embedding(event_id, review_status):
    completed = subprocess.run(
        [
            str(ENGINE_PYTHON),
            str(ENGINE_SCRIPT),
            "--sync-event",
            str(event_id),
            "--review-status",
            review_status,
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


def _organization_upload(field, required=False):
    upload = request.files.get(field)
    if upload is None or not upload.filename:
        if required:
            return None, f"Please upload the {field.replace('_', ' ')}."
        return None, None

    safe_name = secure_filename(upload.filename)
    extension = Path(safe_name).suffix.lower()
    signature_check = ORGANIZATION_FILE_SIGNATURES.get(extension)
    if extension not in ({".png", ".jpg", ".jpeg"} if field == "organization_logo" else {".pdf", ".png", ".jpg", ".jpeg"}):
        return None, f"The {field.replace('_', ' ')} must be a PNG, JPG, or PDF file."
    content = upload.stream.read(ORGANIZATION_FILE_LIMIT + 1)
    upload.stream.seek(0)
    if len(content) > ORGANIZATION_FILE_LIMIT:
        return None, f"The {field.replace('_', ' ')} must be 10 MB or smaller."
    if not signature_check or not signature_check(content):
        return None, f"The {field.replace('_', ' ')} is not a valid file of that type."
    return (upload, extension), None


def _save_organization_upload(file_data, directory, static=False):
    if not file_data:
        return None
    upload, extension = file_data
    filename = f"{uuid.uuid4().hex}{extension}"
    directory.mkdir(parents=True, exist_ok=True)
    upload.save(directory / filename)
    if static:
        return f"uploads/organizations/{filename}"
    return str(Path("private_uploads") / "organizations" / filename)


def _organization_profile_data(form):
    return {
        "name": form.get("organization_name", "").strip(),
        "description": form.get("organization_description", "").strip(),
        "official_address": form.get("official_address", "").strip(),
        "website": form.get("official_website", "").strip(),
        "email": form.get("organization_email", "").strip(),
        "contact_number": form.get("organization_contact_number", "").strip(),
        "email_domain": form.get("organization_email_domain", "").strip().lower(),
        "facebook": form.get("facebook", "").strip(),
        "instagram": form.get("instagram", "").strip(),
        "linkedin": form.get("linkedin", "").strip(),
        "twitter": form.get("twitter", "").strip(),
        "youtube": form.get("youtube", "").strip(),
        "discord": form.get("discord", "").strip(),
    }


def _validate_organization_profile(organization):
    errors = []
    for field, label in (("name", "Organization name"), ("description", "About the organization"),
                         ("official_address", "Full official address"), ("email", "Organization email"),
                         ("contact_number", "Organization contact number")):
        if not organization.get(field):
            errors.append(f"{label} is required.")
    if organization.get("email") and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", organization["email"]):
        errors.append("Enter a valid organization email address.")
    for field in ("website", "facebook", "instagram", "linkedin", "twitter", "youtube", "discord"):
        if not _valid_http_url(organization.get(field)):
            errors.append(f"Enter a valid URL for {field.replace('_', ' ')}.")
    return errors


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
    user = current_user()
    if user is None:
        return redirect("/signin")
    if not user.get("is_organizer"):
        abort(403)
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
                "review_status": "pending",
                "submitted_by_user_id": user["id"],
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

        flash(f"Event submitted for admin review (ID {event_id}).", "success")
        return redirect("/profile")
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
        organization=db.get_organization(user["id"]),
        event_submissions=db.list_user_event_submissions(user["id"]),
    )


@app.route("/profile/organization", methods=["POST"])
def update_profile_organization():
    user = current_user()
    if user is None:
        return redirect("/signin")
    existing = db.get_organization(user["id"])
    if not existing:
        abort(404)

    organization = _organization_profile_data(request.form)
    organization["logo_path"] = existing.get("logo_path")
    errors = _validate_organization_profile(organization)
    logo_file, upload_error = _organization_upload("organization_logo")
    if upload_error:
        errors.append(upload_error)
    if errors:
        for error in errors:
            flash(error, "error")
        return redirect("/profile")

    new_logo_path = _save_organization_upload(
        logo_file, ORGANIZATION_LOGO_DIR, static=True
    )
    if new_logo_path:
        organization["logo_path"] = new_logo_path
    try:
        db.update_organization(user["id"], organization)
    except Exception:
        db.get_db().rollback()
        if new_logo_path:
            (ORGANIZATION_LOGO_DIR / Path(new_logo_path).name).unlink(missing_ok=True)
        app.logger.exception("Failed to update organization profile")
        flash("We couldn't update the organization profile. Please try again.", "error")
        return redirect("/profile")

    flash("Organization profile updated.", "success")
    return redirect("/profile")


def _admin_for_request():
    user = current_user()
    if user is None:
        return None
    if not user.get("is_admin"):
        abort(403)
    return user


@app.route("/admin")
def admin_dashboard():
    admin = _admin_for_request()
    if admin is None:
        return redirect("/signin")
    return render_template(
        "admin/dashboard.html",
        organizations=db.list_pending_organizations(),
        events=db.list_pending_events(),
    )


@app.route("/admin/organizations/<int:organization_id>/document")
def admin_organization_document(organization_id):
    admin = _admin_for_request()
    if admin is None:
        return redirect("/signin")
    organization = db.get_organization_by_id(organization_id)
    if organization is None:
        abort(404)
    document_path = (
        Path(__file__).resolve().parent / organization["verification_document_path"]
    ).resolve()
    private_root = ORGANIZATION_DOCUMENT_DIR.resolve()
    if private_root not in document_path.parents or not document_path.is_file():
        abort(404)
    return send_file(document_path, as_attachment=True)


@app.route("/admin/organizations/<int:organization_id>/review", methods=["POST"])
def admin_review_organization(organization_id):
    admin = _admin_for_request()
    if admin is None:
        return redirect("/signin")
    decision = request.form.get("decision")
    if decision not in {"approved", "rejected"}:
        abort(400)
    note = request.form.get("review_note", "").strip()[:1000] or None
    if not db.review_organization(organization_id, decision, admin["id"], note):
        abort(404)
    flash(f"Organization application {decision}.", "success")
    return redirect("/admin#organizations")


@app.route("/admin/events/<int:event_id>/review", methods=["POST"])
def admin_review_event(event_id):
    admin = _admin_for_request()
    if admin is None:
        return redirect("/signin")
    decision = request.form.get("decision")
    if decision not in {"approved", "rejected"}:
        abort(400)
    note = request.form.get("review_note", "").strip()[:1000] or None
    if not db.review_event(event_id, decision, admin["id"], note):
        abort(404)
    try:
        sync_event_embedding(event_id, decision)
    except (
        subprocess.CalledProcessError,
        subprocess.TimeoutExpired,
        OSError,
        json.JSONDecodeError,
    ) as error:
        if isinstance(error, subprocess.CalledProcessError):
            app.logger.error(
                "Could not sync event %s search index after %s review: %s",
                event_id,
                decision,
                error.stderr or error,
            )
        else:
            app.logger.exception(
                "Could not sync event %s search index after %s review.",
                event_id,
                decision,
            )
        flash(
            f"Event submission {decision}, but its search index could not be updated.",
            "error",
        )
        return redirect("/admin#events")
    flash(f"Event submission {decision}.", "success")
    return redirect("/admin#events")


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


# ---------- email signup and password sign-in ----------

def _email_verification_hash(email, code):
    secret = str(app.secret_key or "").encode("utf-8")
    return hmac.new(
        secret,
        f"{email}:{code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def _send_signup_code(email, name, password_hash):
    code = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
    db.save_email_verification(
        email=email,
        name=name,
        password_hash=password_hash,
        code_hash=_email_verification_hash(email, code),
        expires_at=expires_at.isoformat(),
    )
    send_html_email(
        email,
        "Your EventHub verification code",
        "<div style=\"font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#2b2520\">"
        "<h2>Verify your email</h2>"
        "<p>Use this code to finish creating your EventHub account:</p>"
        f"<p style=\"font-size:32px;font-weight:700;letter-spacing:8px\">{code}</p>"
        "<p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p>"
        "</div>",
    )


def _signin_redirect(sign_up=False):
    return redirect(url_for("signin", mode="sign_up") if sign_up else url_for("signin"))


@app.route("/signin", methods=["GET", "POST"])
def signin():
    if request.method == "GET":
        return render_template("general/signin.html")

    action = request.form.get("auth_action")
    email = request.form.get("email", "").strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        flash("Enter a valid email address.", "error")
        return _signin_redirect(action == "sign_up")

    if action == "sign_in":
        user = db.get_user_by_email(email)
        password = request.form.get("password", "")
        if not user or not user.get("password_hash") or not check_password_hash(
            user["password_hash"], password
        ):
            flash("Email or password is incorrect. You can also continue with Google.", "error")
            return redirect("/signin")
        log_in(user["id"])
        return after_login_redirect(user["id"])

    if action != "sign_up":
        abort(400)

    name = request.form.get("username", "").strip()
    password = request.form.get("password1", "")
    confirm = request.form.get("password2", "")
    if not name or len(name) > 100:
        flash("Enter your name (up to 100 characters).", "error")
        return _signin_redirect(sign_up=True)
    if len(password) < 8:
        flash("Choose a password with at least 8 characters.", "error")
        return _signin_redirect(sign_up=True)
    if password != confirm:
        flash("The passwords do not match.", "error")
        return _signin_redirect(sign_up=True)

    existing_user = db.get_user_by_email(email)
    if existing_user and existing_user.get("password_hash"):
        flash("An account already uses that email. Please sign in instead.", "error")
        return _signin_redirect(sign_up=True)

    password_hash = generate_password_hash(password)
    try:
        _send_signup_code(email, name, password_hash)
    except Exception as error:
        db.delete_email_verification(email)
        app.logger.error("Could not send signup verification email: %s", error)
        flash("We couldn't send the verification email. Please try again shortly.", "error")
        return _signin_redirect(sign_up=True)

    session["pending_email"] = email
    flash("We sent a verification code to your email.", "success")
    return redirect("/verify")


@app.route("/verify", methods=["GET", "POST"])
def verify():
    email = session.get("pending_email")
    verification = db.get_email_verification(email) if email else None
    if not email or not verification:
        session.pop("pending_email", None)
        flash("Start signup again to request a new verification code.", "error")
        return redirect("/signin")

    if request.method == "POST":
        code = request.form.get("code", "")
        if not re.fullmatch(r"\d{6}", code):
            flash("Enter the 6-digit verification code.", "error")
            return redirect("/verify")

        status, user_id = db.verify_email_signup(
            email,
            _email_verification_hash(email, code),
            datetime.now(timezone.utc).isoformat(),
        )
        if status == "verified":
            log_in(user_id)
            return after_login_redirect(user_id)
        messages = {
            "invalid": "That code is incorrect. Please try again.",
            "expired": "That code has expired. Request a new code to continue.",
            "locked": "Too many incorrect attempts. Request a new code to continue.",
            "already_registered": "This email already has a password. Please sign in.",
            "missing": "Start signup again to request a new verification code.",
        }
        flash(messages.get(status, "We couldn't verify that code. Please try again."), "error")
        if status in {"already_registered", "missing"}:
            session.pop("pending_email", None)
            return redirect("/signin")
        return redirect("/verify")

    try:
        expires_at = datetime.fromisoformat(verification["expires_at"])
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        seconds_left = max(
            0,
            int((expires_at - datetime.now(timezone.utc)).total_seconds() + 0.999),
        )
    except (TypeError, ValueError):
        seconds_left = 0
    return render_template(
        "general/verify.html",
        pending_email=email,
        seconds_left=seconds_left,
    )


@app.route("/resend-code", methods=["POST"])
def resend_code():
    email = session.get("pending_email")
    verification = db.get_email_verification(email) if email else None
    if not email or not verification:
        session.pop("pending_email", None)
        flash("Start signup again to request a new verification code.", "error")
        return redirect("/signin")

    try:
        _send_signup_code(
            email,
            verification["name"],
            verification["password_hash"],
        )
    except Exception as error:
        app.logger.error("Could not resend signup verification email: %s", error)
        flash("We couldn't send a new code. Please try again shortly.", "error")
        return redirect("/verify")
    flash("A new verification code was sent. It expires in 5 minutes.", "success")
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
        if db.get_organization(user["id"]):
            flash("You already have an organization profile. Edit it from your profile page.", "error")
            return redirect("/profile")

        organization = _organization_profile_data(request.form)
        errors = _validate_organization_profile(organization)
        logo_file, logo_error = _organization_upload("organization_logo", required=True)
        document_file, document_error = _organization_upload("primary_document", required=True)
        if logo_error:
            errors.append(logo_error)
        if document_error:
            errors.append(document_error)
        if request.form.get("declaration_accuracy") != "yes":
            errors.append("Confirm that the application information is accurate.")
        if request.form.get("authorization_to_represent") != "yes":
            errors.append("Confirm that you are authorized to represent the organization.")
        if errors:
            for error in errors:
                flash(error, "error")
            return redirect("/become-organizer")

        organization["logo_path"] = None
        organization["verification_document_path"] = None
        try:
            organization["logo_path"] = _save_organization_upload(
                logo_file, ORGANIZATION_LOGO_DIR, static=True
            )
            organization["verification_document_path"] = _save_organization_upload(
                document_file, ORGANIZATION_DOCUMENT_DIR
            )
            db.create_organization(user["id"], organization)
        except Exception:
            db.get_db().rollback()
            if organization.get("logo_path"):
                (ORGANIZATION_LOGO_DIR / Path(organization["logo_path"]).name).unlink(missing_ok=True)
            if organization.get("verification_document_path"):
                (ORGANIZATION_DOCUMENT_DIR / Path(organization["verification_document_path"]).name).unlink(missing_ok=True)
            app.logger.exception("Failed to save organizer application")
            flash("We couldn't save your application. Please try again.", "error")
            return redirect("/become-organizer")

        flash("Your organization application was saved and is pending review.", "success")
        return redirect("/profile")
    return render_template("general/organizer_apply.html")


if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)
