"""Step 1 of 2: read a matura test and its answer key into a general JSON, with no language model.

    python backend/scripts/pdf_to_json.py                       # every test in backend/data/exams/raw
    python backend/scripts/pdf_to_json.py makedonski-2025-jun   # just one

Reads:
  - Macedonian and English tests: the text layer of backend/data/exams/raw/<test>.pdf
  - math tests: backend/data/exams/ocr/<test>/page-NN.md (the PDFs draw formulas as
    graphics, so their text layer has no formulas; make these with ocr_pages.py)
  - answer keys: keys_pdf/<test>-kluch.pdf (Macedonian), raw/<test>-kluch.docx (English),
    ocr/<test>-kluch/page-NN.md (math)

Writes backend/data/exams/general/<test>.json: the test as found in the documents, split into
tasks, questions, options and reading texts, plus the key's answers by question number.
It does not decide question types or topics: json_to_exam.py (step 2) does that.
Anything it could not place is listed under "warnings", so it can be checked by hand.
"""
import html
import json
import re
import sys
import zipfile
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
EXAMS = ROOT / "data" / "exams"
RAW, OCR, KEYS_PDF = EXAMS / "raw", EXAMS / "ocr", EXAMS / "keys_pdf"
OUT = EXAMS / "general"

# Option letters as printed: Cyrillic in Macedonian and math tests (sometimes a Latin A slips in),
# Latin in English tests. Normalised to one alphabet per subject.
CYR = "АБВГ"
LAT = "ABCD"
TO_CYR = {"A": "А", "B": "Б", "C": "В", "D": "Г", "V": "В", "G": "Г"}
OPTION = re.compile(r"^\$?([АБВГABCD])\$?[.)]\s*(.*)$")  # "А.", "A)", OCR's "$A$."
POINTS = re.compile(r"^(\d+)\s*(поен|поени|point|points)\.?$", re.I)
HEADER_CODE = re.compile(r"^\d{6,}-[ЈJAА]$")


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def fix_latex(s):
    """OCR sometimes doubles the backslash of a command (\\\\frac -> \\frac). A real line break
    "\\\\" in a system of equations is followed by a space, so it stays."""
    return re.sub(r"\\\\(?=[A-Za-z])", r"\\", s)


def num_key(n):
    return [int(x) for x in re.findall(r"\d+", str(n))] or [999]


# ---------- reading the documents ----------

def pdf_pages(path, first=3, last=None):
    """Text of each page (1-based numbers), without the printed header (test code, page number)."""
    doc = pymupdf.open(path)
    pages = []
    for i in range(first - 1, min(doc.page_count, last or doc.page_count)):
        lines = [l.rstrip() for l in doc[i].get_text().split("\n")]
        out, skip = [], 0
        for l in lines:
            s = l.strip()
            if HEADER_CODE.match(s):
                skip = 2  # the page number and the "5" printed next to the code
                continue
            if skip and re.fullmatch(r"\d{1,2}", s):
                skip -= 1
                continue
            skip = 0
            if s in ("ПРАЗНА СТРАНИЦА", "TL", "√", "T         F"):
                continue
            out.append(s)
        pages.append((i + 1, out))
    return pages


def md_pages(folder):
    pages = []
    for f in sorted(folder.glob("page-*.md")):
        lines = [fix_latex(l.strip().strip("*")) for l in f.read_text(encoding="utf-8").split("\n")]
        lines = [re.sub(r"\s*(\d{1,2}\s+)?\d{6,}-[ЈJAА]$", "", l) for l in lines]  # page header glued to a line
        lines = [l for l in lines if not HEADER_CODE.match(l) and l not in ("ПРАЗНА СТРАНИЦА", "_ПРАЗНА СТРАНИЦА_")]
        pages.append((int(f.stem.split("-")[1]), lines))
    return pages


def docx_lines(path):
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    xml = re.sub(r"</w:p>", "\n", xml).replace("<w:tab/>", "\t")
    return [html.unescape(l) for l in re.sub(r"<[^>]+>", "", xml).split("\n")]


# ---------- tests: Macedonian and math (numbered tasks, (N.k) sub-questions) ----------

def is_start(lines, i, seen, max_task, in_order):
    """Is lines[i] the number of a new task? Returns (number, rest of the line) or None.

    in_order (math OCR): tasks come in order, so only the next number (or one after a gap of
    at most two) counts, and it may have a period ("10. Точките ..."). Otherwise (the Macedonian
    text layer, where a page's blocks can come out of order) any number not seen yet counts,
    printed without a period: "3. ..." is a numbered paragraph inside a reading text.
    """
    m = re.match(r"^(\d{1,2})(\.)?(?:\s+(.*))?$", lines[i])
    if not m or (m.group(2) and not in_order):
        return None
    n, rest = int(m.group(1)), (m.group(3) or "").strip()
    if not 1 <= n <= max_task or n in seen:
        return None
    prev = OPTION.match(lines[i - 1]) if i else None
    if prev and not prev.group(2):  # "Б." then "10 век." — the option's text, not task 10
        return None
    if in_order and not (max(seen, default=0) < n <= max(seen, default=0) + 3):
        return None
    if POINTS.match(lines[i]):
        return None
    if rest:  # "17 Определи ја..." — text on the same line
        return (n, rest) if not re.match(r"^[\d(]", rest) and not POINTS.match(rest) else None
    nxt = next((l for l in lines[i + 1:] if l), "")
    # the number alone, then its text ("9" / "Предмет на ..."); score boxes ("1", "2") are followed by numbers
    if not nxt or re.match(r"^[\d(]", nxt) or POINTS.match(nxt):
        return None
    return (n, "")


def parse_numbered(pages, subject):
    """Split the test into tasks by their numbers; each task keeps its lines, page and points."""
    lines, where = [], []
    for page, ls in pages:
        for l in ls:
            if l:
                lines.append(l)
                where.append(page)
    max_task = 40
    tasks, order, seen = {}, [], set()
    current = None
    loose_points = []
    for i, l in enumerate(lines):
        start = is_start(lines, i, seen, max_task, in_order=subject == "matematika")
        if not start and subject == "matematika" and re.fullmatch(r"\d{1,2}", l) and int(l) == max(seen, default=0) + 1 \
                and i + 1 < len(lines) and POINTS.match(lines[i + 1]):
            start = (int(l), "")  # the number printed after its task's text, next to the points
            moved = []
            if current:  # that text went to the previous task: take back what is on this page
                while current["lines"] and current["where"] and current["where"][-1] == where[i]:
                    moved.insert(0, current["lines"].pop())
                    current["where"].pop()
        else:
            moved = []
        if start:
            n, rest = start
            seen.add(n)
            current = {"n": str(n), "page": where[i], "lines": ([rest] if rest else []) + moved, "points": None,
                       "where": [where[i]] * ((1 if rest else 0) + len(moved))}
            tasks[str(n)] = current
            order.append(str(n))
            continue
        pm = POINTS.match(l)
        if pm:
            # Math OCR keeps the points next to their task; in the Macedonian text layer they float.
            if current and current["points"] is None and subject == "matematika":
                current["points"] = int(pm.group(1))
            else:
                loose_points.append(int(pm.group(1)))
            continue
        if (subject == "matematika" and current and i and where[i - 1] != where[i]
                and any(x.startswith("Решение") for x in current["lines"])
                and not re.match(r"^\d", l)):
            # Full-solution tasks take a page each. A page that starts with text after one of them
            # is the next task whose number the OCR missed.
            n = max(seen) + 1
            seen.add(n)
            current = {"n": str(n), "page": where[i], "lines": [], "points": None, "where": [], "number_guessed": True}
            tasks[str(n)] = current
            order.append(str(n))
        if current is not None:
            current["lines"].append(l)
            current["where"].append(where[i])
    for t in tasks.values():
        t.pop("where", None)
    return [tasks[n] for n in order]


def split_sub_questions(task):
    """Lines of one task -> intro lines and (N.k) sub-questions, when it has them."""
    marker = re.compile(r"^\((\d+\.\d+(?:\.\d+)?)\)\s*(.*)$")
    intro, subs, cur = [], [], None
    for l in task["lines"]:
        m = marker.match(l)
        if m and m.group(1).split(".")[0] == task["n"]:
            cur = {"n": m.group(1), "lines": [m.group(2)] if m.group(2) else []}
            subs.append(cur)
        elif cur is not None:
            cur["lines"].append(l)
        else:
            intro.append(l)
    return intro, subs


def question_from_lines(n, lines, subject):
    """Question text and labelled lines (А./Б./В./Г. options, or А./Б. parts of an open task)."""
    text, options, cur = [], [], None
    for l in lines:
        if re.fullmatch(r"Решение\s*:?", l) or l.startswith(("<table", "|", "![", "Одговор:")):
            continue  # the space for the student's work and answer
        if re.fullmatch(r"_+\.?", l) or re.fullmatch(r"[\d\s]{1,3}", l):
            continue
        m = OPTION.match(l)
        if m:
            label = TO_CYR.get(m.group(1), m.group(1)) if subject != "angliski" else m.group(1)
            cur = {"label": label, "text": m.group(2).strip()}
            options.append(cur)
        elif cur is not None and not options[-1]["text"]:
            cur["text"] = l  # "A." on one line, its text on the next
        elif cur is not None:
            cur["text"] = norm(cur["text"] + " " + l)  # an option or part that wraps onto the next line
        else:
            text.append(l)
    joined = re.sub(r"\s*\d+\s*(поен|поени|points?)\s*$", "", norm(" ".join(text)))
    return {"n": n, "text": joined, "options": options}


def split_intro(lines):
    """Instruction sentence(s) at the top of a reading task, then the text itself."""
    for i, l in enumerate(lines[:6]):
        if re.search(r"(прашања|прашањата|following|that follow)\.?\s*$", l, re.I) or l.endswith(":"):
            return norm(" ".join(lines[:i + 1])), lines[i + 1:]
    return "", lines


def parse_mk_math(pages, subject):
    tasks = []
    for t in parse_numbered(pages, subject):
        intro, subs = split_sub_questions(t)
        task = {"n": t["n"], "page": t["page"], "points": t["points"]}
        if t.get("number_guessed"):
            task["number_guessed"] = True
        if subs:
            instructions, body = split_intro(intro)
            task["instructions"] = instructions
            title = body[0] if body and len(body[0]) < 90 and not body[0].endswith(".") else ""
            task["passage"] = {"title": title, "text": "\n".join(body)} if body else None
            task["questions"] = [question_from_lines(s["n"], s["lines"], subject) for s in subs]
        elif re.search(r"Избери (една )?тема|Напиши текст од", " ".join(t["lines"])):
            # the essay: graded by its own rules (extract_essays.py, grade_essay.py), not a question
            task["kind"] = "writing"
            task["instructions"] = norm(" ".join(t["lines"]))
            task["passage"] = None
            task["questions"] = []
        else:
            task["passage"] = None
            task["questions"] = [question_from_lines(t["n"], t["lines"], subject)]
        tasks.append(task)
    return tasks


# ---------- tests: English (task formats differ, so each has its own rules) ----------

EN_TASKS = [  # phrase in the instructions -> (task, part)
    (r"choose the correct answer \(A", ("1", None)),
    (r"Carefully read the text and then do the exercises", ("2", None)),
    (r"by changing the given word", ("3", None)),
    (r"Using the capitali[sz]ed word", ("4", "1")),
    (r"Fill in the gap in the second\s*sentence", ("4", "2")),
    (r"box with \d+ words", ("5", None)),
]


def parse_english(pages):
    lines = [l for _, ls in pages for l in ls if l]
    # Instructions can wrap over lines: find each task's start on the joined text, then map back.
    tasks, order = {}, []
    task, part, cur, instr = None, None, None, False
    for i, l in enumerate(lines):
        window = norm(" ".join(lines[i:i + 3]))
        # the phrase must start on this line (it may wrap onto the next ones)
        hit = next((tp for rx, tp in EN_TASKS
                    if (m := re.search(rx, window, re.I)) and m.start() < len(norm(l))), None)
        if hit:
            task, part = hit
            if task not in tasks:
                tasks[task] = {"n": task, "instructions": [], "text": [], "questions": []}
                order.append(task)
            tasks[task]["instructions"].append(l)
            cur, instr = None, True
            continue
        if task is None or POINTS.match(l) or re.fullmatch(r"[1-7]", l) or l in ("Example:", "PART 1", "PART 2", "Part 1", "Part 2"):
            if l.lower() in ("part 1", "part 2") and task == "2":
                cur, instr = None, True
            continue
        t = tasks[task]
        if instr and (l.startswith("•") or re.search(r"(example|beginning) \(?0\)?|capitali[sz]ed|contractions|spelled|column|statements|^based on|^questions \(|related to the text|^There is|^the same as|^words\.|^sentence\.|^and, if|^correct form|^Answers are", l, re.I)):
            t["instructions"].append(l)
            continue
        instr = False
        if task == "1":
            m = re.match(r"^\((1\.\d+)\)\s*(.*)$", l)
        elif task == "2":
            m = re.match(r"^(2\.\d+)\.\s*(.*)$", l)
        elif task == "3":
            m = re.match(r"^(\d+)\)\s*(.*)$", l)
        elif task == "4":
            m = re.match(r"^(\d+)\.\s+(.*)$", l)
        else:
            m = None
        if task == "5":
            t["text"].append(l)
            continue
        if m:
            k = m.group(1)
            if k in ("0", "0."):
                cur = "example"  # the worked example
                continue
            n = k if "." in k else (f"4.{part}.{k}" if task == "4" else f"{task}.{k}")
            cur = {"n": n, "lines": [m.group(2)] if m.group(2) else []}
            t["questions"].append(cur)
        elif re.match(r"^0[.)]\s", l):
            cur = "example"  # the worked example and its answer lines
        elif cur == "example":
            continue
        elif cur is not None:
            cur["lines"].append(l)
        elif not t["questions"]:
            t["text"].append(l)
    out = []
    for n in order:
        t = tasks[n]
        task = {"n": n, "instructions": norm(" ".join(t["instructions"])), "passage": None, "questions": []}
        if n == "5":
            body, box = cloze_with_box(t["text"])
            task["passage"] = {"title": "", "text": "\n".join(body), "word_box": box}
            for g in re.finditer(r"(\d+)\)_+", " ".join(body)):
                task["questions"].append({"n": f"5.{g.group(1)}", "text": "", "options": []})
        else:
            if t["text"]:
                title = t["text"][0] if len(t["text"][0]) < 90 and not t["text"][0].endswith(".") else ""
                task["passage"] = {"title": title, "text": "\n".join(t["text"][1:] if title else t["text"])}
            for q in t["questions"]:
                task["questions"].append(question_from_lines(q["n"], q["lines"], "angliski"))
        out.append(task)
    return out


def cloze_with_box(lines):
    """The open cloze text, and the word box printed after it (one word per line)."""
    box = []
    while lines and re.fullmatch(r"[A-Za-z’']+", lines[-1].strip()):
        box.insert(0, lines.pop().strip())
    return lines, box


# ---------- answer keys ----------

def key_mk(path, tasks):
    """Macedonian key (PDF text): task titles, then "1. answer" lines per sub-question, or "4. В) answer"."""
    lines = [l.strip() for p in pymupdf.open(path) for l in p.get_text().split("\n")]
    with_subs = {t["n"]: len(t["questions"]) for t in tasks if t["questions"] and (len(t["questions"]) > 1 or "." in t["questions"][0]["n"])}
    noise = re.compile(r"^(Цел|Вкупно|поен|поени|прашање|секое|Барања|Поени|Број на|задача|книшката|која се|се проверува|"
                       r"Појаснување|Забелешка|-|•|\d+\s*поен)|^[\d,\s]+$|^[А-ЯЃЌЅЈЉЊЏ\s\-–]+$|г\.$", re.I)
    entries = []  # [number, text, is_title]
    for l in lines:
        if not l:
            continue
        m = (re.match(r"^(\d+(?:\.\d+)?)\.?\s+(.*)$", l) if re.match(r"^\d+\.\d+\s", l)  # "1.1  answer"
             else re.match(r"^(\d+(?:\.\d+)?)\.\s*(.*)$", l)
             or re.match(r"^(\d{1,2})\s+(?!поен)([^\d\s,].*)$", l))  # "10 Канада ..." (period missing)
        if m:
            entries.append([m.group(1), m.group(2), False])
        elif entries and re.match(r"^Цел", l):
            entries[-1][2] = True  # a task title: "1. Извадок од ..." followed by "Цел број: ..."
        elif entries and not noise.search(l) and not re.match(r"^по \d", l):
            entries[-1][1] = norm(entries[-1][1] + " " + l)
    key, task, k_expected = {}, None, 0
    for n, text, is_title in entries:
        # a title ("2. „Молитва“ од Блаже Конески"): marked by its goal line, or the next task
        # with sub-questions once the previous one has all its answers
        if is_title or (n in with_subs and (task is None or k_expected > with_subs[task])):
            task, k_expected = (n, 1) if n in with_subs else (None, 0)
            continue
        if "." in n:  # "3.1." written out
            key[n] = text.rstrip(";")
            continue
        if task is not None and int(n) == k_expected and k_expected <= with_subs[task]:
            key[f"{task}.{n}"] = text.rstrip(";")
            k_expected += 1
            continue
        if any(q["n"] == n for t in tasks for q in t["questions"]):
            key[n] = text.rstrip(";")
            task = None
    return {n: {"answer": a} for n, a in key.items() if a}


def key_en(path):
    key, task, part, last = {}, None, None, None
    for raw in docx_lines(path):
        l = raw.strip()
        if not l:
            continue
        mt = re.match(r"^Task (\d+)", l)
        if mt:
            task, part, last = mt.group(1), None, None
            if int(task) > 5:
                break
            continue
        mp = re.match(r"^Part (\d)", l)
        if mp:
            part = mp.group(1)
            continue
        m = re.match(r"^(\d+(?:\.\d+)?)\.?\s+(.+)$", l)
        if m and task:
            n = m.group(1)
            if "." not in n:
                n = f"4.{part}.{n}" if task == "4" else f"{task}.{n}"
            a = m.group(2).strip()
            key[n] = {"answer": "" if a == "/" else a}
            last = n
        elif last and raw.startswith("\t") and not re.search(r"[А-Ша-ш]", l):
            key[last]["answer"] = f"{key[last]['answer']} / {l}" if key[last]["answer"] else l
    return {n: v for n, v in key.items() if v["answer"]}


def table_rows(md):
    rows = []
    for tr in re.findall(r"<tr>(.*?)</tr>", md, re.S):
        cells = [html.unescape(re.sub(r"<br\s*/?>", " ", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
        rows.append([re.sub(r"<[^>]+>", "", c).strip() for c in cells])
    return rows


def solution_steps(chunk):
    """Steps of one full solution: (text, points) from a table, or from plain "text / points" lines."""
    steps, total = [], None
    rows = [r for t in re.findall(r"<table.*?</table>", chunk, re.S) for r in table_rows(t)]
    if not rows:  # plain lines: a step's text, then its points on the next line
        lines = [l.strip() for l in re.sub(r"<[^>]+>", "", chunk).split("\n") if l.strip()]
        rows, pending = [], None
        for l in lines:
            if l.isdigit() and pending is not None:
                rows.append([pending, l])
                pending = None
            elif l.isdigit():
                continue
            else:
                pending = l
    for r in rows:
        r = [c for c in r if c != ""]
        if not r or r[0] in ("Чекори", "Бодови") or r[0].startswith(("Чекори", "Решение")):
            continue
        if r[0].startswith("Вкупно"):
            total = int(r[-1]) if r[-1].isdigit() else total
            continue
        pts = r[-1] if len(r) > 1 and r[-1].isdigit() else ""
        steps.append({"text": " ".join(r[:-1] if pts else r), "points": int(pts) if pts else None})
    return steps, total


def key_math(folder):
    """Math key (OCR): a table of letters, a table of short answers (parts А./Б.), then full solutions."""
    key = {}
    text = fix_latex("\n".join(f.read_text(encoding="utf-8") for f in sorted(folder.glob("page-*.md"))))
    parts = re.split(r"^#*\s*ЗАДАЧИ СО ЦЕЛОСНА ПОСТАПКА.*$", text, maxsplit=1, flags=re.M)
    short, full = parts[0], parts[1] if len(parts) > 1 else ""

    # Multiple choice and short answers: rows "N." | answer | points (a task can span rows: А., Б.)
    for table in re.findall(r"<table.*?</table>", short, re.S):
        task = None
        for r in table_rows(table):
            if r and re.fullmatch(r"\d{1,2}\.?", r[0]):
                task, rest = r[0].rstrip("."), r[1:]
            else:
                rest = r
            if not task or not rest or rest[0] in ("Решение", "Бодови", ""):
                continue
            entry = key.setdefault(task, {"answer": "", "points": 0})
            entry["answer"] = f"{entry['answer']}; {rest[0]}" if entry["answer"] else rest[0]
            if len(rest) > 1 and rest[1].isdigit():
                entry["points"] += int(rest[1])

    # Full solutions: "21." (or "### 21.") then the steps with their points
    chunks = re.split(r"^#*\s*\**(\d{1,2})\.\**\s*$", full, flags=re.M)
    for n, chunk in zip(chunks[1::2], chunks[2::2]):
        steps, total = solution_steps(chunk)
        if steps:
            entry = key.setdefault(n, {"answer": "", "steps": []})
            entry.setdefault("steps", []).extend(steps)
            entry["points"] = total or sum(st["points"] or 0 for st in entry["steps"]) or None
    return key


# ---------- putting it together ----------

def convert(test_id):
    subject, year, session = test_id.split("-")
    warnings = []
    if subject == "matematika":
        if not (OCR / test_id).exists():
            raise SystemExit(f"{test_id}: no OCR pages yet — run backend/scripts/ocr_pages.py first")
        pages = md_pages(OCR / test_id)
        # skip the formula sheet: start at the page that begins with task 1
        first = next((i for i, (_, ls) in enumerate(pages)
                      if re.match(r"^1(\.?\s|\.?$)", next((l for l in ls if l), ""))), 0)
        tasks = parse_mk_math(pages[first:], subject)
        key_src = OCR / f"{test_id}-kluch"
        key = key_math(key_src) if key_src.exists() else {}
        test_src = f"ocr/{test_id}/"
    elif subject == "angliski":
        tasks = parse_english(pdf_pages(RAW / f"{test_id}.pdf", first=3, last=11))
        key_src = RAW / f"{test_id}-kluch.docx"
        key = key_en(key_src) if key_src.exists() else {}
        test_src = f"raw/{test_id}.pdf"
    else:
        tasks = parse_mk_math(pdf_pages(RAW / f"{test_id}.pdf", first=3), subject)
        key_src = KEYS_PDF / f"{test_id}-kluch.pdf"
        key = key_mk(key_src, tasks) if key_src.exists() else {}
        test_src = f"raw/{test_id}.pdf"

    numbers = [q["n"] for t in tasks for q in t["questions"]]
    for n in numbers:
        if n not in key:
            warnings.append(f"{n}: no answer in the key")
    for n in key:
        if n not in numbers:
            warnings.append(f"{n}: in the key but not found in the test")
    for t in tasks:
        if t.get("number_guessed"):
            warnings.append(f"{t['n']}: number not printed in the OCR (page {t['page']}), taken from the order — check it")
        for q in t["questions"]:
            ocr_text = q["text"] + " ".join(o["text"] for o in q["options"])
            if subject == "matematika" and re.search(r"значение|value of|\b(the|of|and)\b|[{}]\]\}|\]\}\"|\"$", ocr_text):
                warnings.append(f"{q['n']}: the OCR text looks wrong in places — compare with the PDF")
            if subject == "matematika" and int(t["n"]) > 20 and q["text"] and not re.search(r"[.?:!$]\**$", q["text"]):
                warnings.append(f"{q['n']}: the text looks cut off (\"…{q['text'][-30:]}\") — check the OCR page {t['page']}")
            if not q["text"] and not q["options"] and not (t.get("passage") and subject == "angliski"):
                warnings.append(f"{q['n']}: no question text found")

    general = {
        "id": test_id, "subject": subject, "year": int(year), "session": session,
        "sources": {"test": test_src, "key": str(key_src.relative_to(EXAMS)).replace("\\", "/") if key_src.exists() else None},
        "tasks": tasks,
        "key": key,
        "warnings": warnings,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / f"{test_id}.json").write_text(json.dumps(general, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{test_id}: {len(tasks)} tasks, {len(numbers)} questions, {len(key)} key answers, "
          f"{len(warnings)} warnings -> general/{test_id}.json", flush=True)
    return general


def main():
    ids = sys.argv[1:] or sorted(p.stem for p in RAW.glob("*.pdf") if "kluch" not in p.stem and "programa" not in p.stem)
    for test_id in ids:
        try:
            convert(test_id)
        except SystemExit as e:
            print(e)


if __name__ == "__main__":
    main()
