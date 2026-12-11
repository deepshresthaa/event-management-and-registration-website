import json
import hmac
import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

from flask import g

# Resolve relative to this file so it works no matter where you run the server from.
DB_PATH = Path(__file__).resolve().parent / "db" / "main.db"

PREFERENCE_FIELDS = ["interests", "skills", "goals", "event_categories", "participation_mode"]
CATEGORY_ALIASES = {
    "workshops": ("workshops", "workshops & training"),
    "hackathons": ("hackathons", "hackathons & competitions"),
    "seminars": ("seminars", "seminars, webinars & conferences"),
    "meetups": ("meetups", "networking events & meetups"),
    "community": ("community", "community & social events"),
}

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
    "registration_form_schema": "TEXT",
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
    # Existing catalog rows remain visible; newly submitted rows are explicitly pending.
    "submitted_by_user_id": "INTEGER REFERENCES users(id)",
    "review_status": "TEXT NOT NULL DEFAULT 'approved'",
    "reviewed_by_user_id": "INTEGER REFERENCES users(id)",
    "reviewed_at": "TEXT",
    "review_note": "TEXT",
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
            password_hash TEXT,
            email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
            is_organization INTEGER NOT NULL DEFAULT 0 CHECK (is_organization IN (0, 1)),
            is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS organizations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE,
            name TEXT NOT NULL,
            logo_path TEXT,
            description TEXT NOT NULL,
            official_address TEXT NOT NULL,
            website TEXT,
            email TEXT NOT NULL,
            contact_number TEXT NOT NULL,
            email_domain TEXT,
            facebook TEXT,
            instagram TEXT,
            linkedin TEXT,
            twitter TEXT,
            youtube TEXT,
            discord TEXT,
            verification_document_path TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected')),
            reviewed_at TEXT,
            reviewed_by_user_id INTEGER REFERENCES users(id),
            review_note TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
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

        CREATE TABLE IF NOT EXISTS email_verifications (
            email TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS event_registrations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            respondent_name TEXT,
            respondent_email TEXT,
            answers TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_event_registrations_user
            ON event_registrations(event_id, user_id) WHERE user_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS event_chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            chat_key TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
            content TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_event_chat_history
            ON event_chat_messages(event_id, chat_key, id);
    """)

    existing_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(events)").fetchall()
    }
    for column, definition in CREATE_EVENT_COLUMNS.items():
        if column not in existing_columns:
            conn.execute(f"ALTER TABLE events ADD COLUMN {column} {definition}")

    user_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()
    }
    if "is_organization" not in user_columns:
        conn.execute(
            "ALTER TABLE users ADD COLUMN is_organization INTEGER NOT NULL DEFAULT 0"
        )
    if "is_admin" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0")
    if "password_hash" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
    if "email_verified" not in user_columns:
        conn.execute(
            "ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0"
        )

    organization_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(organizations)").fetchall()
    }
    if "reviewed_by_user_id" not in organization_columns:
        conn.execute(
            "ALTER TABLE organizations ADD COLUMN reviewed_by_user_id INTEGER REFERENCES users(id)"
        )
    if "review_note" not in organization_columns:
        conn.execute("ALTER TABLE organizations ADD COLUMN review_note TEXT")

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
        category_key = category.strip().lower()
        aliases = CATEGORY_ALIASES.get(category_key)
        if aliases is None:
            aliases = next(
                (values for values in CATEGORY_ALIASES.values() if category_key in values),
                (category_key,),
            )
        clauses.append(
            "(" + " OR ".join("LOWER(COALESCE(type, '')) LIKE ?" for _ in aliases) + ")"
        )
        params.extend(f'%"{alias}"%' for alias in aliases)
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

    clauses.append("LOWER(COALESCE(review_status, 'approved')) = 'approved'")
    where = f"WHERE {' AND '.join(clauses)}"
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


def get_event_details(event_id, preview_user_id=None, include_pending=False):
    """Return an approved event, a public pending detail, or its owner's preview."""
    if include_pending:
        row = get_db().execute(
            """SELECT * FROM events WHERE id = ? AND
                   LOWER(COALESCE(review_status, 'approved')) IN ('approved', 'pending')""",
            (event_id,),
        ).fetchone()
    elif preview_user_id is None:
        row = get_db().execute(
            "SELECT * FROM events WHERE id = ? AND LOWER(COALESCE(review_status, 'approved')) = 'approved'",
            (event_id,),
        ).fetchone()
    else:
        row = get_db().execute(
            """SELECT * FROM events WHERE id = ? AND (
                   LOWER(COALESCE(review_status, 'approved')) = 'approved'
                   OR (submitted_by_user_id = ? AND LOWER(COALESCE(review_status, 'approved')) = 'pending')
               )""",
            (event_id, preview_user_id),
        ).fetchone()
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
    try:
        event["registration_form_schema"] = (
            json.loads(event["registration_form_schema"])
            if event.get("registration_form_schema") else None
        )
    except (TypeError, ValueError):
        event["registration_form_schema"] = None
    return event


def get_owned_event(event_id, user_id):
    row = get_db().execute(
        "SELECT * FROM events WHERE id = ? AND submitted_by_user_id = ?",
        (event_id, user_id),
    ).fetchone()
    return dict(row) if row else None


def save_event_form_schema(event_id, user_id, schema):
    cursor = get_db().execute(
        """UPDATE events SET registration_form_schema = ?
           WHERE id = ? AND submitted_by_user_id = ?""",
        (json.dumps(schema, ensure_ascii=False), event_id, user_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def list_event_chat_messages(event_id, chat_key, limit=30):
    rows = get_db().execute(
        """SELECT role, content FROM event_chat_messages
           WHERE event_id = ? AND chat_key = ? ORDER BY id DESC LIMIT ?""",
        (event_id, chat_key, max(1, min(int(limit), 50))),
    ).fetchall()
    return [dict(row) for row in reversed(rows)]


def add_event_chat_message(event_id, user_id, chat_key, role, content):
    get_db().execute(
        """INSERT INTO event_chat_messages (event_id, user_id, chat_key, role, content)
           VALUES (?, ?, ?, ?, ?)""",
        (event_id, user_id, chat_key, role, content),
    )
    get_db().commit()


def event_registration_count(event_id):
    return get_db().execute(
        "SELECT COUNT(*) FROM event_registrations WHERE event_id = ?", (event_id,)
    ).fetchone()[0]


def user_has_event_registration(event_id, user_id):
    if user_id is None:
        return False
    return get_db().execute(
        "SELECT 1 FROM event_registrations WHERE event_id = ? AND user_id = ?",
        (event_id, user_id),
    ).fetchone() is not None


def list_user_event_registrations(user_id):
    rows = get_db().execute(
        """SELECT r.id AS registration_id, r.created_at AS registered_at,
                  e.id AS event_id, e.title, e.event_start_date, e.event_end_date,
                  e.location, e.image_url, e.presence
           FROM event_registrations r
           JOIN events e ON e.id = r.event_id
           WHERE r.user_id = ?
           ORDER BY e.event_start_date ASC, r.created_at DESC""",
        (user_id,),
    ).fetchall()
    return [dict(row) for row in rows]


def insert_event_registration(event_id, user_id, name, email, answers):
    cursor = get_db().execute(
        """INSERT INTO event_registrations
               (event_id, user_id, respondent_name, respondent_email, answers)
           VALUES (?, ?, ?, ?, ?)""",
        (event_id, user_id, name, email, json.dumps(answers, ensure_ascii=False)),
    )
    get_db().commit()
    return cursor.lastrowid


def list_event_registrations(event_id):
    rows = get_db().execute(
        """SELECT id, respondent_name AS name, respondent_email AS email,
                  answers, created_at
           FROM event_registrations WHERE event_id = ?
           ORDER BY created_at DESC, id DESC""",
        (event_id,),
    ).fetchall()
    responses = []
    for row in rows:
        response = dict(row)
        try:
            response["answers"] = json.loads(response["answers"])
        except (TypeError, ValueError):
            response["answers"] = {}
        responses.append(response)
    return responses


def list_pending_events():
    rows = get_db().execute(
        """SELECT e.*, u.name AS submitter_name, u.email AS submitter_email
           FROM events e LEFT JOIN users u ON u.id = e.submitted_by_user_id
           WHERE LOWER(COALESCE(e.review_status, 'approved')) = 'pending'
           ORDER BY e.created_at ASC, e.id ASC"""
    ).fetchall()
    return [dict(row) for row in rows]


def list_user_event_submissions(user_id):
    rows = get_db().execute(
        """SELECT id, title, event_start_date, location, review_status, review_note,
                  registration_form_schema,
                  created_at, reviewed_at
           FROM events WHERE submitted_by_user_id = ?
           ORDER BY created_at DESC, id DESC""",
        (user_id,),
    ).fetchall()
    return [dict(row) for row in rows]


def review_event(event_id, status, reviewer_id, note=None):
    if status not in {"approved", "rejected"}:
        raise ValueError("Invalid event review status")
    cursor = get_db().execute(
        """UPDATE events SET review_status = ?, reviewed_by_user_id = ?,
                  reviewed_at = CURRENT_TIMESTAMP, review_note = ?
           WHERE id = ? AND LOWER(COALESCE(review_status, 'approved')) = 'pending'""",
        (status, reviewer_id, note, event_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


# ---------- users ----------

def _normalize_email(email):
    return (email or "").strip().lower() or None


def get_user(user_id):
    row = get_db().execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def get_user_by_email(email):
    row = get_db().execute(
        "SELECT * FROM users WHERE email = ?", (_normalize_email(email),)
    ).fetchone()
    return dict(row) if row else None


def save_email_verification(email, name, password_hash, code_hash, expires_at):
    get_db().execute(
        """INSERT INTO email_verifications
               (email, name, password_hash, code_hash, expires_at, attempts)
           VALUES (?, ?, ?, ?, ?, 0)
           ON CONFLICT(email) DO UPDATE SET
               name = excluded.name,
               password_hash = excluded.password_hash,
               code_hash = excluded.code_hash,
               expires_at = excluded.expires_at,
               attempts = 0,
               created_at = CURRENT_TIMESTAMP""",
        (_normalize_email(email), name, password_hash, code_hash, expires_at),
    )
    get_db().commit()


def get_email_verification(email):
    row = get_db().execute(
        "SELECT * FROM email_verifications WHERE email = ?",
        (_normalize_email(email),),
    ).fetchone()
    return dict(row) if row else None


def delete_email_verification(email):
    get_db().execute(
        "DELETE FROM email_verifications WHERE email = ?", (_normalize_email(email),)
    )
    get_db().commit()


def verify_email_signup(email, submitted_code_hash, now=None):
    """Verify a pending email signup and create or link its user account."""
    db = get_db()
    email = _normalize_email(email)
    now = now or datetime.now(timezone.utc).isoformat()
    row = db.execute(
        "SELECT * FROM email_verifications WHERE email = ?", (email,)
    ).fetchone()
    if row is None:
        return "missing", None
    if row["expires_at"] <= now:
        return "expired", None
    if row["attempts"] >= 5:
        return "locked", None
    if not hmac.compare_digest(row["code_hash"], submitted_code_hash):
        attempts = row["attempts"] + 1
        db.execute(
            "UPDATE email_verifications SET attempts = attempts + 1 WHERE email = ?",
            (email,),
        )
        db.commit()
        if attempts >= 5:
            return "locked", None
        return "invalid", None

    user = db.execute("SELECT id, password_hash FROM users WHERE email = ?", (email,)).fetchone()
    if user and user["password_hash"]:
        db.execute("DELETE FROM email_verifications WHERE email = ?", (email,))
        db.commit()
        return "already_registered", None

    if user:
        user_id = user["id"]
        db.execute(
            """UPDATE users SET name = COALESCE(name, ?), password_hash = ?,
                      email_verified = 1 WHERE id = ?""",
            (row["name"], row["password_hash"], user_id),
        )
    else:
        cursor = db.execute(
            """INSERT INTO users (email, name, password_hash, email_verified)
               VALUES (?, ?, ?, 1)""",
            (email, row["name"], row["password_hash"]),
        )
        user_id = cursor.lastrowid
    db.execute("DELETE FROM email_verifications WHERE email = ?", (email,))
    db.commit()
    return "verified", user_id


ORGANIZATION_PROFILE_FIELDS = (
    "name", "logo_path", "description", "official_address", "website", "email",
    "contact_number", "email_domain", "facebook", "instagram", "linkedin",
    "twitter", "youtube", "discord",
)


def get_organization(user_id):
    row = get_db().execute(
        "SELECT * FROM organizations WHERE user_id = ?", (user_id,)
    ).fetchone()
    return dict(row) if row else None


def get_organization_by_id(organization_id):
    row = get_db().execute(
        "SELECT * FROM organizations WHERE id = ?", (organization_id,)
    ).fetchone()
    return dict(row) if row else None


def list_pending_organizations():
    rows = get_db().execute(
        """SELECT o.*, u.name AS applicant_name, u.email AS applicant_email
           FROM organizations o JOIN users u ON u.id = o.user_id
           WHERE o.status = 'pending' ORDER BY o.created_at ASC, o.id ASC"""
    ).fetchall()
    return [dict(row) for row in rows]


def review_organization(organization_id, status, reviewer_id, note=None):
    if status not in {"approved", "rejected"}:
        raise ValueError("Invalid organization review status")
    cursor = get_db().execute(
        """UPDATE organizations SET status = ?, reviewed_by_user_id = ?,
                  reviewed_at = CURRENT_TIMESTAMP, review_note = ?,
                  updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'pending'""",
        (status, reviewer_id, note, organization_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def create_organization(user_id, organization):
    db = get_db()
    fields = (*ORGANIZATION_PROFILE_FIELDS, "verification_document_path")
    values = [organization.get(field) for field in fields]
    cursor = db.execute(
        f"INSERT INTO organizations (user_id, {', '.join(fields)}) "
        f"VALUES (?, {', '.join('?' for _ in fields)})",
        (user_id, *values),
    )
    db.execute("UPDATE users SET is_organization = 1 WHERE id = ?", (user_id,))
    db.commit()
    return cursor.lastrowid


def update_organization(user_id, organization):
    db = get_db()
    fields = ORGANIZATION_PROFILE_FIELDS
    assignments = ", ".join(f"{field} = ?" for field in fields)
    values = [organization.get(field) for field in fields]
    cursor = db.execute(
        f"UPDATE organizations SET {assignments}, updated_at = CURRENT_TIMESTAMP "
        "WHERE user_id = ?",
        (*values, user_id),
    )
    db.commit()
    return cursor.rowcount > 0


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
