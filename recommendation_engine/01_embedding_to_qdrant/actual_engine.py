import argparse
import json
import sys
from pathlib import Path

import chromadb
from sentence_transformers import SentenceTransformer


CHROMA_PATH = Path(__file__).resolve().parent / "chroma_db"
COLLECTION_NAME = "omni_events"
MODEL_NAME = "all-MiniLM-L6-v2"
MINIMUM_SIMILARITY = 0.5

_embedding_model = None
_collection = None


def _get_embedding_model():
    global _embedding_model
    if _embedding_model is None:
        _embedding_model = SentenceTransformer(MODEL_NAME)
    return _embedding_model


def _get_collection():
    global _collection
    if _collection is None:
        client = chromadb.PersistentClient(path=str(CHROMA_PATH))
        _collection = client.get_collection(name=COLLECTION_NAME)
    return _collection


def select_relevant_matches(matches):
    if not matches or matches[0]["score"] <= MINIMUM_SIMILARITY:
        return []
    if len(matches) == 1:
        return matches

    gaps = [
        matches[index]["score"] - matches[index + 1]["score"]
        for index in range(len(matches) - 1)
    ]
    largest_gap = max(gaps)
    gap_index = gaps.index(largest_gap)

    # Keep events above the first largest consecutive-score drop and above
    # the minimum similarity floor.
    return [
        match
        for match in matches[:gap_index + 1]
        if match["score"] > MINIMUM_SIMILARITY
    ]


def search_events(query, top_k=10):
    query = query.strip()
    if not query:
        raise ValueError("Search query cannot be empty.")
    if top_k < 1:
        raise ValueError("top_k must be at least 1.")

    query_embedding = _get_embedding_model().encode(
        query,
        normalize_embeddings=True,
    ).tolist()
    collection = _get_collection()

    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(top_k, collection.count()),
        include=["metadatas", "documents", "distances"],
    )

    matches = []
    for metadata, document, distance in zip(
        results["metadatas"][0],
        results["documents"][0],
        results["distances"][0],
    ):
        event_json = metadata.get("event")
        if not event_json:
            raise ValueError("Chroma result is missing its event payload.")

        matches.append({
            "event": json.loads(event_json),
            "score": 1 - distance,
            "document": document,
        })

    return select_relevant_matches(matches)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser()
    parser.add_argument("--query", required=True)
    parser.add_argument("--top-k", type=int, default=10)
    args = parser.parse_args()

    print(json.dumps(search_events(args.query, args.top_k), ensure_ascii=False))


if __name__ == "__main__":
    main()