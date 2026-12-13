import sys

from rag import ask_model, embed, load_index, load_notes, retrieve, search_notes

# UTF-8 in and out, so Cyrillic survives the pipe on Windows
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

# Team study notes are used only when a section really matches the question
# (measured with OpenAI text-embedding-3-small: matching Macedonian questions mostly 0.47-0.95,
# maths, English and off-topic questions at most 0.42).
NOTES_MIN_SCORE = 0.45

# Rules go in the system message, so the model keeps them apart from the student's question
SYSTEM = (
    "Ти си помошник за подготовка за државна матура во Македонија (математика, македонски јазик "
    "и литература, англиски јазик). Одговараш на македонски, јасно и чекор по чекор, на ниво на "
    "матурант.\n"
    "- Кај математика: покажи ги чекорите и провери ја пресметката пред конечниот одговор.\n"
    "- Ако не си сигурен во некој факт (датум, автор, дело, правило), кажи го тоа отворено "
    "наместо да погодуваш.\n"
    "- Ако е даден материјал, користи го само ако е релевантен. Ако белешките по програмата го "
    "покриваат прашањето, потпри го одговорот на нив, држи се до нивните факти и наведи ги, на пр. [Б1]. "
    "Ако материјалот не е релевантен, одговори од своето знаење и не го спомнувај."
)

prompt = sys.stdin.read().strip() or "Колку е 2+2?"

# Embed the question only if there is a search index built with the current embedding model
q_vector = embed([prompt])[0] if (load_notes() or load_index()) else None
notes = [n for n in search_notes(prompt, q_vector, k=3) if n["score"] >= NOTES_MIN_SCORE] if q_vector is not None else []
passages = retrieve(prompt, k=3, q_vector=q_vector) if q_vector is not None else []  # empty if build_index.py hasn't been run

parts = []
if notes:
    parts.append(
        "Белешки по матурската програма за македонски јазик и литература (најдоверлив извор):\n"
        + "\n\n".join(f"[Б{i + 1}] {n['section']}\n{n['text']}" for i, n in enumerate(notes))
    )
if passages:
    parts.append("Дополнителен материјал:\n" + "\n\n".join(f"[{i + 1}] {p['text']}" for i, p in enumerate(passages)))

content = ("\n\n".join(parts) + f"\n\nПрашање: {prompt}") if parts else prompt

answer, finish = ask_model(
    [{"role": "system", "content": SYSTEM}, {"role": "user", "content": content}],
    temperature=0.2,  # steady, factual answers rather than creative ones
)
answer = answer.strip()
if finish == "length":
    answer = (answer + "\n\n_(Одговорот е скратен поради должината. Постави поконкретно прашање за остатокот.)_"
              if answer else "Одговорот стана предолг и беше прекинат. Обиди се со пократко или поконкретно прашање.")
print(answer)
