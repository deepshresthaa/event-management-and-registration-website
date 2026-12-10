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

conn.commit()
conn.close()