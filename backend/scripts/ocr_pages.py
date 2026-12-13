"""Transcribe exam PDF pages with the dots.mocr vision model (for math formulas).

    python backend/scripts/ocr_pages.py backend/data/exams/raw/matematika-2025-jun.pdf [--first 3] [--only 5]

Writes backend/data/exams/ocr/<pdf name>/page-NN.md and skips pages already done,
so it can be stopped and restarted. One request at a time (shared model).
"""
import argparse
import base64
import sys
import time
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ai"))
from rag import client  # noqa: E402

PROMPT = (
    "Transcribe this Macedonian state matura exam page exactly, in Macedonian Cyrillic. "
    "Keep question numbers, answer options (А, Б, В, Г) and point values. "
    "Write every mathematical expression in LaTeX between $ signs. "
    "Describe figures or graphs briefly in square brackets. Output only the transcription."
)


def ocr_page(png_bytes, retries=5):
    b64 = base64.b64encode(png_bytes).decode()
    for attempt in range(retries):
        try:
            r = client.chat.completions.create(
                model="dots.mocr",
                messages=[{"role": "user", "content": [
                    {"type": "text", "text": PROMPT},
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                ]}],
                max_tokens=8192,
            )
            return r.choices[0].message.content or ""
        except Exception as e:
            if attempt == retries - 1:
                raise
            wait = 2 ** (attempt + 1)
            print(f"  retry in {wait}s: {e}", flush=True)
            time.sleep(wait)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--first", type=int, default=3, help="first page to transcribe (1-based); 1-2 are cover/instructions")
    ap.add_argument("--only", type=int, help="transcribe just this page")
    args = ap.parse_args()

    pdf = Path(args.pdf)
    out = Path(__file__).resolve().parent.parent / "data" / "exams" / "ocr" / pdf.stem
    out.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf)
    pages = [args.only] if args.only else range(args.first, doc.page_count + 1)

    for n in pages:
        target = out / f"page-{n:02d}.md"
        if target.exists():
            continue
        t0 = time.time()
        png = doc[n - 1].get_pixmap(dpi=150).tobytes("png")
        text = ocr_page(png)
        target.write_text(text, encoding="utf-8")
        print(f"{pdf.stem} page {n}/{doc.page_count}: {len(text)} chars, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
