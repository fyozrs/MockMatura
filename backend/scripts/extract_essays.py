"""Add the essay task (question 27) of each Macedonian matura test to its exam JSON.

The essay is not in the answer key, so build_exams.py drops it. Here it is read
straight from the test PDF's text layer: "27 Избери една тема и:" followed by
general instructions and two topics ("Тема 1:", "Тема 2:"), each with guidance.

Usage:  python backend/scripts/extract_essays.py            (all backend/data/exams/raw/makedonski-*.pdf)
"""
import glob
import json
import os
import re

import pymupdf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "exams", "raw")
EXAMS = os.path.join(ROOT, "data", "exams")
BULLET = re.compile(r"^\s*[-•]\s+", re.M)


def unwrap(text):
    """Join PDF line wraps: 'дис-\\nтанца' -> 'дистанца', other breaks -> spaces."""
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    text = re.sub(r"\s*\n\s*", " ", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def bullets(block):
    """Split a block on '- ' / '• ' line starts, keeping each point as one line."""
    parts = BULLET.split("\n" + block)
    return [unwrap(p) for p in parts if unwrap(p)]


def essay_from_pdf(path):
    doc = pymupdf.open(path)
    start = next((i for i, p in enumerate(doc) if "Избери една тема" in p.get_text()), None)
    if start is None:
        return None
    # The task may run onto the next page; stop at the ruled writing lines
    text = "\n".join(doc[i].get_text() for i in range(start, min(start + 2, len(doc))))
    text = text[text.index("Избери една тема"):]
    text = re.split(r"_{10,}", text)[0]
    # Drop page headers like "010101251-Ј\n23\n5\n"
    text = re.sub(r"\n\d{9}-\S+\n\d+\n\d+\n", "\n", text)

    points = int(re.search(r"(\d+)\s*поени\s*\n\s*27", doc[start].get_text()).group(1))
    words = re.search(r"од (\d+) до (\d+) збора", text)

    head, *topic_blocks = re.split(r"\n?Тема \d+:\s*", text)
    instructions = []
    for item in bullets(head.split(":", 1)[1]):  # after "Избери една тема и:"
        instructions += [s.strip().rstrip(";").strip() for s in item.split("; ") if s.strip()]

    topics = []
    for block in topic_blocks:
        m = BULLET.search(block)
        title, rest = (block[: m.start()], block[m.start():]) if m else (block, "")
        topics.append({"title": unwrap(title), "guidance": bullets(rest)})

    return {
        "n": 27,
        "points": points,
        "min_words": int(words.group(1)) if words else None,
        "max_words": int(words.group(2)) if words else None,
        "task": "Избери една тема и напиши текст.",
        "instructions": instructions,
        "topics": topics,
    }


def main():
    for pdf in sorted(glob.glob(os.path.join(RAW, "makedonski-20??-???.pdf"))):
        exam_id = os.path.splitext(os.path.basename(pdf))[0]
        json_path = os.path.join(EXAMS, exam_id + ".json")
        if not os.path.exists(json_path):
            print(f"{exam_id}: no exam JSON, skipped")
            continue
        essay = essay_from_pdf(pdf)
        if not essay or len(essay["topics"]) < 1:
            print(f"{exam_id}: no essay task found")
            continue
        with open(json_path, encoding="utf-8") as f:
            exam = json.load(f)
        exam["essay"] = essay
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(exam, f, ensure_ascii=False, indent=1)  # same layout as build_exams.py
        print(f"{exam_id}: {len(essay['topics'])} topics, {essay['points']} points, "
              f"{essay['min_words']}-{essay['max_words']} words, {len(essay['instructions'])} instructions")


if __name__ == "__main__":
    main()
