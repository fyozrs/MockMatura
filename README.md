# MockMatura

**Вежбај за државната матура на вистински тестови од претходните години.**
Practice for the Macedonian state matura on real past exams — with instant feedback,
AI grading of essays against the official criteria, and progress statistics.

Made by team **Triple M** at AJ HACK · VEZILKA Hackathon 2026 (FINKI, Skopje).
This is a student project, **not** an official page of the state matura.

## Features

- **Past exams** — 29 official exams in mathematics, Macedonian language and literature, and English
  (2018–2025), with the official answer keys. Answers written by AI where no official key exists
  are clearly marked as such.
- **Exam mode** — timer, navigation between questions in any order, answer key and feedback,
  or a mixed test from all years.
- **Essay grading with AI** — the Macedonian essay (13 points) and the English email and essay
  (5 and 20 points) are graded against the official criteria. The hard rules (word limits,
  paragraph count, score caps, penalties) are enforced in code, not left to the model.
- **Study assistant** — a chat that answers in Macedonian and, for language and literature,
  cites study notes built from the official exam programme (RAG).
- **Statistics** — results per subject, topic and week, saved after every answer.
- **Resources** — official exam programmes, past-exam collections and useful links.
- **Accessibility** — a dyslexia-friendly font with Macedonian Cyrillic (Andika) and larger question text.
- **Countdown** to the first matura exam.

Accounts are optional; the AI features need a free account and have daily limits.

## Tech stack

- **Backend:** Node.js 24, Express, SQLite (better-sqlite3), cookie sessions
- **AI:** Python scripts (`backend/ai/`) using the OpenAI API — `gpt-4.1-mini` for chat and grading,
  `text-embedding-3-small` for the study-notes search
- **Frontend:** plain HTML, CSS and JavaScript (`frontend/`), KaTeX for formulas
- **Deployment:** Docker, with Caddy for HTTPS

## Run it locally

Requirements: Node.js 24, Python 3.11+, an OpenAI API key.

```sh
npm install
pip install openai python-dotenv numpy
cp .env.example .env      # then put your OPENAI_API_KEY in .env
npm start                 # http://localhost:3000
```

Without an API key everything works except the chat and the essay grading.

Tests (they never call the model):

```sh
npm test
```

## Host it yourself

See **[deploy/SETUP.md](deploy/SETUP.md)**: a step-by-step guide for a small Ubuntu server with
Docker, automatic HTTPS, daily database backups and updates.

## Settings (`.env`)

| Setting | Default | Meaning |
|---|---|---|
| `OPENAI_API_KEY` | — | required for the chat and grading |
| `OPENAI_MODEL` | `gpt-4.1-mini` | chat and grading model |
| `OPENAI_EMBED_MODEL` | `text-embedding-3-small` | study-notes search (rebuild the notes if you change it) |
| `AI_CHAT_PER_DAY` | 30 | chat questions per user per day |
| `AI_GRADES_PER_DAY` | 10 | essay grades per user per day |
| `AI_TOTAL_PER_DAY` | 1000 | AI uses per day for the whole site |
| `MODEL_CONCURRENCY` | 4 | model requests at the same time |
| `DOMAIN` | — | your domain, for self-hosting |
| `DATA_DIR` | `.stack-data` | where the database is kept |

## Project layout

```
frontend/            the website (index.html, app.js, styles.css, …)
backend/server.js    the web server and API
backend/db.js        the database
backend/ai/          chat (main.py), grading (grade_essay.py, grade_writing_en.py), search (rag.py)
backend/data/exams/  the exams, one JSON file per exam
backend/data/knowledge/  study notes for the assistant
backend/scripts/     tools that turn exam PDFs into exam files
deploy/              self-hosting: Caddy config, backup script, setup guide
```

## Adding an exam

The exam files in `backend/data/exams/` are made from the official PDFs in two steps, without a
language model: `backend/scripts/pdf_to_json.py` reads the test and its answer key, and
`backend/scripts/json_to_exam.py` writes the exam file. See the notes at the top of each script.
Check every answer against the official key before adding an exam.

## Sources and responsible use

- The exams and answer keys are from [matura.gov.mk](http://www.matura.gov.mk)
  (Биро за развој на образованието). They belong to their authors.
- AI answers and grades can be wrong: grades are estimates against the official criteria,
  not official results, and the site says so.
- What the site stores and what is sent to OpenAI is described on its privacy page (`#privatnost`).
