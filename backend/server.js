const express = require("express");
const bcrypt = require("bcryptjs");
const { spawn } = require("child_process");
const path = require("path");
const db = require("./db");
const { computeStats } = require("./stats");

const app = express();
const PORT = process.env.PORT || 3000;
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const COOKIE = "sid";

app.set("trust proxy", true); // RepoRun serves us behind an HTTPS ingress
app.use(express.json({ limit: "200kb" }));
app.use(express.static(path.join(__dirname, "..", "frontend")));

// ---------- Sessions (optional login) ----------
function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
}

// Every request gets req.user if a valid session cookie is present; guests get undefined.
app.use((req, res, next) => {
  req.sessionToken = readCookie(req, COOKIE);
  req.user = db.userForSession(req.sessionToken);
  next();
});

function setSessionCookie(req, res, userId) {
  const { token, maxAge } = db.createSession(userId);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge });
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Најави се за ова." });
  next();
}

// ---------- Limits on login and registration attempts (in memory) ----------
// Counts events per key (an IP address or an e-mail) within a time window.
function attemptLimiter(max, windowMs) {
  const hits = new Map(); // key -> { count, reset }
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, 10 * 60 * 1000).unref();
  return {
    blocked: (key) => { const h = hits.get(key); return !!h && h.reset > Date.now() && h.count >= max; },
    hit: (key) => {
      const now = Date.now();
      const h = hits.get(key);
      if (!h || h.reset <= now) hits.set(key, { count: 1, reset: now + windowMs });
      else h.count++;
    },
    clear: (key) => hits.delete(key),
  };
}
const envInt = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const MIN15 = 15 * 60 * 1000;
const failedLoginsByIp = attemptLimiter(envInt("LOGIN_FAILS_PER_IP", 20), MIN15);
const failedLoginsByEmail = attemptLimiter(envInt("LOGIN_FAILS_PER_EMAIL", 5), MIN15);
const registrationsByIp = attemptLimiter(envInt("REGISTER_PER_IP_HOUR", 10), 60 * 60 * 1000);
const TOO_MANY = "Премногу обиди. Обиди се повторно за 15 минути.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_MAX = 60;

app.post("/api/register", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const name = String(req.body.name || "").trim();
  const password = String(req.body.password || "");

  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Внеси валидна е-пошта." });
  if (!name) return res.status(400).json({ error: "Внеси име." });
  if (name.length > NAME_MAX) return res.status(400).json({ error: `Името може да има најмногу ${NAME_MAX} знаци.` });
  if (password.length < 6) return res.status(400).json({ error: "Лозинката мора да има барем 6 знаци." });
  if (db.findUserByEmail(email)) return res.status(409).json({ error: "Веќе постои профил со оваа е-пошта." });
  if (registrationsByIp.blocked(req.ip)) {
    return res.status(429).json({ error: "Премногу нови профили од оваа мрежа. Обиди се повторно подоцна." });
  }
  registrationsByIp.hit(req.ip);

  const hash = await bcrypt.hash(password, 10);
  const id = db.createUser(email, name, hash);
  setSessionCookie(req, res, id);
  res.json({ user: { id, email, name } });
});

app.post("/api/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (failedLoginsByIp.blocked(req.ip) || failedLoginsByEmail.blocked(email)) {
    return res.status(429).json({ error: TOO_MANY });
  }
  const user = db.findUserByEmail(email);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    failedLoginsByIp.hit(req.ip);
    failedLoginsByEmail.hit(email);
    return res.status(401).json({ error: "Погрешна е-пошта или лозинка." });
  }
  failedLoginsByEmail.clear(email);
  setSessionCookie(req, res, user.id);
  res.json({ user: { id: user.id, email: user.email, name: user.name } });
});

app.post("/api/logout", (req, res) => {
  db.deleteSession(req.sessionToken);
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

app.get("/api/me", (req, res) => res.json({ user: req.user || null }));

// ---------- Profile settings (logged-in users) ----------
// Changing the e-mail or password, resetting statistics and deleting the
// account all need the current password.
async function checkPassword(req, res) {
  const user = db.findUserById(req.user.id);
  const ok = user && (await bcrypt.compare(String(req.body.current_password || ""), user.password_hash));
  if (!ok) res.status(403).json({ error: "Погрешна тековна лозинка." });
  return ok;
}

app.patch("/api/me", requireUser, async (req, res) => {
  const name = String(req.body.name ?? req.user.name).trim();
  const email = String(req.body.email ?? req.user.email).trim().toLowerCase();
  if (!name) return res.status(400).json({ error: "Внеси име." });
  if (name.length > NAME_MAX) return res.status(400).json({ error: `Името може да има најмногу ${NAME_MAX} знаци.` });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Внеси валидна е-пошта." });

  if (email !== req.user.email.toLowerCase()) {
    if (!(await checkPassword(req, res))) return;
    const other = db.findUserByEmail(email);
    if (other && other.id !== req.user.id) return res.status(409).json({ error: "Веќе постои профил со оваа е-пошта." });
  }
  db.updateProfile(req.user.id, name, email);
  res.json({ user: { ...req.user, name, email } });
});

app.post("/api/me/password", requireUser, async (req, res) => {
  const next = String(req.body.new_password || "");
  if (next.length < 6) return res.status(400).json({ error: "Новата лозинка мора да има барем 6 знаци." });
  if (!(await checkPassword(req, res))) return;
  db.updatePassword(req.user.id, await bcrypt.hash(next, 10), req.sessionToken);
  res.json({ ok: true });
});

app.post("/api/me/reset-stats", requireUser, async (req, res) => {
  if (!(await checkPassword(req, res))) return;
  res.json({ ok: true, deleted: db.deleteAttempts(req.user.id) });
});

app.post("/api/me/delete", requireUser, async (req, res) => {
  if (!(await checkPassword(req, res))) return;
  db.deleteUser(req.user.id);
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

// ---------- Saved attempts (logged-in only) ----------
const cleanAnswer = (a) => ({
  question: String(a?.question || "").slice(0, 1000),
  topic: a?.topic ? String(a.topic).slice(0, 100) : null,
  correct: !!a?.correct,
  type: a?.type === "mc" || a?.type === "open" ? a.type : null,
});
// ignore implausible durations (tab left open for days)
const cleanDuration = (d) => (Number.isInteger(d) && d > 0 && d < 6 * 3600 ? d : null);

// Live saving: each answer is saved as it is given, so the statistics update during the exam.
// The first call creates the attempt (no attempt_id) and returns its id for the next calls.
app.post("/api/attempts/live", requireUser, (req, res) => {
  const { attempt_id, subject, year, total, exam_id, duration_seconds, answer } = req.body;
  if (!answer || typeof answer !== "object") return res.status(400).json({ error: "Нема одговор." });
  if (!attempt_id && (!subject || !year || !Number.isInteger(total) || total < 1 || total > 200)) {
    return res.status(400).json({ error: "Неважечки податоци за обидот." });
  }
  const id = db.addLiveAnswer(req.user.id, {
    attemptId: Number.isInteger(attempt_id) ? attempt_id : null,
    subject: String(subject || ""),
    year: String(year || ""),
    total,
    examId: exam_id ? String(exam_id).slice(0, 100) : null,
    durationSeconds: cleanDuration(duration_seconds),
    answer: cleanAnswer(answer),
  });
  if (!id) return res.status(404).json({ error: "Обидот не е пронајден или е веќе завршен." });
  res.json({ id });
});

app.post("/api/attempts/:id/finish", requireUser, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !db.finishLiveAttempt(req.user.id, id, cleanDuration(req.body.duration_seconds))) {
    return res.status(404).json({ error: "Обидот не е пронајден или е веќе завршен." });
  }
  res.json({ id });
});

// Whole attempt at once (used when the exam ends without any saved answer)
app.post("/api/attempts", requireUser, (req, res) => {
  const { subject, year, score, total, answers, exam_id, duration_seconds } = req.body;
  if (!subject || !year || !Number.isInteger(score) || !Number.isInteger(total) || !Array.isArray(answers)) {
    return res.status(400).json({ error: "Неважечки податоци за обидот." });
  }
  const id = db.saveAttempt(req.user.id, {
    subject: String(subject),
    year: String(year),
    score,
    total,
    examId: exam_id ? String(exam_id).slice(0, 100) : null,
    durationSeconds: cleanDuration(duration_seconds),
    answers: answers.slice(0, 200).map(cleanAnswer),
  });
  res.json({ id });
});

app.get("/api/progress", requireUser, (req, res) => res.json(db.progress(req.user.id)));

app.get("/api/stats", requireUser, (req, res) => res.json(computeStats(db.statsRows(req.user.id))));

// ---------- Past exams (open to everyone) ----------
// Each data/exams/<subject>-<year>-<session>.json is one real matura test, built by scripts/build_exams.py.
const fs = require("fs");
const EXAMS_DIR = path.join(__dirname, "data", "exams");

function loadExams() {
  const exams = new Map();
  if (!fs.existsSync(EXAMS_DIR)) return exams;
  for (const file of fs.readdirSync(EXAMS_DIR)) {
    if (!file.endsWith(".json")) continue;
    try {
      const exam = JSON.parse(fs.readFileSync(path.join(EXAMS_DIR, file), "utf-8"));
      if (exam.id && Array.isArray(exam.questions) && exam.questions.length) exams.set(exam.id, exam);
    } catch (e) {
      console.error(`Skipping ${file}: ${e.message}`);
    }
  }
  return exams;
}

const EXAMS = loadExams();
console.log(`Loaded ${EXAMS.size} exams`);

// How many questions of each topic an exam has: { "Низи": 3, … }
function topicCounts(questions) {
  const counts = {};
  for (const q of questions) if (q.topic) counts[q.topic] = (counts[q.topic] || 0) + 1;
  return counts;
}

app.get("/api/exams", (req, res) => {
  const list = [...EXAMS.values()]
    .map(({ id, subject, year, session, title, questions, key }) => ({
      id, subject, year, session, title, count: questions.length, aiKey: key === "ai", topics: topicCounts(questions),
    }))
    .sort((a, b) => b.year - a.year || (a.session === "jun" ? -1 : 1));
  res.json(list);
});

// Mixed exam: `count` random questions from all past exams of one subject.
// Must stay above /api/exams/:id so "mix" isn't read as an exam id.
const crypto = require("crypto");
const MIX_MAX = 100;
const SESSION_NAMES = { jun: "јуни", avg: "август" };

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// With a topic: only that topic's questions, and no writing task.
function buildMix(subject, count, topic = "") {
  const exams = [...EXAMS.values()].filter((e) => e.subject === subject);
  const pool = exams.flatMap((e) => e.questions.filter((q) => !topic || q.topic === topic).map((q) => ({ q, e })));
  const picked = shuffle(pool).slice(0, Math.min(count, pool.length));

  // Questions on the same reading passage go next to each other
  const groupKey = ({ q, e }) => (q.passage ? `${e.id}:${q.passage}` : `${e.id}#${e.questions.indexOf(q)}`);
  const order = new Map();
  for (const item of picked) if (!order.has(groupKey(item))) order.set(groupKey(item), order.size);
  picked.sort((a, b) => order.get(groupKey(a)) - order.get(groupKey(b)));

  const passages = new Map();
  const questions = picked.map(({ q, e }) => {
    const from = `${e.year} ${SESSION_NAMES[e.session] || e.session}`;
    if (!q.passage) return { ...q, from };
    const id = `${e.id}:${q.passage}`; // passage ids are only unique within one exam
    const p = (e.passages || []).find((x) => x.id === q.passage);
    if (p && !passages.has(id)) passages.set(id, { ...p, id, title: `${p.title || "Текст"} (${from})` });
    return { ...q, from, passage: p ? id : undefined };
  });

  const used = [...new Set(picked.map(({ e }) => e))]
    .sort((a, b) => b.year - a.year || (a.session === "jun" ? -1 : 1))
    .map((e) => `${e.year} ${SESSION_NAMES[e.session] || e.session}`);
  const subjectTitle = (exams[0].title || subject).split(" · ")[0];
  // Writing tasks of one random past exam (Macedonian: the essay; English: email + essay)
  const withWriting = topic ? [] : exams.filter((e) => e.essay || e.writing);
  const wExam = withWriting.length ? withWriting[crypto.randomInt(withWriting.length)] : null;
  const wFrom = wExam ? `${wExam.year} ${SESSION_NAMES[wExam.session] || wExam.session}` : "";
  const essay = wExam?.essay ? { ...wExam.essay, exam_id: wExam.id, from: wFrom } : undefined;
  const writing = wExam?.writing ? wExam.writing.map((t) => ({ ...t, exam_id: wExam.id, from: wFrom })) : undefined;
  return {
    id: `mix-${subject}`,
    subject,
    year: "Мешан тест",
    session: "mix",
    mixed: true,
    topic: topic || undefined,
    title: topic
      ? `${subjectTitle} · ${topic} · мешан тест (${questions.length} прашања)`
      : `${subjectTitle} · мешан тест (${questions.length} прашања)`,
    source: `Случајни прашања од државна матура (${used.join(", ")}) — matura.gov.mk (Биро за развој на образованието)`,
    passages: [...passages.values()],
    questions,
    essay,
    writing,
  };
}

app.get("/api/exams/mix", (req, res) => {
  const subject = String(req.query.subject || "");
  const count = Number(req.query.count);
  if (![...EXAMS.values()].some((e) => e.subject === subject)) {
    return res.status(404).json({ error: "Нема испити за овој предмет." });
  }
  if (!Number.isInteger(count) || count < 1 || count > MIX_MAX) {
    return res.status(400).json({ error: `Изберете од 1 до ${MIX_MAX} прашања.` });
  }
  const topic = String(req.query.topic || "");
  if (topic && ![...EXAMS.values()].some((e) => e.subject === subject && e.questions.some((q) => q.topic === topic))) {
    return res.status(404).json({ error: "Нема прашања за оваа тема." });
  }
  res.json(buildMix(subject, count, topic));
});

// ?topic=… gives only that topic's questions from the exam (and its reading texts), without the writing task
app.get("/api/exams/:id", (req, res) => {
  const exam = EXAMS.get(req.params.id);
  if (!exam) return res.status(404).json({ error: "Испитот не е пронајден." });
  const topic = String(req.query.topic || "");
  if (!topic) return res.json(exam);
  const questions = exam.questions.filter((q) => q.topic === topic);
  if (!questions.length) return res.status(404).json({ error: "Нема прашања за оваа тема во овој испит." });
  const used = new Set(questions.map((q) => q.passage).filter(Boolean));
  const { essay, writing, ...rest } = exam;
  res.json({
    ...rest,
    topic,
    title: `${exam.title} · ${topic} (${questions.length} прашања)`,
    passages: (exam.passages || []).filter((p) => used.has(p.id)),
    questions,
  });
});

// ---------- Model requests (logged-in users, with daily limits) ----------
// MODEL_CONCURRENCY requests run at once; others wait in a short queue
// (first come, first served) instead of being turned away.
const MODEL_TIMEOUT_MS = 6 * 60 * 1000; // the scripts retry temporary errors within this
const MODEL_CONCURRENCY = Math.max(1, envInt("MODEL_CONCURRENCY", 4));
const MAX_WAITING = envInt("MODEL_MAX_WAITING", 20);
let running = 0;
const queue = []; // functions waiting for a free slot

// Runs a Python script with `input` on stdin and resolves with its stdout.
const AI_DIR = path.join(__dirname, "ai"); // the Python scripts

function runPython(script, input) {
  return new Promise((resolve, reject) => {
    const py = spawn(PYTHON, [path.join(AI_DIR, script)], {
      cwd: AI_DIR,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { py.kill(); reject(new Error("timeout")); }, MODEL_TIMEOUT_MS);
    py.stdout.on("data", (d) => (out += d));
    py.stderr.on("data", (d) => (err += d));
    py.on("close", (code) => {
      clearTimeout(timer);
      // retries, cut-off replies and rejected grades are logged even when the script succeeds
      if (code === 0 && err.trim()) console.warn(`[${script}] ${err.trim()}`);
      if (code === 0) resolve(out.trim());
      else reject(new Error(err || `exit ${code}`));
    });
    py.on("error", (e) => { clearTimeout(timer); reject(e); });
    py.stdin.end(input, "utf-8");
  });
}

// Wraps a model call: at most MODEL_CONCURRENCY at once, the rest wait in line;
// errors are logged and answered politely. onFail runs when the call did not succeed.
function withModel(res, work, onFail = () => {}) {
  if (running >= MODEL_CONCURRENCY && queue.length >= MAX_WAITING) {
    onFail();
    return res.status(429).json({ error: "Моделот е зафатен: има повеќе барања во ред. Обиди се повторно за малку." });
  }
  const start = async () => {
    running++;
    try {
      if (res.req.socket.destroyed) { onFail(); return; } // the user left while waiting: don't spend the model on it
      await work();
    } catch (e) {
      console.error(`[model] ${e.message}`);
      onFail();
      if (!res.headersSent) res.status(500).json({ error: "Барањето до моделот не успеа. Обиди се повторно." });
    } finally {
      running--;
      queue.shift()?.();
    }
  };
  if (running < MODEL_CONCURRENCY) start();
  else queue.push(start);
}

// ---------- Daily AI limits (they protect the OpenAI budget) ----------
// Per logged-in user and day, plus one total for the whole site (in case of many new accounts).
const AI_LIMITS = {
  chat: { perUser: envInt("AI_CHAT_PER_DAY", 30), what: "прашања до помошникот" },
  grade: { perUser: envInt("AI_GRADES_PER_DAY", 10), what: "оценувања на есеј" },
};
const AI_TOTAL_PER_DAY = envInt("AI_TOTAL_PER_DAY", 1000);
const skopjeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Skopje" }); // YYYY-MM-DD
const today = () => skopjeDay.format(new Date());
let prunedDay = "";

// Reserves one AI use for req.user; answers 429 and returns null if a limit is reached.
// The returned function gives the use back (for calls that failed).
function takeAiUse(req, res, kind) {
  const day = today();
  if (prunedDay !== day) { db.pruneAiUsage(day); prunedDay = day; } // old days are not needed
  const { perUser, what } = AI_LIMITS[kind];
  if (db.aiUsage(req.user.id, day, kind) >= perUser) {
    res.status(429).json({ error: `Го искористи денешниот лимит (${perUser} ${what}). Обиди се повторно утре.` });
    return null;
  }
  if (db.aiUsageTotal(day) >= AI_TOTAL_PER_DAY) {
    res.status(429).json({ error: "AI помошникот го достигна денешниот лимит за целата страница. Обиди се повторно утре." });
    return null;
  }
  db.addAiUsage(req.user.id, day, kind, 1);
  return () => db.addAiUsage(req.user.id, day, kind, -1);
}

// The AI features need a (free) account, so the daily limits can be counted per person
function requireUserForAi(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Најави се (бесплатно) за да го користиш AI помошникот." });
  next();
}
const PROMPT_MAX = 2000;

app.post("/api/prompt", requireUserForAi, (req, res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "Prompt is empty." });
  if (prompt.length > PROMPT_MAX) return res.status(400).json({ error: `Прашањето е предолго (најмногу ${PROMPT_MAX} знаци).` });
  const giveBack = takeAiUse(req, res, "chat");
  if (!giveBack) return;
  withModel(res, async () => res.json({ answer: await runPython("main.py", prompt) }), giveBack);
});

// Writing graded with the official matura criteria:
//   mk-essay (default): Macedonian essay, 13 points (grade_essay.py)
//   en-email / en-essay: English task 6 (5 points) and task 7 (20 points) (grade_writing_en.py)
const RUBRICS = {
  // under 250 or over 470 words the grader returns 0/13 itself, without the model
  "mk-essay": { script: "grade_essay.py", minWords: 1, min: 250, max: 470 },
  "en-email": { script: "grade_writing_en.py", kind: "email", minWords: 10, min: 60, max: 80 },
  "en-essay": { script: "grade_writing_en.py", kind: "essay", minWords: 30, min: 200, max: 220 },
};

app.post("/api/essay/grade", requireUserForAi, (req, res) => {
  const rubric = RUBRICS[req.body.rubric || "mk-essay"];
  if (!rubric) return res.status(400).json({ error: "Непознат вид на задача." });
  const text = String(req.body.text || "").trim();
  const topic = req.body.topic || {};
  const words = text ? text.split(/\s+/).length : 0;
  if (words < rubric.minWords) return res.status(400).json({ error: `Текстот е премногу краток за оценување (најмалку ${rubric.minWords} збора).` });
  if (text.length > 20000) return res.status(400).json({ error: "Текстот е предолг за оценување." });
  if (!topic.title) return res.status(400).json({ error: "Избери тема за есејот." });

  const input = JSON.stringify({
    text,
    kind: rubric.kind,
    task: String(req.body.task || "").slice(0, 4000),
    topic: { title: String(topic.title), guidance: (Array.isArray(topic.guidance) ? topic.guidance : []).map(String).slice(0, 12) },
    min_words: Number(req.body.min_words) || rubric.min,
    max_words: Number(req.body.max_words) || rubric.max,
  });
  // A Macedonian essay outside the word range gets 0/13 without the model, so it doesn't count
  const usesModel = !(rubric.script === "grade_essay.py" && (words < rubric.min || words > rubric.max));
  const giveBack = usesModel ? takeAiUse(req, res, "grade") : () => {};
  if (!giveBack) return;
  withModel(res, async () => res.json(JSON.parse(await runPython(rubric.script, input))), giveBack);
});

app.get("/health", (req, res) => res.send("ok"));

// Start listening only when run directly (`node server.js`), not when imported by tests.
if (require.main === module) {
  app.listen(PORT, () => console.log(`http://localhost:${PORT}`));
}

module.exports = app;
