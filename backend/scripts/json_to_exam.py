"""Step 2 of 2: turn a general JSON (from pdf_to_json.py) into the exam file the app loads.

    python backend/scripts/json_to_exam.py                      # every file in backend/data/exams/general
    python backend/scripts/json_to_exam.py makedonski-2025-jun  # just one
    python backend/scripts/json_to_exam.py --check              # compare with the exam files, write nothing
    python backend/scripts/json_to_exam.py makedonski-2024-jun --force   # replace an existing exam file

Writes backend/data/exams/<test>.json in the same format as the other exams. No language model:
  - type: "mc" when the question has options and the key gives a letter (or T/F), else "open"
  - answers come from the official key; math full solutions keep the key's steps and points
  - topics: kept from the current exam file when it has the same question, else from keyword rules
  - the essay (Macedonian) and writing tasks (English) are kept from the current exam file;
    for a new test, add them with extract_essays.py
  - a test without a published key keeps the answers already in its exam file (marked as AI answers)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXAMS = ROOT / "data" / "exams"
GENERAL = EXAMS / "general"

SUBJECTS = {"matematika": "Математика", "makedonski": "Македонски јазик и литература", "angliski": "Англиски јазик"}
SESSIONS = {"jun": "јуни", "avg": "август"}
LETTERS = {"А": 0, "Б": 1, "В": 2, "Г": 3, "A": 0, "B": 1, "C": 2, "D": 3}

# Keyword rules for topics, first match wins (used when the current exam file has no topic for the question)
TOPIC_RULES = {
    "matematika": [
        (r"\\(sin|cos|tg|ctg|operatorname\{tg)|агол.*радиан|тригонометр", "Тригонометрија"),
        (r"\\log|логаритам|\\sqrt|корен|степен(от)? на основа|\^\{?-", "Степени, корени и логаритми"),
        (r"низа|аритметичка|геометриска прогресија|\ba_\{?n", "Низи"),
        (r"веројатност|комбинации|пермутации|варијации|на колку начини", "Комбинаторика и веројатност"),
        (r"просек|медијана|мода|аритметичка средина", "Статистика"),
        (r"извод|граница|\\lim", "Граници и изводи"),
        (r"вектор|\\vec|\\overrightarrow", "Вектори"),
        (r"права(та)? .*равенка|растојание од точка|кружница.*равенка|координатн", "Аналитичка геометрија"),
        (r"призма|пирамида|цилиндар|конус|топка|волумен|коцка|квадар", "Стереометрија"),
        (r"триаголник|четириаголник|кружница|круг|плоштина|периметар|агол|трапез|ромб|правоаголник|паралелограм", "Планиметрија"),
        (r"исказ|тавтологија|множеств|\\cap|\\cup|\\neg|\\wedge|\\vee", "Логика и множества"),
        (r"процент|%|пропорци|однос", "Проценти и пропорции"),
        (r"функциј|f\(x\)|график", "Функции"),
        (r"равенк|неравенк|систем|решени", "Равенки и неравенки"),
    ],
    "makedonski": [
        (r"правопис|правописн|интерпункц|запирка|голема буква|погрешно напиш|правилно напиш|се пишува", "Правопис и интерпункција"),
        (r"синоним|антоним|хомоним|пароним|значење|фразеолог|лексик|збор.*потекло|позајмен|туѓ", "Лексика и значење"),
        (r"стил|функционален|азбука|писмо|кодификац|стандард|говор|дијалект|јазична култура|историј", "Јазична култура"),
    ],
    "angliski": [],
}
DEFAULT_TOPIC = {"makedonski": "Граматика", "matematika": "Броеви и изрази"}
EN_TOPICS = {"1": "Читање со разбирање", "2": "Читање со разбирање", "3": "Зборообразување",
             "4": "Трансформација на реченици", "5": "Вокабулар и граматика"}


def norm(s):
    return re.sub(r"\s+", " ", s or "").strip()


def topic_for(subject, task_n, text, has_passage):
    if subject == "angliski":
        return EN_TOPICS.get(task_n.split(".")[0], "Друго")
    if subject == "makedonski" and has_passage:
        return "Книжевност" if int(task_n.split(".")[0]) < 20 else "Читање со разбирање"
    for rx, topic in TOPIC_RULES.get(subject, []):
        if re.search(rx, text, re.I):
            return topic
    return DEFAULT_TOPIC.get(subject, "Друго")


def key_letter(answer):
    """"Б) рефлексивна лирика", "В. бугарски јазик", "D" -> index; None if the answer is not a letter."""
    m = re.match(r"^\s*([АБВГABCD])(?:[).]|\s*$)", answer or "")
    return LETTERS[m.group(1)] if m else None


GENERIC = r"(наведениот |дадениот )?(текстот|текст|песната|извадокот|извадоците)"


def heading(text):
    """The text's own heading: its first lines in capitals ("ОД КАДЕ ПОТЕКНУВА МУЗИКАТА? ...")
    or a short first line ("Молитва"). None if it starts straight with the text."""
    lines = [l.strip() for l in (text or "").split("\n") if l.strip()]
    caps = []
    for l in lines:
        if re.search(r"[А-ЯЃЌЅЈЉЊЏA-Z]", l) and l == l.upper():
            caps.append(l)
        else:
            break
    if caps:  # sentence case, with a capital after ? ! .
        t = " ".join(caps).lower()
        return re.sub(r"(^|[?!.]\s+)(\w)", lambda m: m.group(1) + m.group(2).upper(), t)
    first = lines[0] if lines else ""
    if first and len(first) < 60 and not re.search(r"[.,;:!]$|^[(\d–-]|^[АБВГ]\.", first):
        return first
    return None


def passage_title(task, subject):
    """From the instruction ("Внимателно прочитај го извадокот од драмата „Хамлет“ од В. Шекспир и
    одговори ...") -> "Извадок од драмата „Хамлет“ од В. Шекспир"; for a plain "прочитај го
    текстот", the text's own heading."""
    p = task.get("passage") or {}
    m = re.search(r"[Пп]рочитај(те)? (?:внимателно )?(го|ја|ги) (?:внимателно )?(.+?)(?: и одговори| и одговорете|$)",
                  task.get("instructions", ""))
    named = m.group(3).strip().rstrip(".") if m else ""
    head = heading(p.get("text"))
    if named and not re.fullmatch(GENERIC, named, re.I):
        t = re.sub(r"^извадокот\b", "извадок", named)
        t = re.sub(r"^извадоците\b", "извадоци", t)
        if head and "„" not in t and t.startswith("песната"):  # "песната од Блаже Конески" + its title
            t = t.replace("песната", f"песната „{head}“", 1)
        return t[0].upper() + t[1:]
    if head:
        return f"„{head}“" if named.lower().endswith("песната") else head
    return f"Текст за задача {task['n']}" if subject != "angliski" else f"Text for task {task['n']}"


def steps_text(steps):
    lines = []
    for i, st in enumerate(steps, 1):
        pts = f" ({st['points']} {'поен' if st['points'] == 1 else 'поени'})" if st.get("points") else ""
        lines.append(f"{i}. {st['text']}{pts}")
    return "Решение од официјалниот клуч:\n" + "\n".join(lines)


def question_text(q, subject, task_n):
    text = q["text"]
    if subject == "angliski" and task_n == "4":
        # "first sentence KEYWORD second ..." -> "first (KEYWORD) — second"
        m = re.match(r"^(.+?[.?!”\"])\s+([A-Z]{2,})\s+(.*)$", text)
        if m:
            text = f"{m.group(1)} ({m.group(2)}) — {m.group(3)}"
        else:
            m = re.match(r"^(.+?[.?!”\"])\s+(.*)$", text)
            text = f"{m.group(1)} — {m.group(2)}" if m else text
    return text


def build(general, current):
    subject, test_id = general["subject"], general["id"]
    key = general["key"]
    cur_q = {str(q["n"]): q for q in (current or {}).get("questions", [])}
    # older exam files number sub-questions by task and keep "(2.1)" in the text
    for q in (current or {}).get("questions", []):
        m = re.match(r"^\((\d+\.\d+)\)", q.get("q", ""))
        if m:
            cur_q.setdefault(m.group(1), q)
    official = bool(key)
    passages, questions, problems = [], [], []

    for task in general["tasks"]:
        if task.get("kind") == "writing" or not task["questions"]:
            continue
        pid = None
        p = task.get("passage")
        if p and p.get("text", "").strip():
            pid = f"p{len(passages) + 1}"
            body = norm(p["text"])
            if p.get("word_box"):
                body += " — WORD BOX: " + ", ".join(p["word_box"])
            passages.append({"id": pid, "title": passage_title(task, subject), "text": body})

        cloze = subject == "angliski" and task["n"] == "5"
        sentences = re.split(r"(?<=[.!?])\s+", norm(p["text"])) if cloze and p else []
        for q in task["questions"]:
            n = q["n"]
            k = key.get(n, {})
            answer = (k.get("answer") or "").strip()
            old = cur_q.get(n)
            text = question_text(q, subject, task["n"])
            if cloze:
                num = n.split(".")[1]
                text = next((s for s in sentences if f"{num})_" in s), f"{num})_____")
            if q["options"] and len(q["options"]) >= 2 and not text:  # open task in parts А., Б.
                text = " ".join(f"{o['label']}. {o['text']}" for o in q["options"])

            item = {"n": n if "." in n else int(n), "type": None, "topic": None, "q": text,
                    "points": int(k.get("points") or task.get("points") or 1) if subject == "matematika" else 1}
            if pid:
                item["passage"] = pid

            letter = key_letter(answer)
            tf = re.fullmatch(r"\s*([TF])\s*", answer)
            if tf and subject == "angliski":
                item.update(type="mc", options=["True", "False"], answer=0 if tf.group(1) == "T" else 1)
            elif letter is not None and len(q["options"]) == 4 and not re.search(r";\s*[БB][.)]", answer):
                item.update(type="mc", options=[o["text"] for o in q["options"]], answer=letter)
            elif answer or k.get("steps"):
                if k.get("steps") and not answer:
                    answer = steps_text(k["steps"])
                if q["options"]:  # an open task in parts: "А. ... Б. ..."
                    parts = " ".join(f"{o['label']}. {o['text']}" for o in q["options"])
                    item["q"] = f"{q['text']} {parts}".strip() if q["text"] else parts
                item.update(type="open", answer_text=answer)
            elif old:  # no published key: keep the answer already reviewed in the exam file
                if old["type"] == "mc" and len(q["options"]) == len(old.get("options", [])):
                    item.update(type="mc", options=[o["text"] for o in q["options"]], answer=old["answer"])
                elif old["type"] == "mc" and subject == "angliski" and old.get("options") == ["True", "False"]:
                    item.update(type="mc", options=["True", "False"], answer=old["answer"])
                else:
                    item.update(type="open", answer_text=old.get("answer_text", ""))
                item["ai_key"] = bool(old.get("ai_key"))
            else:
                problems.append(f"{n}: no answer (not in the key, no earlier exam file)")
                continue
            item["topic"] = (old or {}).get("topic") or topic_for(subject, n, text, bool(pid))
            if not item["q"]:
                problems.append(f"{n}: empty question text")
            questions.append(item)

    questions.sort(key=lambda q: [int(x) for x in re.findall(r"\d+", str(q["n"]))])
    used = {q.get("passage") for q in questions}
    passages = [p for p in passages if p["id"] in used]
    year, session = general["year"], general["session"]
    exam = {
        "id": test_id, "subject": subject, "year": year, "session": session,
        "title": f"{SUBJECTS[subject]} · {SESSIONS[session]} {year}",
        "source": f"Државна матура, {SESSIONS[session]} {year} — matura.gov.mk (Биро за развој на образованието)"
                  + ("" if official else ". Официјален клуч не е објавен: одговорите се подготвени со AI и проверени рачно."),
        "passages": passages,
        "questions": questions,
    }
    if not official:
        exam["key"] = "ai"
    for extra in ("essay", "writing"):  # writing tasks come from extract_essays.py / the current file
        if current and current.get(extra):
            exam[extra] = current[extra]
    return exam, problems


def compare(new, old):
    """Differences that matter between the rebuilt exam and the current file."""
    out = []
    old_q = {}
    for q in old["questions"]:
        m = re.match(r"^\((\d+\.\d+)\)", q.get("q", ""))
        old_q[m.group(1) if m else str(q["n"])] = q
    new_q = {str(q["n"]): q for q in new["questions"]}
    missing = [n for n in old_q if n not in new_q]
    extra = [n for n in new_q if n not in old_q]
    if missing:
        out.append(f"missing {missing}")
    if extra:
        out.append(f"new {extra}")
    for n, q in new_q.items():
        o = old_q.get(n)
        if not o:
            continue
        if q["type"] != o["type"]:
            out.append(f"{n}: type {o['type']} -> {q['type']}")
        elif q["type"] == "mc" and q["answer"] != o["answer"]:
            out.append(f"{n}: answer {o['answer']} -> {q['answer']}")
        elif q["type"] == "mc" and len(q["options"]) != len(o["options"]):
            out.append(f"{n}: options {len(o['options'])} -> {len(q['options'])}")
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    force = "--force" in sys.argv
    ids = args or sorted(p.stem for p in GENERAL.glob("*.json"))
    for test_id in ids:
        general = json.loads((GENERAL / f"{test_id}.json").read_text(encoding="utf-8"))
        path = EXAMS / f"{test_id}.json"
        current = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        exam, problems = build(general, current)
        kinds = {t: sum(q["type"] == t for q in exam["questions"]) for t in ("mc", "open")}
        line = f"{test_id}: {len(exam['questions'])} questions ({kinds['mc']} mc, {kinds['open']} open), {len(exam['passages'])} passages"
        if check:
            diffs = compare(exam, current) if current else ["no current exam file"]
            print(f"{line}; vs current file: {'same' if not diffs else '; '.join(diffs)}")
        elif current and not force:
            # the exam files in the app were checked by hand: replace one only on purpose
            print(f"{line}; {path.name} exists, not replaced (compare with --check, replace with --force)")
        else:
            path.write_text(json.dumps(exam, ensure_ascii=False, indent=1), encoding="utf-8")
            print(f"{line} -> {path.name}")
        warnings = general.get("warnings", [])
        if not general["key"]:
            warnings = ["no published key: answers kept from the current exam file"] + [w for w in warnings if "no answer in the key" not in w]
        for p in problems + warnings:
            print(f"   ! {p}")


if __name__ == "__main__":
    main()
