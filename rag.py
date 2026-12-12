"""Shared helpers: the LiteLLM client, embeddings and retrieval over the saved index."""
import json
import os
import time
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

client = OpenAI(base_url=os.environ["LITELLM_BASE_URL"], api_key=os.environ["LITELLM_API_KEY"])
EMBED_MODEL = "qwen3-embedding-0.6b"

INDEX_DIR = Path(__file__).parent / "data" / "index"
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


def retrieve(question, k=4):
    """Return the k chunks most similar to the question: [{"text", "score"}]."""
    index = load_index()
    if index is None:
        return []
    vectors, chunks = index
    q = normalize(embed([question])[0])
    scores = vectors @ q
    top = np.argsort(scores)[::-1][:k]
    return [{"text": chunks[i], "score": float(scores[i])} for i in top]
