# Event recommendation embeddings

The indexer reads approved events from `backend/db/main.db`, generates vectors
through LangChain's Voyage AI integration with `voyage-4-large` (1024 dimensions
by default), and saves them in the persistent Chroma collection at
`chroma_db/omni_events` using cosine distance.

Set `VOYAGE_API_KEY` in the project-root `.env` or the environment. Run `main.py` to
rebuild the collection after adding or changing approved events. The website
embeds each user's query remotely and retrieves the three closest events from
the saved Chroma vectors. Organizer submissions are saved as pending in the
database; once approved, the app embeds the event with the same text builder and
stores it in Chroma. Rejection removes any indexed vector. Search also backfills
approved database events missing from Chroma after a transient indexing error.
Existing vectors from another embedding model are not compatible with Voyage
vectors.
