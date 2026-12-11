import json
import os
import sqlite3
import sys
import time
from pathlib import Path

import chromadb
from dotenv import load_dotenv
from langchain_voyageai import VoyageAIEmbeddings


sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATABASE_PATH = PROJECT_ROOT / "backend" / "db" / "main.db"
ENV_FILE = PROJECT_ROOT / ".env"
CHROMA_PATH = Path(__file__).resolve().parent / "chroma_db"
COLLECTION_NAME = "omni_events"
MODEL_NAME = "voyage-4-large"
EMBEDDING_SIZE = 1024
MAX_TOKENS_PER_REQUEST = 8000
SECONDS_BETWEEN_REQUESTS = 61


def _decode_json(value):
    if not value:
        return []
    try:
        decoded = json.loads(value)
    except (TypeError, ValueError):
        return [value]
    return decoded if isinstance(decoded, list) else [decoded]


def create_embedding_text(event):
    """Build searchable text from the event's descriptive database fields."""
    fields = {
        "Title": event.get("title"),
        "Tagline": event.get("tagline"),
        "Description": event.get("description"),
        "Topics": _decode_json(event.get("tags")),
        "Categories": _decode_json(event.get("type")),
        "Organizer": event.get("organizer"),
        "Location": ", ".join(filter(None, (
            event.get("venue_name"), event.get("venue_address"),
            event.get("city"), event.get("location"),
        ))),
        "Dates": ", ".join(filter(None, (
            event.get("start_date"), event.get("event_start_date"),
            event.get("end_date"), event.get("event_end_date"),
        ))),
        "Participation mode": event.get("participation_mode") or event.get("presence"),
        "Cost": " ".join(filter(None, (
            str(event.get("cost") or ""), str(event.get("pricing_type") or ""),
            str(event.get("currency") or ""), str(event.get("regular_price") or ""),
        ))),
        "Audience": event.get("audience"),
        "Experience level": event.get("experience_level"),
        "Skills": _decode_json(event.get("skills")),
        "Learning outcomes": _decode_json(event.get("outcomes")),
        "Certificate": event.get("certificate"),
        "Start and end times": " ".join(filter(None, (event.get("start_time"), event.get("end_time")))),
        "Registration deadline": event.get("registration_deadline") or event.get("registration_ends"),
        "Venue": " ".join(filter(None, (event.get("venue_name"), event.get("venue_address"), event.get("city")))),
        "Online platform": event.get("online_platform"),
        "Payment instructions": event.get("payment_instructions"),
        "Add-ons": event.get("addons_description"),
        "Meals and accommodation": event.get("meals_accommodation"),
        "Organizer description": event.get("organizer_description"),
        "Eligibility": event.get("eligibility"),
        "What to bring": event.get("bring_items"),
        "Prerequisites": event.get("prerequisites"),
        "Rules": event.get("rules"),
        "Refund policy": event.get("refund_policy"),
        "Important notes": event.get("important_notes"),
        "FAQs": " ".join(
            f"{question}: {answer}"
            for question, answer in zip(
                _decode_json(event.get("faq_question")),
                _decode_json(event.get("faq_answer")),
            )
            if question or answer
        ),
    }
    return "\n".join(
        f"{label}: {', '.join(map(str, value)) if isinstance(value, list) else value}"
        for label, value in fields.items()
        if value
    )


def event_to_payload(event):
    """Convert a database row to the source shape expected by the web layer."""
    return {
        "id": event["id"],
        "title": event.get("title"),
        "location": event.get("location"),
        "event_date": {
            "start": event.get("event_start_date") or event.get("start_date"),
            "end": event.get("event_end_date") or event.get("end_date"),
        },
        "registration_ends": event.get("registration_ends") or event.get("registration_deadline"),
        "organizer": event.get("organizer"),
        "cost": event.get("cost") or event.get("regular_price"),
        "presence": event.get("presence") or event.get("participation_mode"),
        "tags": _decode_json(event.get("tags")),
        "description": event.get("description"),
        "url_to_the_registration": event.get("url_to_the_registration"),
        "image_url": event.get("image_url") or event.get("banner"),
        "type": _decode_json(event.get("type")),
        "event_url": event.get("event_url"),
        "status": event.get("status"),
    }


def _load_events():
    """Load the same approved event rows shown by the website."""
    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            "SELECT * FROM events "
            "WHERE LOWER(COALESCE(review_status, 'approved')) = 'approved' "
            "ORDER BY id"
        ).fetchall()

    events = []
    documents = []
    ids = []
    for row in rows:
        event = dict(row)
        events.append(event_to_payload(event))
        documents.append(create_embedding_text(event))
        ids.append(str(event["id"]))

    return events, documents, ids


def main():
    load_dotenv(dotenv_path=ENV_FILE)
    voyage_api_key = os.getenv("VOYAGE_API_KEY")
    if not voyage_api_key:
        raise RuntimeError(f"VOYAGE_API_KEY must be set in {ENV_FILE} or the environment.")

    events, documents, ids = _load_events()
    if not events:
        raise RuntimeError(f"No approved events found in {DATABASE_PATH}.")

    print(f"Loaded {len(events)} approved events from the website database.")
    print(f"Generating embeddings with Voyage AI model {MODEL_NAME}...")
    embedding_model = VoyageAIEmbeddings(
        model=MODEL_NAME,
        voyage_api_key=voyage_api_key,
    )
    batches = []
    batch = []
    batch_tokens = 0
    for document in documents:
        token_count = embedding_model._client.count_tokens(
            [document], model=MODEL_NAME
        )
        if batch and batch_tokens + token_count > MAX_TOKENS_PER_REQUEST:
            batches.append(batch)
            batch = []
            batch_tokens = 0
        batch.append(document)
        batch_tokens += token_count
    if batch:
        batches.append(batch)

    embeddings = []
    for batch_index, batch in enumerate(batches, start=1):
        print(f"Embedding batch {batch_index}/{len(batches)} ({len(batch)} events)...")
        embeddings.extend(embedding_model.embed_documents(batch))
        if batch_index < len(batches):
            print(f"Waiting {SECONDS_BETWEEN_REQUESTS}s for Voyage AI rate limits...")
            time.sleep(SECONDS_BETWEEN_REQUESTS)

    if len(embeddings[0]) != EMBEDDING_SIZE:
        raise ValueError(
            f"Expected {EMBEDDING_SIZE}-dimensional vectors, got {len(embeddings[0])}."
        )

    # Keep any existing index intact until all remote embeddings have succeeded.
    client = chromadb.PersistentClient(path=str(CHROMA_PATH))
    if COLLECTION_NAME in {collection.name for collection in client.list_collections()}:
        client.delete_collection(COLLECTION_NAME)
    collection = client.create_collection(
        name=COLLECTION_NAME,
        metadata={
            "hnsw:space": "cosine",
            "embedding_model": MODEL_NAME,
            "review_status_filter_version": 1,
        },
    )
    collection.add(
        ids=ids,
        embeddings=embeddings,
        documents=documents,
        metadatas=[
            {
                "event": json.dumps(event, ensure_ascii=False),
                "review_status": "approved",
            }
            for event in events
        ],
    )
    print(f"Saved {collection.count()} event embeddings in {CHROMA_PATH}.")


if __name__ == "__main__":
    main()
