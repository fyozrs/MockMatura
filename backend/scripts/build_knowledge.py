"""Index the team's study notes so the chatbot can quote them.

Reads backend/data/knowledge/makedonski-programa.txt (the matura program summary for Macedonian
language and literature, exported from the team's Google Doc as plain text), splits it
into section-sized chunks, embeds them and writes:

    backend/data/knowledge/makedonski.json   chunks: [{"section", "text"}]
    backend/data/knowledge/makedonski.npy    one embedding per chunk

Both are committed, so the deployed app has them without rebuilding.
Re-run after editing the notes:  python backend/scripts/build_knowledge.py
"""
import json
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ai"))
from rag import embed, save_tag  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent / "data" / "knowledge"
SOURCE = ROOT / "makedonski-programa.txt"
CHUNKS_OUT = ROOT / "makedonski.json"
VECTORS_OUT = ROOT / "makedonski.npy"

MAX_WORDS = 220
PART = re.compile(r"^(ЈАЗИК|ЛИТЕРАТУРА)\s*$")          # the two big parts
SECTION = re.compile(r"^\d+\.\s*[А-ЯЃЌЅЉЊЏЈ]")           # "5. ПРАВОПИС"
SUBSECTION = re.compile(r"^\d+\.\d+\.?\s")               # "5.1. Употреба на голема буква"


def chunks(text):
    part, section, sub = "", "", ""
    buf, out = [], []

    def flush():
        body = "\n".join(buf).strip()
        if len(body.split()) >= 8:
            title = " › ".join(x for x in (part, section, sub) if x)
            out.append({"section": title, "text": body})
        buf.clear()

    for raw in text.split("\n"):
        line = raw.strip()
        if not line:
            continue
        if PART.match(line):
            flush(); part, section, sub = line.title(), "", ""
            continue
        # "5. ПРАВОПИС (ортографија)": the heading word itself is in capitals
        is_section = SECTION.match(line) and re.sub(r"^\d+\.\s*", "", line).split(" ")[0].isupper()
        if is_section:
            flush(); section, sub = line, ""
            continue
        if SUBSECTION.match(line):
            flush(); sub = line.split(" - ")[0][:90]
        elif sum(len(b.split()) for b in buf) + len(line.split()) > MAX_WORDS:
            flush()
        buf.append(line)
    flush()
    return out


def main():
    items = chunks(SOURCE.read_text(encoding="utf-8"))
    texts = [f"{c['section']}\n{c['text']}" for c in items]
    vectors = np.concatenate([embed(texts[i:i + 32]) for i in range(0, len(texts), 32)])
    CHUNKS_OUT.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    np.save(VECTORS_OUT, vectors.astype(np.float32))
    save_tag(VECTORS_OUT)
    words = [len(c["text"].split()) for c in items]
    print(f"{len(items)} chunks, {min(words)}-{max(words)} words each, vectors {vectors.shape}")


if __name__ == "__main__":
    main()
