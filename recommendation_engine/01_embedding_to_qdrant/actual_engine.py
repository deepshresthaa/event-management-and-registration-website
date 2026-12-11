import argparse
import json
import math
import sqlite3
import sys
import time
from pathlib import Path

import chromadb
from langchain_voyageai import VoyageAIEmbeddings
from main import (
    DATABASE_PATH,
    MAX_TOKENS_PER_REQUEST,
    MODEL_NAME,
    SECONDS_BETWEEN_REQUESTS,
    _load_events,
    create_embedding_text,
    event_to_payload,
)


CHROMA_PATH = Path(__file__).resolve().parent / "chroma_db"
COLLECTION_NAME = "omni_events"
MINIMUM_SIMILARITY = 0.4

_embedding_model = None
_collection = None


def _get_embedding_model():
    global _embedding_model
    if _embedding_model is None:
        _embedding_model = VoyageAIEmbeddings(model=MODEL_NAME)
    return _embedding_model


def _get_collection():
    global _collection
    if _collection is None:
        client = chromadb.PersistentClient(path=str(CHROMA_PATH))
        _collection = client.get_collection(name=COLLECTION_NAME)
        _ensure_review_status_metadata(_collection)
    return _collection


def _ensure_review_status_metadata(collection):
    """Migrate older indexed records so pending submissions can be filtered."""
    if (collection.metadata or {}).get("review_status_filter_version") == 1:
        return

    with sqlite3.connect(DATABASE_PATH) as connection:
        status_by_id = {
            str(event_id): status
            for event_id, status in connection.execute(
                "SELECT id, LOWER(COALESCE(review_status, 'approved')) FROM events"
            )
        }

    stored = collection.get(include=["metadatas"])
    ids = stored.get("ids", [])
    metadatas = stored.get("metadatas", [])
    if ids:
        updated_metadatas = []
        for event_id, metadata in zip(ids, metadatas):
            updated = dict(metadata or {})
            updated["review_status"] = status_by_id.get(
                event_id, updated.get("review_status", "approved")
            )
            updated_metadatas.append(updated)
        collection.update(ids=ids, metadatas=updated_metadatas)

    # Chroma treats hnsw:space as immutable and rejects it in modify calls,
    # even when the value is unchanged. Only pass mutable collection metadata.
    mutable_metadata = {
        key: value
        for key, value in (collection.metadata or {}).items()
        if key != "hnsw:space"
    }
    mutable_metadata["review_status_filter_version"] = 1
    collection.modify(metadata=mutable_metadata)


def sync_event_embedding(event_id, review_status):
    """Upsert a submission, publish it on approval, or remove a rejection."""
    if review_status not in {"pending", "approved", "rejected"}:
        raise ValueError("Invalid event review status.")

    collection = _get_collection()
    event_id = str(event_id)
    if review_status == "rejected":
        collection.delete(ids=[event_id])
        return {"id": event_id, "status": "removed"}

    stored = collection.get(ids=[event_id], include=["metadatas"])
    if stored.get("ids"):
        metadata = dict((stored.get("metadatas") or [{}])[0] or {})
        metadata["review_status"] = review_status
        collection.update(ids=[event_id], metadatas=[metadata])
        return {"id": event_id, "status": review_status, "embedded": False}

    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            "SELECT * FROM events WHERE id = ?", (int(event_id),)
        ).fetchone()
    if row is None:
        raise ValueError(f"Event {event_id} was not found in the database.")

    event = dict(row)
    document = create_embedding_text(event)
    embedding = _get_embedding_model().embed_documents([document])[0]
    payload = event_to_payload(event)
    collection.upsert(
        ids=[event_id],
        embeddings=[embedding],
        documents=[document],
        metadatas=[{
            "event": json.dumps(payload, ensure_ascii=False),
            "review_status": review_status,
        }],
    )
    return {"id": event_id, "status": review_status, "embedded": True}


def _sync_missing_approved_events(collection):
    """Backfill approved database events absent from Chroma after transient failures."""
    stored = collection.get(include=["metadatas"])
    stored_status = {
        event_id: (metadata or {}).get("review_status")
        for event_id, metadata in zip(
            stored.get("ids", []), stored.get("metadatas", [])
        )
    }
    events, documents, ids = _load_events()
    missing = [
        (event, document, event_id)
        for event, document, event_id in zip(events, documents, ids)
        if stored_status.get(event_id) != "approved"
    ]
    if not missing:
        return

    embedding_model = _get_embedding_model()
    batches = []
    batch = []
    batch_tokens = 0
    for event, document, event_id in missing:
        token_count = embedding_model._client.count_tokens(
            [document], model=MODEL_NAME
        )
        if batch and batch_tokens + token_count > MAX_TOKENS_PER_REQUEST:
            batches.append(batch)
            batch = []
            batch_tokens = 0
        batch.append((event, document, event_id))
        batch_tokens += token_count
    if batch:
        batches.append(batch)

    for batch_index, batch in enumerate(batches, start=1):
        documents = [item[1] for item in batch]
        embeddings = embedding_model.embed_documents(documents)
        collection.upsert(
            ids=[item[2] for item in batch],
            embeddings=embeddings,
            documents=documents,
            metadatas=[
                {
                    "event": json.dumps(item[0], ensure_ascii=False),
                    "review_status": "approved",
                }
                for item in batch
            ],
        )
        if batch_index < len(batches):
            time.sleep(SECONDS_BETWEEN_REQUESTS)


def search_events(query, top_k=3, min_similarity=MINIMUM_SIMILARITY):
    query = query.strip()
    if not query:
        raise ValueError("Search query cannot be empty.")
    if top_k < 1:
        raise ValueError("top_k must be at least 1.")
    if not -1.0 <= min_similarity <= 1.0:
        raise ValueError("min_similarity must be between -1 and 1.")

    collection = _get_collection()
    _sync_missing_approved_events(collection)
    query_embedding = _get_embedding_model().embed_query(query)
    stored = collection.get(
        where={"review_status": "approved"},
        include=["metadatas", "documents", "embeddings"],
    )
    if not stored.get("ids"):
        return []

    matches = []
    query_norm = math.sqrt(sum(value * value for value in query_embedding))
    for metadata, document, embedding in zip(
        stored["metadatas"], stored["documents"], stored["embeddings"]
    ):
        event_json = metadata.get("event")
        if not event_json:
            raise ValueError("Chroma result is missing its event payload.")

        event_norm = math.sqrt(sum(value * value for value in embedding))
        score = (
            sum(left * right for left, right in zip(query_embedding, embedding))
            / (query_norm * event_norm)
            if query_norm and event_norm
            else 0.0
        )

        matches.append({
            "event": json.loads(event_json),
            "score": score,
            "document": document,
        })

    matches = [match for match in matches if match["score"] >= min_similarity]
    matches.sort(key=lambda match: match["score"], reverse=True)
    return matches[:top_k]


def search_event_context(event_id, query):
    """Find the cosine match for one event's stored vector, without crossing events."""
    collection = _get_collection()
    stored = collection.get(ids=[str(event_id)], include=["documents", "embeddings", "metadatas"])
    if not stored.get("ids") or (stored.get("metadatas") or [{}])[0].get("review_status") != "approved":
        return ""
    query_vector = _get_embedding_model().embed_query(query)
    document_vector = stored["embeddings"][0]
    query_norm = math.sqrt(sum(value * value for value in query_vector))
    document_norm = math.sqrt(sum(value * value for value in document_vector))
    score = (
        sum(left * right for left, right in zip(query_vector, document_vector))
        / (query_norm * document_norm)
        if query_norm and document_norm else 0.0
    )
    if score < 0.1:
        return ""
    return json.dumps({"cosine_similarity": round(score, 4), "event_details": stored["documents"][0]}, ensure_ascii=False)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--query")
    action.add_argument("--sync-event", type=int)
    parser.add_argument(
        "--review-status",
        choices=("pending", "approved", "rejected"),
        default="pending",
    )
    parser.add_argument("--top-k", type=int, default=3)
    parser.add_argument("--min-similarity", type=float, default=MINIMUM_SIMILARITY)
    parser.add_argument("--event-context-event-id", type=int)
    args = parser.parse_args()

    if args.sync_event is not None:
        result = sync_event_embedding(args.sync_event, args.review_status)
    elif args.event_context_event_id is not None:
        result = search_event_context(args.event_context_event_id, args.query)
    else:
        result = search_events(args.query, args.top_k, args.min_similarity)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
