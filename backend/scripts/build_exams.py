"""Turn transcribed matura tests + answer keys into exam JSON files the app loads, with the language model.

Faster and model-free: pdf_to_json.py (PDF -> general JSON) then json_to_exam.py (general JSON -> exam).
Use this one when a test's layout is too different for those scripts, or a test has no published key.

    python backend/scripts/build_exams.py                      # every test in backend/data/exams/raw that has a key
    python backend/scripts/build_exams.py matematika-2025-jun  # just one

Inputs (made earlier):
  - math tests:      backend/data/exams/ocr/<test>/page-NN.md       (backend/scripts/ocr_pages.py, formulas as LaTeX)
  - Macedonian tests: text layer of backend/data/exams/raw/<test>.pdf (no formulas, so no OCR needed)
  - answer keys:     backend/data/exams/ocr/<test>-kluch/page-NN.md

Output: backend/data/exams/<test>.json  (committed; the app serves these)

The language model only structures what is in the documents. Every question keeps its
number from the test so it can be checked against the original PDF.
"""
import json
import re
import sys
import time
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ai"))
from rag import client  # noqa: E402

import os  # noqa: E402

QWEN = os.environ["QWEN_MODEL"]
EXAMS = ROOT / "data" / "exams"
RAW = EXAMS / "raw"
OCR = EXAMS / "ocr"
OUT = EXAMS

SUBJECTS = {"matematika": "Математика", "makedonski": "Македонски јазик и литература", "angliski": "Англиски јазик"}
SESSIONS = {"jun": "јуни", "avg": "август"}

TOPICS = {
    "matematika": [
        "Логика и множества", "Броеви и изрази", "Проценти и пропорции", "Равенки и неравенки",
        "Функции", "Степени, корени и логаритми", "Тригонометрија", "Планиметрија", "Стереометрија",
        "Аналитичка геометрија", "Низи", "Комбинаторика и веројатност", "Статистика",
        "Граници и изводи", "Вектори",
    ],
    "makedonski": [
        "Книжевност", "Читање со разбирање", "Граматика", "Правопис и интерпункција",
        "Лексика и значење", "Јазична култура",
    ],
    "angliski": [
        "Читање со разбирање", "Зборообразување", "Трансформација на реченици", "Вокабулар и граматика",
    ],
}

# English tests: the text and options stay in English; only the structure is described here.
ENGLISH_NOTES = """
Посебно за тестот по англиски јазик:
- Текстот на задачите и опциите остави ги на англиски, точно како во тестот.
- Земи ги задачите 1–5. Прескокни ги писмените задачи 6 и 7 (писмо и есеј).
- Точно/неточно (True/False) задачи: "type": "mc", "options": ["True", "False"], "answer": 0 за T, 1 за F.
- Кај „word formation“ стави го зборот во загради во "q", на пр. "The people were very ____ (FRIEND)".
- Кај трансформациите стави ја првата реченица, клучниот збор и почетокот/крајот на втората реченица во "q".
- Кај задачата со празни места и кутија со зборови (open cloze): секое празно место е посебна "open" задача, а текстот со празните места е "passage" — "start" и "end" нека го опфатат и списокот со понудени зборови ако е пред текстот.
- "n": за задачи како 1.3 користи го текстот "1.3"; кај задачи 3, 4 и 5 користи "3.1", "4.1.2" (дел 1, задача 2) итн.
- Ако во клучот има повеќе прифатливи одговори, стави ги сите во "answer_text", одделени со „ / “.
"""

NO_KEY_NOTE = """
ВАЖНО: Официјалниот клуч за овој тест НЕ Е ОБЈАВЕН. Реши ги задачите сам, внимателно,
врз основа на текстовите во тестот, и дај ги точните одговори. Кај отворените задачи дај
ги сите вообичаени прифатливи одговори одделени со „ / “.
"""

PROMPT = """Ти добиваш транскрипција на тест од државна матура во Македонија и клучот со решенија.
Претвори го тестот во JSON. Користи САМО содржина од документите — ништо не измислувај.

Правила:
- Земи ги сите задачи КОИ ИМААТ ТОЧЕН ОДГОВОР ВО КЛУЧОТ, освен есејот/пишувањето на тема (прескокни го).
- "type": "mc" за задача со понудени одговори А, Б, В, Г; "open" за задача со краток/отворен одговор.
- За "mc": "options" = текстот на четирите опции по ред (без буквите А./Б./В./Г.), "answer" = индекс на точната опција од клучот (А=0, Б=1, В=2, Г=3).
- За "open": "answer_text" = точниот одговор од клучот, кратко и јасно. Ако задачата има делови (А., Б.), стави ги сите во "q" и "answer_text".
- Математички изрази остави ги во LaTeX меѓу $ ... $ (како во транскрипцијата).
- "topic": една од темите: {topics}
- "points": поени од тестот/клучот (цел број; ако не пишува, 1).
- Ако задачата се однесува на текст за читање (извадок), стави "passage": id на текстот. Иначе "passage": null.
- "passages": за секој текст за читање дај "id" (p1, p2…), "title" (на пр. „Извадок од Хамлет“), "start" = првите 6–10 збора од текстот ТОЧНО како во транскрипцијата и "end" = последните 6–10 збора ТОЧНО како во транскрипцијата. Не го препишувај целиот текст.
- "n" = бројот на задачата од тестот.

Врати само JSON, без објаснување, во ова форма:
{{"passages": [{{"id": "p1", "title": "...", "start": "...", "end": "..."}}],
 "questions": [{{"n": 1, "type": "mc", "topic": "...", "passage": null, "q": "...", "options": ["...", "...", "...", "..."], "answer": 0, "points": 1}},
               {{"n": 16, "type": "open", "topic": "...", "passage": "p1", "q": "...", "answer_text": "...", "points": 2}}]}}

=== ТЕСТ ===
{test}

=== КЛУЧ ===
{key}
"""


def read_pages(folder):
    files = sorted(folder.glob("page-*.md"))
    return "\n\n".join(f"[страна {int(f.stem.split('-')[1])}]\n{f.read_text(encoding='utf-8')}" for f in files)


def test_text(test_id):
    if test_id.startswith("matematika"):
        return read_pages(OCR / test_id)
    if test_id.startswith("angliski"):  # instructions on pages 1-2, writing tasks from page 12
        doc = pymupdf.open(RAW / f"{test_id}.pdf")
        return "\n\n".join(f"[page {i + 1}]\n{doc[i].get_text()}" for i in range(2, min(doc.page_count, 11)))
    doc = pymupdf.open(RAW / f"{test_id}.pdf")
    return "\n\n".join(f"[страна {i + 1}]\n{doc[i].get_text()}" for i in range(2, doc.page_count))


def ask(prompt, retries=4):
    for attempt in range(retries):
        try:
            r = client.chat.completions.create(
                model=QWEN,
                messages=[{"role": "user", "content": prompt}],
                max_tokens=65536,
                response_format={"type": "json_object"},
            )
            content = r.choices[0].message.content or ""
            m = re.search(r"\{.*\}", content, re.S)
            if not m:
                raise ValueError(f"no JSON in reply (finish_reason={r.choices[0].finish_reason})")
            return json.loads(m.group(0))
        except Exception as e:
            if attempt == retries - 1:
                raise
            wait = 5 * 2 ** attempt
            print(f"  retry in {wait}s: {e}", flush=True)
            time.sleep(wait)


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def cut_passage(full, start, end):
    """Find the passage text between the model's start/end snippets in the original text."""
    text = norm(full)
    s = text.find(norm(start)[:60]) if start else -1
    e = text.find(norm(end)[-60:], max(s, 0)) if end else -1
    if s == -1 or e == -1:
        return None
    return text[s:e + len(norm(end)[-60:])]


def clean(data, test_id, full_text):
    subject = test_id.split("-")[0]
    topics = set(TOPICS[subject])

    passages = {}
    for p in data.get("passages", []):
        body = cut_passage(full_text, p.get("start", ""), p.get("end", ""))
        if body and len(body) < 20000:
            passages[p["id"]] = {"id": p["id"], "title": p.get("title", ""), "text": body}

    questions, dropped = [], []
    for q in data.get("questions", []):
        if q.get("type") == "mc":
            opts = q.get("options")  # 4 options, or True/False in English tests
            ok = isinstance(opts, list) and len(opts) in (2, 4) and q.get("answer") in range(len(opts))
        else:
            q["type"] = "open"
            ok = bool(str(q.get("answer_text", "")).strip())
        if not ok or not str(q.get("q", "")).strip():
            dropped.append(q.get("n"))
            continue
        item = {
            "n": q.get("n"),
            "type": q["type"],
            "topic": q.get("topic") if q.get("topic") in topics else "Друго",
            "q": q["q"].strip(),
            "points": int(q.get("points") or 1),
        }
        if q.get("passage") in passages:
            item["passage"] = q["passage"]
        if q["type"] == "mc":
            item["options"] = [str(o).strip() for o in q["options"]]
            item["answer"] = q["answer"]
        else:
            item["answer_text"] = str(q["answer_text"]).strip()
        questions.append(item)

    def order(x):
        parts = re.findall(r"\d+", str(x["n"]))
        return [int(p) for p in parts] or [999]
    questions.sort(key=order)
    used = {q.get("passage") for q in questions}
    return [p for pid, p in passages.items() if pid in used], questions, dropped


def docx_text(path):
    import zipfile
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    xml = re.sub(r"</w:p>", "\n", xml).replace("<w:tab/>", "\t")
    return re.sub(r"<[^>]+>", "", xml)


def key_text(test_id):
    """Macedonian keys have no formulas: read the text layer. Math keys: use the OCR transcription."""
    if test_id.startswith("angliski"):
        docx = RAW / f"{test_id}-kluch.docx"
        return docx_text(docx) if docx.exists() else ""
    if test_id.startswith("makedonski"):
        pdf = EXAMS / "keys_pdf" / f"{test_id}-kluch.pdf"
        if pdf.exists():
            doc = pymupdf.open(pdf)
            return "\n\n".join(page.get_text() for page in doc)
    key_dir = OCR / f"{test_id}-kluch"
    return read_pages(key_dir) if key_dir.exists() else ""


def build(test_id):
    subject, year, session = test_id.split("-")
    key = key_text(test_id)
    official_key = bool(key.strip())
    if not official_key and subject != "angliski":
        print(f"{test_id}: no key text yet, skipping")
        return
    full = test_text(test_id)
    if not full.strip():
        print(f"{test_id}: no test text yet (run scripts/ocr_pages.py), skipping")
        return

    t0 = time.time()
    prompt = PROMPT.format(topics=", ".join(TOPICS[subject]), test=full, key=key or "(нема)")
    if subject == "angliski":
        prompt = prompt.replace("=== ТЕСТ ===", ENGLISH_NOTES + ("" if official_key else NO_KEY_NOTE) + "\n=== ТЕСТ ===")
    data = ask(prompt)
    passages, questions, dropped = clean(data, test_id, full)

    exam = {
        "id": test_id,
        "subject": subject,
        "year": int(year),
        "session": session,
        "title": f"{SUBJECTS[subject]} · {SESSIONS[session]} {year}",
        "source": f"Државна матура, {SESSIONS[session]} {year} — matura.gov.mk (Биро за развој на образованието)"
                  + ("" if official_key else ". Официјален клуч не е објавен: одговорите се подготвени со AI и проверени рачно."),
        "passages": passages,
        "questions": questions,
    }
    (OUT / f"{test_id}.json").write_text(json.dumps(exam, ensure_ascii=False, indent=1), encoding="utf-8")
    kinds = {t: sum(q["type"] == t for q in questions) for t in ("mc", "open")}
    print(f"{test_id}: {len(questions)} questions ({kinds['mc']} mc, {kinds['open']} open), "
          f"{len(passages)} passages, dropped {dropped or 'none'}, {time.time() - t0:.0f}s", flush=True)


def main():
    ids = sys.argv[1:] or sorted(p.stem for p in RAW.glob("*.pdf") if "kluch" not in p.stem)
    for test_id in ids:
        try:
            build(test_id)
        except Exception as e:
            print(f"{test_id}: FAILED: {e}", flush=True)


if __name__ == "__main__":
    main()
