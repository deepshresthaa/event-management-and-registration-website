import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path

import chromadb
from dotenv import load_dotenv

from sentence_transformers import SentenceTransformer
from groq import Groq


sys.stdout.reconfigure(encoding="utf-8", errors="replace")

load_dotenv()

GROQ_API_KEY=os.getenv("GROQ_API_KEY")

DATA_FILE = Path(__file__).resolve().parents[2] / "data" / "all_events.json"
CHROMA_PATH = Path(__file__).resolve().parent / "chroma_db"


@dataclass
class SearchResult:
    score: float
    payload: dict


def create_embedding_text(event):
    title = event.get("title", "")
    description = event.get("description", "")

    tags = ", ".join(event.get("tags") or [])
    event_types = ", ".join(event.get("type") or [])
    location=event.get("location",None)
    date=event.get()

    text = f"""
    {title}

    Event description: {description}

    Topics: {tags}

    Event categories: {event_types}
    """

    return text.strip()


##------------connect to chromadb-------------
client=chromadb.PersistentClient(path=str(CHROMA_PATH))

print("Connected to ChromaDB!")


## ------------create chromadb collection------------

collection_name="omni_events"
embedding_size=384

# delete collection if it already exists
if collection_name in {collection.name for collection in client.list_collections()}:
    print(f"Deleting existing collection: {collection_name}")
    client.delete_collection(collection_name)

# Create collection
collection=client.create_collection(
    name=collection_name,
    metadata={"hnsw:space": "cosine"},
)

print(f"Create collection: {collection_name}")
print(f"Vector size: {embedding_size}")
print("Distance: COSINE")


### ---------------LOAD KNOWLEDGE-----------

with DATA_FILE.open("r", encoding="utf-8") as event_file:
    events=json.load(event_file)

documents=[create_embedding_text(event) for event in events]

print(f"Loaded {len(documents)} documents")
# print(documents)

### --------------------Create Embeddings------------------

print("Loading embedding model")
embedding_model=SentenceTransformer("all-MiniLM-L6-v2")
print("Embedding model ready!")

embeddings=embedding_model.encode(documents)

print(f"Generated {len(embeddings)} embeddings")
print(f"Embedding size: {len(embeddings[0])}")

if len(embeddings[0]) != embedding_size:
    raise ValueError(
        f"Expected {embedding_size}-dimensional embeddings, "
        f"but the model generated {len(embeddings[0])}"
    )


### --------------upload to chromadb------------

collection.add(
    ids=[str(i + 1) for i in range(len(events))],
    embeddings=[embedding.tolist() for embedding in embeddings],
    documents=documents,
    metadatas=[
        {
            "text": documents[i],
            "event": json.dumps(events[i], ensure_ascii=False),
        }
        for i in range(len(events))
    ],
)

print(f"Uploaded {len(events)} documents to ChromaDB!!")
