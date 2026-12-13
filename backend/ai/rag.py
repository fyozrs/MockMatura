"""Shared helpers: the OpenAI client, embeddings and retrieval over the saved index."""
import json
import os
import re
import time
from pathlib import Path

import sys

import numpy as np
import openai
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

# OpenAI settings (in .env locally, as environment values on RepoRun):
#   OPENAI_API_KEY      required
#   OPENAI_MODEL        chat and grading model, default gpt-4.1-mini
#   OPENAI_EMBED_MODEL  embeddings for the search indexes, default text-embedding-3-small
if not os.environ.get("OPENAI_API_KEY"):
    sys.exit("OPENAI_API_KEY is not set (add it to .env, or to the app's environment on RepoRun)")

# Each request may take up to 100 s; ask_model retries on top of that, and the server
# stops a script after 6 minutes in total.
client = OpenAI(api_key=os.environ["OPENAI_API_KEY"], timeout=100, max_retries=0)
CHAT_MODEL = os.environ.get("OPENAI_MODEL") or "gpt-4.1-mini"
EMBED_MODEL = os.environ.get("OPENAI_EMBED_MODEL") or "text-embedding-3-small"
EMBED_DIMENSIONS = 512  # same size as before; text-embedding-3 models can shorten their vectors

# Reasoning models count their thinking towards the limit, so it is generous;
# it only stops runaway replies.
MAX_TOKENS = 8192

# Some models (o-series, gpt-5) accept only the default temperature; after the first
# refusal requests are sent without it.
_send_temperature = True

# Errors worth another try: network, timeouts, rate limits and 5xx from the gateway
TRANSIENT = (openai.APIConnectionError, openai.APITimeoutError, openai.RateLimitError, openai.InternalServerError)


def log(msg):
    """Notes for the server log (stderr); stdout carries the answer."""
    print(msg, file=sys.stderr, flush=True)


def ask_model(messages, temperature, max_tokens=MAX_TOKENS, json_mode=False, retries=3):
    """One chat request with backoff on temporary errors. Returns (text, finish_reason)."""
    global _send_temperature
    extra = {"response_format": {"type": "json_object"}} if json_mode else {}
    for attempt in range(retries):
        if _send_temperature:
            extra["temperature"] = temperature
        else:
            extra.pop("temperature", None)
        try:
            reply = client.chat.completions.create(
                model=CHAT_MODEL, messages=messages, max_completion_tokens=max_tokens, **extra)
            choice = reply.choices[0]
            if choice.finish_reason == "length":
                log(f"model reply hit max_tokens ({max_tokens})")
            return choice.message.content or "", choice.finish_reason
        except openai.BadRequestError as e:
            if _send_temperature and "temperature" in str(e):
                log(f"{CHAT_MODEL} does not accept a temperature; using its default")
                _send_temperature = False
                continue
            raise
        except TRANSIENT as e:
            if attempt == retries - 1:
                raise
            wait = 2 * 2 ** attempt
            log(f"model request failed ({type(e).__name__}); retrying in {wait}s")
            time.sleep(wait)


def first_json(text):
    """The model may wrap the JSON in prose or ```json fences; take the outermost object."""
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("no JSON object in the model reply")
    return json.loads(text[start:end + 1])


def ask_json(system, prompt, field, keys, attempts=2):
    """Grading: asks for JSON at temperature 0 and checks that raw[field] has every key.
    A broken or incomplete reply is asked once more before giving up."""
    messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
    problem = ""
    for attempt in range(attempts):
        text, finish = ask_model(messages, temperature=0, json_mode=True)
        try:
            raw = first_json(text)
            got = raw.get(field)
            missing = [k for k in keys if not isinstance(got, dict) or k not in got]
            if not missing:
                return raw
            problem = f"missing {field}: {', '.join(missing)}"
        except ValueError as e:  # includes json.JSONDecodeError
            problem = f"unreadable JSON ({e})" + (" — reply was cut off" if finish == "length" else "")
        log(f"grading reply rejected, attempt {attempt + 1}: {problem}")
    raise RuntimeError(f"the model did not return a complete grade: {problem}")

DATA_DIR = Path(__file__).resolve().parent.parent / "data"  # backend/data
INDEX_DIR = DATA_DIR / "index"
VECTORS_FILE = INDEX_DIR / "vectors.npy"
CHUNKS_FILE = INDEX_DIR / "chunks.json"


def embedding_tag():
    """Written next to each saved set of vectors: vectors from another model can't be compared."""
    return {"model": EMBED_MODEL, "dimensions": EMBED_DIMENSIONS}


def save_tag(vectors_file):
    vectors_file.with_suffix(".model.json").write_text(json.dumps(embedding_tag()), encoding="utf-8")


def tag_matches(vectors_file):
    tag_file = vectors_file.with_suffix(".model.json")
    if tag_file.exists() and json.loads(tag_file.read_text(encoding="utf-8")) == embedding_tag():
        return True
    log(f"{vectors_file.name} was built with another embedding model; rebuild it to use it")
    return False


def embed(texts, retries=5):
    """Embed a list of texts, with backoff on errors."""
    for attempt in range(retries):
        try:
            resp = client.embeddings.create(model=EMBED_MODEL, input=texts, dimensions=EMBED_DIMENSIONS)
            return np.array([d.embedding for d in resp.data], dtype=np.float32)
        except Exception as e:
            if attempt == retries - 1:
                raise
            wait = 2 ** attempt
            log(f"embedding failed ({e}); retrying in {wait}s")
            time.sleep(wait)


def normalize(m):
    return m / np.linalg.norm(m, axis=-1, keepdims=True).clip(min=1e-12)


_index = None


def load_index():
    """Return (vectors, chunks), or None if no index has been built yet."""
    global _index
    if _index is None and VECTORS_FILE.exists() and CHUNKS_FILE.exists() and tag_matches(VECTORS_FILE):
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
    # "матура" and "испит" are in many questions, so they say nothing about which section fits
    return {w[:5] for w in words if len(w) >= 4 and w not in STOP and not w.startswith(("матур", "испит"))}


def load_notes():
    global _notes
    chunks_file, vectors_file = KNOWLEDGE_DIR / "makedonski.json", KNOWLEDGE_DIR / "makedonski.npy"
    if _notes is None and chunks_file.exists() and vectors_file.exists() and tag_matches(vectors_file):
        chunks = json.loads(chunks_file.read_text(encoding="utf-8"))
        _notes = (normalize(np.load(vectors_file)), chunks,
                  [stems(c["section"] + " " + c["text"]) for c in chunks])
    return _notes


def search_notes(question, q_vector=None, k=3):
    """Best-matching note sections: [{"section", "text", "score"}], best first.

    Score = embedding similarity + a bonus for the question's words that appear in the
    section, because embedding similarity alone can confuse e.g. maths and grammar terms.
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
