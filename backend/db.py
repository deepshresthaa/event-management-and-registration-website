import json
import sqlite3
from pathlib import Path

from flask import g

# Resolve relative to this file so it works no matter where you run the server from.
DB_PATH = Path(__file__).resolve().parent / "db" / "main.db"

PREFERENCE_FIELDS = ["interests", "skills", "goals", "event_categories", "participation_mode"]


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
    """Create tables if they don't exist (replaces running schema.py by hand)."""
    conn = _connect()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT,
            registration_start_date TEXT NOT NULL,
            registration_end_date TEXT NOT NULL,
            event_start_date TEXT NOT NULL,
            event_end_date TEXT NOT NULL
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
    conn.commit()
    conn.close()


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