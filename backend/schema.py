import sqlite3

conn = sqlite3.connect("./db/main.db")
cursor = conn.cursor()

cursor.execute("""
    CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT,
        registration_start_date TEXT NOT NULL,
        registration_end_date TEXT NOT NULL,
        event_start_date TEXT NOT NULL,
        event_end_date TEXT NOT NULL
    )
""")

cursor.execute("""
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