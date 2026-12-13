"""Build the search index from the Macedonian corpus on Hugging Face.

Streams LVSTCK/macedonian-corpus-cleaned-dedup (CC BY 4.0) without downloading all of it,
keeps only passages that mention matura topics, splits them into chunks, embeds them and
saves everything to backend/data/index/.

    python backend/ai/build_index.py                  # default: up to 2000 chunks
    python backend/ai/build_index.py --max-chunks 300 # quick test
"""
import argparse
import json
import os
import sys

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
sys.stdout.reconfigure(encoding="utf-8")

import numpy as np
from datasets import load_dataset

from rag import CHUNKS_FILE, INDEX_DIR, VECTORS_FILE, embed, save_tag

DATASET = "LVSTCK/macedonian-corpus-cleaned-dedup"

# A passage is kept if it contains any of these words. Edit to match your matura subject.
KEYWORDS = [
    # Македонски јазик и литература
    "Конески", "Рацин", "Мисирков", "Миладинов", "Шопов", "Јаневски", "Мацедонски",
    "роман", "поема", "поезија", "раскажувач", "лирска", "епска", "книжевност",
    "именка", "глагол", "придавка", "правопис", "граматика", "реченица",
    # Математика
    "равенка", "функција", "логаритам", "триаголник", "питагор", "интеграл",
    "извод", "веројатност", "геометрија", "алгебра", "полином",
]

CHUNK_WORDS = 250    # words per chunk
MIN_WORDS = 60       # skip shorter leftovers
BATCH = 32           # chunks per embedding request


def chunk(text):
    words = text.split()
    for i in range(0, len(words), CHUNK_WORDS):
        piece = words[i:i + CHUNK_WORDS]
        if len(piece) >= MIN_WORDS:
            yield " ".join(piece)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-chunks", type=int, default=2000)
    ap.add_argument("--max-rows", type=int, default=500_000, help="stop scanning after this many rows")
    args = ap.parse_args()

    keywords = [k.lower() for k in KEYWORDS]
    ds = load_dataset(DATASET, split="train", streaming=True)

    chunks, seen = [], set()
    for n, row in enumerate(ds):
        if n >= args.max_rows or len(chunks) >= args.max_chunks:
            break
        if n % 10_000 == 0:
            print(f"scanned {n} rows, kept {len(chunks)} chunks", flush=True)
        for c in chunk(row["text"]):
            low = c.lower()
            if any(k in low for k in keywords) and c not in seen:
                seen.add(c)
                chunks.append(c)
    chunks = chunks[:args.max_chunks]
    print(f"kept {len(chunks)} chunks; embedding…", flush=True)

    vectors = []
    for i in range(0, len(chunks), BATCH):
        vectors.append(embed(chunks[i:i + BATCH]))
        print(f"embedded {min(i + BATCH, len(chunks))}/{len(chunks)}", flush=True)

    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    np.save(VECTORS_FILE, np.vstack(vectors))
    save_tag(VECTORS_FILE)
    CHUNKS_FILE.write_text(json.dumps(chunks, ensure_ascii=False), encoding="utf-8")
    print(f"saved index to {INDEX_DIR}")


if __name__ == "__main__":
    main()
