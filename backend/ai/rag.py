"""Shared helpers: the LiteLLM client, embeddings and retrieval over the saved index."""
import json
import os
import re
import time
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

client = OpenAI(base_url=os.environ["LITELLM_BASE_URL"], api_key=os.environ["LITELLM_API_KEY"])
EMBED_MODEL = "qwen3-embedding-0.6b"

DATA_DIR = Path(__file__).resolve().parent.parent / "data"  # backend/data
INDEX_DIR = DATA_DIR / "index"
VECTORS_FILE = INDEX_DIR / "vectors.npy"
CHUNKS_FILE = INDEX_DIR / "chunks.json"


def embed(texts, retries=5):
    """Embed a list of texts. One request at a time, with backoff (the model is shared)."""
    for attempt in range(retries):
        try:
            resp = client.embeddings.create(model=EMBED_MODEL, input=texts)
            return np.array([d.embedding for d in resp.data], dtype=np.float32)
        except Exception as e:
            if attempt == retries - 1:
                raise
            wait = 2 ** attempt
            print(f"embedding failed ({e}); retrying in {wait}s", flush=True)
            time.sleep(wait)


def normalize(m):
    return m / np.linalg.norm(m, axis=-1, keepdims=True).clip(min=1e-12)


_index = None


def load_index():
    """Return (vectors, chunks), or None if no index has been built yet."""
    global _index
    if _index is None and VECTORS_FILE.exists() and CHUNKS_FILE.exists():
        vectors = normalize(np.load(VECTORS_FILE))
        chunks = json.loads(CHUNKS_FILE.read_text(encoding="utf-8"))
        _index = (vectors, chunks)
    return _index


def retrieve(question, k=4, q_vector=None):
    """Return the k chunks most similar to the question: [{"text", "score"}]."""
    index = load_index()
    if index is None:
        return []
    vectors, chunks = index
    q = normalize(q_vector if q_vector is not None else embed([question])[0])
    scores = vectors @ q
    top = np.argsort(scores)[::-1][:k]
    return [{"text": chunks[i], "score": float(scores[i])} for i in top]


# ---------- Team study notes (backend/data/knowledge/) ----------
KNOWLEDGE_DIR = DATA_DIR / "knowledge"
_notes = None
STOP = set("што кој која кое кои како кога каде зошто дали има нема е се на во за од со до и или а но да не ли го ја ги ми ти му ѝ дај пример објасни колку сите тоа оваа овој многу може треба мене".split())


def stems(text):
    """Rough Macedonian word stems: lowercase words of 4+ letters, cut to 5 letters."""
    words = re.findall(r"[а-шѓѕјљњќџa-z]+", text.lower())
    return {w[:5] for w in words if len(w) >= 4 and w not in STOP}


def load_notes():
    global _notes
    chunks_file, vectors_file = KNOWLEDGE_DIR / "makedonski.json", KNOWLEDGE_DIR / "makedonski.npy"
    if _notes is None and chunks_file.exists() and vectors_file.exists():
        chunks = json.loads(chunks_file.read_text(encoding="utf-8"))
        _notes = (normalize(np.load(vectors_file)), chunks,
                  [stems(c["section"] + " " + c["text"]) for c in chunks])
    return _notes


def search_notes(question, q_vector=None, k=3):
    """Best-matching note sections: [{"section", "text", "score"}], best first.

    Score = embedding similarity + a bonus for the question's words that appear in the
    section, because the small embedding model alone confuses e.g. maths and grammar terms.
    """
    notes = load_notes()
    if notes is None:
        return []
    vectors, chunks, chunk_stems = notes
    q = normalize(q_vector if q_vector is not None else embed([question])[0])
    q_stems = stems(question)
    sim = vectors @ q
    overlap = np.array([len(q_stems & cs) / max(1, len(q_stems)) for cs in chunk_stems])
    score = sim + 0.35 * overlap
    top = np.argsort(score)[::-1][:k]
    return [{**chunks[i], "score": float(score[i]), "sim": float(sim[i]), "overlap": float(overlap[i])} for i in top]
