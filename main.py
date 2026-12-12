import os
import sys

from rag import client, retrieve

# UTF-8 in and out, so Cyrillic survives the pipe on Windows
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

QWEN = os.environ["QWEN_MODEL"]

prompt = sys.stdin.read().strip() or "Колку е 2+2?"

# Find relevant passages from the corpus index (empty if build_index.py hasn't been run)
passages = retrieve(prompt, k=4)

if passages:
    context = "\n\n".join(f"[{i + 1}] {p['text']}" for i, p in enumerate(passages))
    content = (
        "Ти си помошник за подготовка за државна матура. Одговори на македонски.\n"
        "Користи го материјалот подолу ако е релевантен и наведи го бројот на изворот, на пр. [2]. "
        "Ако материјалот не е релевантен, одговори од своето знаење.\n\n"
        f"Материјал:\n{context}\n\nПрашање: {prompt}"
    )
else:
    content = prompt

reply = client.chat.completions.create(
    model=QWEN,
    messages=[{"role": "user", "content": content}],
    max_tokens=32768,
)
print(reply.choices[0].message.content)
