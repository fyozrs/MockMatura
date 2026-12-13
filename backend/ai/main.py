import os
import sys

from rag import client, embed, retrieve, search_notes

# UTF-8 in and out, so Cyrillic survives the pipe on Windows
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

QWEN = os.environ["QWEN_MODEL"]

# Team study notes are used only when a section really matches the question
# (measured: matching Macedonian questions score 0.58-1.0, maths and off-topic at most 0.48).
NOTES_MIN_SCORE = 0.55

prompt = sys.stdin.read().strip() or "Колку е 2+2?"

q_vector = embed([prompt])[0]
notes = [n for n in search_notes(prompt, q_vector, k=3) if n["score"] >= NOTES_MIN_SCORE]
passages = retrieve(prompt, k=3, q_vector=q_vector)  # empty if build_index.py hasn't been run

parts = []
if notes:
    parts.append(
        "Белешки по матурската програма за македонски јазик и литература (најдоверлив извор):\n"
        + "\n\n".join(f"[Б{i + 1}] {n['section']}\n{n['text']}" for i, n in enumerate(notes))
    )
if passages:
    parts.append("Дополнителен материјал:\n" + "\n\n".join(f"[{i + 1}] {p['text']}" for i, p in enumerate(passages)))

if parts:
    content = (
        "Ти си помошник за подготовка за државна матура. Одговори на македонски.\n"
        "Подолу има материјал. Користи го само ако е релевантен за прашањето. "
        "Ако белешките по програмата го покриваат прашањето, потпри го одговорот на нив, "
        "држи се до нивните факти и наведи ги, на пр. [Б1]. "
        "Ако материјалот не е релевантен, одговори од своето знаење и не го спомнувај.\n\n"
        + "\n\n".join(parts)
        + f"\n\nПрашање: {prompt}"
    )
else:
    content = prompt

reply = client.chat.completions.create(
    model=QWEN,
    messages=[{"role": "user", "content": content}],
    max_tokens=32768,
)
print(reply.choices[0].message.content)
