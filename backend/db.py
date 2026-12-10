import json
import sqlite3
from datetime import date, datetime
from pathlib import Path

from flask import g

# Resolve relative to this file so it works no matter where you run the server from.
DB_PATH = Path(__file__).resolve().parent / "db" / "main.db"

PREFERENCE_FIELDS = ["interests", "skills", "goals", "event_categories", "participation_mode"]

# Fields from the create-event form that do not already exist on the events
# table. Multi-value form fields and FAQ inputs are stored as JSON text; uploads
# are stored as paths after the files have been saved by the application.
CREATE_EVENT_COLUMNS = {
    "tagline": "TEXT",
    "banner": "TEXT",
    "categories": "TEXT",
    "start_date": "TEXT",
    "end_date": "TEXT",
    "start_time": "TEXT",
    "end_time": "TEXT",
    "registration_deadline": "TEXT",
    "participation_mode": "TEXT",
    "venue_name": "TEXT",
    "venue_address": "TEXT",
    "city": "TEXT",
    "venue_latitude": "REAL",
    "venue_longitude": "REAL",
    "online_platform": "TEXT",
    "online_link": "TEXT",
    "hide_link_until_confirmed": "INTEGER NOT NULL DEFAULT 0",
    "pricing_type": "TEXT",
    "currency": "TEXT",
    "regular_price": "REAL",
    "early_bird_price": "REAL",
    "payment_instructions": "TEXT",
    "addons_description": "TEXT",
    "registration_url": "TEXT",
    "max_capacity": "INTEGER",
    "certificate": "TEXT",
    "meals_accommodation": "TEXT",
    "topics": "TEXT",
    "topics_other": "TEXT",
    "skills": "TEXT",
    "skills_other": "TEXT",
    "audience": "TEXT",
    "experience_level": "TEXT",
    "outcomes": "TEXT",
    "outcomes_other": "TEXT",
    "organizer_name": "TEXT",
    "organizer_type": "TEXT",
    "organizer_logo": "TEXT",
    "organizer_description": "TEXT",
    "official_email": "TEXT",
    "contact_number": "TEXT",
    "website": "TEXT",
    "facebook": "TEXT",
    "instagram": "TEXT",
    "linkedin": "TEXT",
    "twitter": "TEXT",
    "youtube": "TEXT",
    "discord": "TEXT",
    "other_link": "TEXT",
    "important_notes": "TEXT",
    "eligibility": "TEXT",
    "bring_items": "TEXT",
    "prerequisites": "TEXT",
    "rules": "TEXT",
    "refund_policy": "TEXT",
    "faq_question": "TEXT",
    "faq_answer": "TEXT",
}
CREATE_EVENT_COLUMNS_SQL = ",\n            ".join(
    f"{column} {definition}" for column, definition in CREATE_EVENT_COLUMNS.items()
)


# ---------- connection handling ----------

def _connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def get_db():
    """One connection per request, stored on flask.g."""
    if "db" not in g:
        g.db = _connect()
    return g.db


def close_db(exc=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    """Create tables and add any create-event columns missing from older DBs."""
    conn = _connect()
    conn.executescript(f"""
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            location TEXT,
            event_start_date TEXT NOT NULL,
            event_end_date TEXT NOT NULL,
            registration_ends TEXT,
            organizer TEXT,
            cost TEXT DEFAULT 'free',
            is_onsite INTEGER DEFAULT 1,
            presence TEXT,
            tags TEXT,
            description TEXT,
            url_to_the_registration TEXT,
            image_url TEXT,
            type TEXT,
            event_url TEXT UNIQUE,
            status TEXT DEFAULT 'upcoming',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            {CREATE_EVENT_COLUMNS_SQL}
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            google_sub TEXT UNIQUE,      -- NULL for email signups
            email TEXT UNIQUE,
            name TEXT,
            picture TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS user_preferences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE,
            interests TEXT,
            skills TEXT,
            goals TEXT,
            event_categories TEXT,
            participation_mode TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );
    """)

    existing_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(events)").fetchall()
    }
    for column, definition in CREATE_EVENT_COLUMNS.items():
        if column not in existing_columns:
            conn.execute(f"ALTER TABLE events ADD COLUMN {column} {definition}")

    conn.commit()
    conn.close()


def _event_dict(row):
    start_value = row["event_start_date"] or ""
    end_value = row["event_end_date"] or start_value
    try:
        start = datetime.fromisoformat(start_value).date()
    except (TypeError, ValueError):
        start = None
    try:
        end = datetime.fromisoformat(end_value).date()
    except (TypeError, ValueError):
        end = None

    if start and end and start != end:
        date_label = f"{start.strftime('%b %d')} - {end.strftime('%b %d, %Y')}"
    elif start:
        date_label = start.strftime("%b %d, %Y")
    else:
        date_label = "Date not specified"

    presence = (row["presence"] or "").strip().lower()
    event_modes = ["online", "offline"] if presence == "hybrid" else [presence] if presence else []
    try:
        tags = json.loads(row["tags"] or "[]")
    except (TypeError, ValueError):
        tags = []
    try:
        categories = json.loads(row["type"] or "[]")
    except (TypeError, ValueError):
        categories = []
    today = date.today()
    if start and end:
        if today < start:
            status = "upcoming"
        elif today > end:
            status = "past"
        else:
            status = "ongoing"
    else:
        status = (row["status"] or "").strip().lower()
        if not status:
            status = "upcoming" if start and start >= today else "past"

    cost = row["cost"] or "Not specified"
    cost_category = "free" if str(cost).strip().lower().startswith("free") else "paid"

    return {
        "id": row["id"], "title": row["title"] or "Untitled event",
        "location": row["location"] or "Location not specified",
        "event_date": start.isoformat() if start else "",
        "event_end_date": end.isoformat() if end else "",
        "date_label": date_label,
        "registration_ends": row["registration_ends"] or "", "organizer": row["organizer"] or "",
        "cost": cost, "cost_category": cost_category,
        "type": event_modes, "presence": presence, "tags": tags,
        "description": row["description"] or "",
        "registration_url": row["url_to_the_registration"] or row["event_url"] or "",
        "image_url": row["image_url"] or "", "status": status,
        "categories": [str(value).strip().lower() for value in categories],
    }


def list_events(
    limit=6,
    offset=0,
    status=None,
    query="",
    mode=None,
    category=None,
    presence=None,
    cost=None,
):
    """Fetch one filtered page of events and the total number of matches."""
    clauses, params = [], []
    today = date.today().isoformat()
    if status == "upcoming":
        clauses.append("event_start_date > ?")
        params.append(today)
    elif status == "ongoing":
        clauses.append("event_start_date <= ? AND event_end_date >= ?")
        params.extend([today, today])
    elif status == "past":
        clauses.append("event_end_date < ?")
        params.append(today)
    elif status:
        clauses.append("LOWER(status) = ?")
        params.append(status)
    if mode == "online":
        clauses.append("LOWER(presence) IN ('online', 'hybrid')")
    elif mode == "offline":
        clauses.append("LOWER(presence) IN ('offline', 'hybrid')")
    if category:
        clauses.append("LOWER(type) LIKE ?")
        params.append(f'%"{category.lower()}"%')
    if presence == "onsite":
        clauses.append("LOWER(presence) = 'offline'")
    elif presence == "remote":
        clauses.append("LOWER(presence) = 'online'")
    elif presence == "hybrid":
        clauses.append("LOWER(presence) = 'hybrid'")
    if cost == "free":
        clauses.append("LOWER(COALESCE(cost, '')) LIKE 'free%'")
    elif cost == "paid":
        clauses.append("LOWER(COALESCE(cost, '')) NOT LIKE 'free%'")
    if query and query.strip():
        clauses.append("(LOWER(title) LIKE ? OR LOWER(COALESCE(location,'')) LIKE ? OR LOWER(COALESCE(organizer,'')) LIKE ? OR LOWER(COALESCE(description,'')) LIKE ? OR LOWER(COALESCE(tags,'')) LIKE ?)")
        pattern = f"%{query.strip().lower()}%"
        params.extend([pattern] * 5)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    conn = get_db()
    total = conn.execute(f"SELECT COUNT(*) FROM events {where}", params).fetchone()[0]
    rows = conn.execute(
        f"SELECT * FROM events {where} ORDER BY event_start_date ASC, id ASC LIMIT ? OFFSET ?",
        [*params, max(1, min(int(limit), 50)), max(0, int(offset))],
    ).fetchall()
    return [_event_dict(row) for row in rows], total


def insert_event(event):
    """Insert a validated event, including the legacy catalog fields."""
    base_columns = [
        "title", "location", "event_start_date", "event_end_date", "registration_ends",
        "organizer", "cost", "is_onsite", "presence", "tags", "description",
        "url_to_the_registration", "image_url", "type", "event_url", "status",
    ]
    columns = base_columns + list(CREATE_EVENT_COLUMNS)
    placeholders = ", ".join("?" for _ in columns)
    values = [event.get(column) for column in columns]
    cursor = get_db().execute(
        f"INSERT INTO events ({', '.join(columns)}) VALUES ({placeholders})", values
    )
    get_db().commit()
    return cursor.lastrowid


def get_event_details(event_id):
    """Return one complete event row, decoding values stored as JSON text."""
    row = get_db().execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    if row is None:
        return None

    event = dict(row)
    for column in (
        "categories", "tags", "type", "topics", "topics_other", "skills",
        "skills_other", "audience", "outcomes", "faq_question", "faq_answer",
    ):
        raw_value = event.get(column)
        try:
            value = json.loads(raw_value) if raw_value else []
        except (TypeError, ValueError):
            value = [raw_value] if raw_value else []
        event[column] = value if isinstance(value, list) else [value]

    event["faqs"] = [
        {"question": question, "answer": answer}
        for question, answer in zip(event["faq_question"], event["faq_answer"])
        if question or answer
    ]
    return event


# ---------- users ----------

def _normalize_email(email):
    return (email or "").strip().lower() or None


def get_user(user_id):
    row = get_db().execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def upsert_google_user(google_sub, email, name, picture):
    """Find or create a user from Google login. Returns the user id.

    If someone already signed up with the same email, the Google account is
    linked to that existing row instead of creating a duplicate.
    """
    db = get_db()
    email = _normalize_email(email)

    row = db.execute("SELECT id FROM users WHERE google_sub = ?", (google_sub,)).fetchone()
    if row:
        db.execute(
            "UPDATE users SET name = COALESCE(?, name), picture = COALESCE(?, picture) WHERE id = ?",
            (name, picture, row["id"]),
        )
        db.commit()
        return row["id"]

    if email:
        row = db.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if row:
            db.execute(
                """UPDATE users
                   SET google_sub = ?, name = COALESCE(name, ?), picture = COALESCE(?, picture)
                   WHERE id = ?""",
                (google_sub, name, picture, row["id"]),
            )
            db.commit()
            return row["id"]

    cur = db.execute(
        "INSERT INTO users (google_sub, email, name, picture) VALUES (?, ?, ?, ?)",
        (google_sub, email, name, picture),
    )
    db.commit()
    return cur.lastrowid


def get_or_create_email_user(email, name):
    """Find or create a user from email signup. Returns the user id."""
    db = get_db()
    email = _normalize_email(email)

    row = db.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if row:
        return row["id"]

    cur = db.execute("INSERT INTO users (email, name) VALUES (?, ?)", (email, name))
    db.commit()
    return cur.lastrowid


# ---------- preferences ----------
# Each field is a list from the form; stored as a JSON string in its TEXT column.

def get_preferences(user_id):
    row = get_db().execute(
        "SELECT * FROM user_preferences WHERE user_id = ?", (user_id,)
    ).fetchone()
    if not row:
        return {}
    return {field: json.loads(row[field]) if row[field] else [] for field in PREFERENCE_FIELDS}


def save_preferences(user_id, prefs):
    db = get_db()
    values = [json.dumps(prefs.get(field, [])) for field in PREFERENCE_FIELDS]
    db.execute(
        f"""INSERT INTO user_preferences (user_id, {", ".join(PREFERENCE_FIELDS)})
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
            {", ".join(f"{f} = excluded.{f}" for f in PREFERENCE_FIELDS)}""",
        (user_id, *values),
    )
    db.commit()
