// ---------- Section switching ----------
const sections = document.querySelectorAll(".section");
const tabs = document.querySelectorAll(".tab");

function show(id) {
  if (id === "napredok") id = "statistika"; // old links
  if (!document.getElementById(id)) id = "prasaj";
  if (id === "najava" && currentUser) id = "statistika";
  sections.forEach((s) => (s.hidden = s.id !== id));
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.section === id));
  if (id === "statistika") window.loadStats?.(); // defined in stats.js
}

window.addEventListener("hashchange", () => show(location.hash.slice(1)));

// ---------- Account (optional) ----------
let currentUser = null;

const loginLink = document.getElementById("login-link");
const userBox = document.getElementById("user-box");
const userName = document.getElementById("user-name");

function setUser(user) {
  currentUser = user;
  loginLink.hidden = !!user;
  userBox.hidden = !user;
  userName.textContent = user ? user.name : "";
}

async function api(url, body) {
  const r = await fetch(url, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Грешка на серверот.");
  return data;
}

const SUBJECTS = { matematika: "Математика", makedonski: "Македонски јазик" };

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const authForm = document.getElementById("auth-form");
const authName = document.getElementById("auth-name");
const authEmail = document.getElementById("auth-email");
const authPassword = document.getElementById("auth-password");
const authError = document.getElementById("auth-error");
const authSubmit = document.getElementById("auth-submit");
const registerOnly = document.querySelectorAll(".register-only");
let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll(".switch").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  registerOnly.forEach((el) => (el.hidden = mode !== "register"));
  authName.required = mode === "register";
  authPassword.autocomplete = mode === "register" ? "new-password" : "current-password";
  authSubmit.textContent = mode === "register" ? "Направи профил" : "Најави се";
  authError.textContent = "";
}

document.querySelectorAll(".switch").forEach((btn) => btn.addEventListener("click", () => setAuthMode(btn.dataset.mode)));
// "Најави се" / "Направи профил" buttons elsewhere open the form in the right mode
document.querySelectorAll("[data-auth-mode]").forEach((a) => a.addEventListener("click", () => setAuthMode(a.dataset.authMode)));

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.textContent = "";
  authSubmit.disabled = true;
  try {
    const body = { email: authEmail.value, password: authPassword.value };
    if (authMode === "register") body.name = authName.value;
    const { user } = await api(authMode === "register" ? "/api/register" : "/api/login", body);
    setUser(user);
    authForm.reset();
    location.hash = "statistika";
  } catch (err) {
    authError.textContent = err.message;
  } finally {
    authSubmit.disabled = false;
  }
});

document.getElementById("logout").addEventListener("click", async () => {
  await api("/api/logout", {}).catch(() => {});
  setUser(null);
  location.hash = "prasaj";
  show("prasaj");
});

// Start: find out if we're logged in, then show the section from the URL
api("/api/me")
  .then(({ user }) => setUser(user))
  .catch(() => setUser(null))
  .finally(() => show(location.hash.slice(1)));


// ---------- Prompt section ----------
const form = document.getElementById("prompt-form");
const promptEl = document.getElementById("prompt");
const sendBtn = document.getElementById("send");
const answer = document.getElementById("answer");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  sendBtn.disabled = true;
  answer.hidden = false;
  answer.className = "card answer loading";
  answer.textContent = "Размислува…";
  try {
    const r = await fetch("/api/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptEl.value }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    answer.className = "card answer";
    answer.textContent = data.answer;
  } catch (err) {
    answer.className = "card answer error";
    answer.textContent = err.message;
  } finally {
    sendBtn.disabled = false;
  }
});

promptEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.ctrlKey) form.requestSubmit();
});

// ---------- Practice section ----------
// Real past matura exams, served by the backend from exams/*.json.
const LETTERS = "АБВГ";

const subjectEl = document.getElementById("subject");
const yearEl = document.getElementById("year");
const startBtn = document.getElementById("start");
const countField = document.getElementById("count-field");
const countEl = document.getElementById("count");
const MIX = "mix"; // value of the "mixed exam" option
const practice = document.getElementById("practice");
const result = document.getElementById("result");
const counter = document.getElementById("counter");
const scoreEl = document.getElementById("score");
const bar = document.getElementById("bar");
const passageEl = document.getElementById("passage");
const qText = document.getElementById("q-text");
const optionsEl = document.getElementById("options");
const openBox = document.getElementById("open-box");
const openInput = document.getElementById("open-input");
const revealBtn = document.getElementById("reveal");
const keyBox = document.getElementById("key-box");
const feedback = document.getElementById("feedback");
const nextBtn = document.getElementById("next");
const sourceEl = document.getElementById("exam-source");

let examList = [];
let exam = null;
let questions = [];
let index = 0;
let score = 0;
let given = []; // answers for saving: { question, topic, correct, type }
let startedAt = 0;

// ---------- Exam timer: 3 h 30 min, like the real matura ----------
const EXAM_SECONDS = 3.5 * 60 * 60;
const timerEl = document.getElementById("timer");
let deadline = 0;
let timerId = null;

function formatClock(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function tick() {
  // Based on the clock, not on counting ticks, so it stays right in background tabs
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  timerEl.textContent = formatClock(left);
  timerEl.classList.toggle("warn", left <= 30 * 60 && left > 10 * 60);
  timerEl.classList.toggle("danger", left <= 10 * 60);
  if (left === 0) finishExam(true);
}

function startTimer() {
  stopTimer();
  deadline = Date.now() + EXAM_SECONDS * 1000;
  tick();
  timerId = setInterval(tick, 1000);
}

function stopTimer() {
  clearInterval(timerId);
  timerId = null;
}

// Text from the exams may contain LaTeX ($...$) and **bold** from the transcription.
function setRich(el, text) {
  el.textContent = String(text).replace(/\*\*/g, "");
  if (window.renderMathInElement) {
    window.renderMathInElement(el, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
      ],
      throwOnError: false,
    });
  }
}

async function loadExamList() {
  try {
    examList = await api("/api/exams");
  } catch {
    examList = [];
  }
  fillExams();
}

function fillExams() {
  const list = examList.filter((e) => e.subject === subjectEl.value);
  const total = list.reduce((n, e) => n + e.count, 0);
  yearEl.innerHTML = list.length
    ? `<option value="${MIX}">🎲 Мешан тест · сите години</option>` +
      list.map((e) => `<option value="${e.id}">${e.year} · ${e.session === "jun" ? "јуни" : "август"} (${e.count} задачи)</option>`).join("")
    : `<option value="">Нема испити</option>`;
  countEl.max = Math.min(total, 100) || 1;
  countEl.title = `од вкупно ${total} прашања`;
  startBtn.disabled = !list.length;
  syncCountField();
}

// The question count only applies to the mixed exam
function syncCountField() {
  countField.hidden = yearEl.value !== MIX;
}

function questionCount() {
  const n = Math.round(Number(countEl.value));
  const clamped = Math.min(Math.max(Number.isFinite(n) ? n : 10, 1), Number(countEl.max));
  countEl.value = clamped;
  return clamped;
}

subjectEl.addEventListener("change", fillExams);
yearEl.addEventListener("change", syncCountField);
countEl.addEventListener("change", questionCount);
countEl.addEventListener("keydown", (e) => { if (e.key === "Enter") startBtn.click(); });
loadExamList();

startBtn.addEventListener("click", async () => {
  if (!yearEl.value) return;
  startBtn.disabled = true;
  try {
    exam = yearEl.value === MIX
      ? await api(`/api/exams/mix?subject=${encodeURIComponent(subjectEl.value)}&count=${questionCount()}`)
      : await api(`/api/exams/${encodeURIComponent(yearEl.value)}`);
  } catch (err) {
    alert(err.message);
    return;
  } finally {
    startBtn.disabled = false;
  }
  questions = exam.questions;
  index = 0;
  score = 0;
  given = [];
  startedAt = Date.now();
  startTimer();
  result.hidden = true;
  practice.hidden = false;
  sourceEl.textContent = `Извор: ${exam.source}`;
  renderQuestion();
  practice.scrollIntoView({ behavior: "smooth", block: "start" });
});

function renderQuestion() {
  const item = questions[index];
  // In a mixed exam, say which past exam the question comes from
  const origin = item.from ? `${item.from}, задача ${item.n ?? "?"}` : `Задача ${item.n ?? index + 1}`;
  counter.textContent = `${origin} · ${index + 1} од ${questions.length} · ${item.topic}`;
  scoreEl.textContent = `Точни: ${score}`;
  bar.style.width = `${(index / questions.length) * 100}%`;

  // Reading passage (Macedonian), collapsed when it's long
  const passage = item.passage && exam.passages.find((p) => p.id === item.passage);
  passageEl.hidden = !passage;
  if (passage) {
    passageEl.open = passage.text.length < 1200;
    passageEl.querySelector("summary").textContent = passage.title || "Текст";
    setRich(passageEl.querySelector("div"), passage.text);
  }

  setRich(qText, item.q);
  feedback.textContent = "";
  feedback.className = "feedback";
  nextBtn.hidden = true;
  optionsEl.innerHTML = "";
  keyBox.hidden = true;

  if (item.type === "mc") {
    openBox.hidden = true;
    item.options.forEach((text, i) => {
      const btn = document.createElement("button");
      btn.className = "option";
      setRich(btn, `${LETTERS[i]}) ${text}`);
      btn.addEventListener("click", () => choose(i));
      optionsEl.appendChild(btn);
    });
  } else {
    openBox.hidden = false;
    openInput.value = "";
    openInput.disabled = false;
    revealBtn.hidden = false;
    openInput.focus();
  }
}

function record(correct) {
  const item = questions[index];
  given.push({ question: `${exam.id} #${item.n}`, topic: item.topic, correct, type: item.type });
  if (correct) score++;
  scoreEl.textContent = `Точни: ${score}`;
  nextBtn.textContent = index + 1 < questions.length ? "Следно" : "Види резултат";
  nextBtn.hidden = false;
}

function choose(i) {
  const item = questions[index];
  const buttons = optionsEl.querySelectorAll(".option");
  buttons.forEach((b) => (b.disabled = true));
  buttons[item.answer].classList.add("correct");

  if (i === item.answer) {
    feedback.textContent = "Точно!";
    feedback.className = "feedback ok";
  } else {
    buttons[i].classList.add("wrong");
    feedback.textContent = `Неточно. Точниот одговор е ${LETTERS[item.answer]}.`;
    feedback.className = "feedback bad";
  }
  record(i === item.answer);
}

// Open questions: the student writes an answer, sees the official key, and marks it themselves.
revealBtn.addEventListener("click", () => {
  const item = questions[index];
  openInput.disabled = true;
  revealBtn.hidden = true;
  keyBox.hidden = false;
  setRich(keyBox.querySelector(".key-text"), item.answer_text);
});

keyBox.querySelectorAll("[data-self]").forEach((btn) =>
  btn.addEventListener("click", () => {
    const correct = btn.dataset.self === "yes";
    keyBox.hidden = true;
    feedback.textContent = correct ? "Одлично!" : "Запомни го точниот одговор за следниот пат.";
    feedback.className = correct ? "feedback ok" : "feedback bad";
    record(correct);
  })
);

nextBtn.addEventListener("click", () => {
  index++;
  if (index < questions.length) return renderQuestion();
  finishExam(false);
});

// Ends the exam: after the last question, or when the time runs out.
// Unanswered questions count as not correct.
function finishExam(timedOut) {
  if (practice.hidden) return; // already finished
  stopTimer();
  bar.style.width = "100%";
  practice.hidden = true;
  result.hidden = false;
  const pct = Math.round((score / questions.length) * 100);

  // Weakest topics in this attempt
  const byTopic = {};
  for (const g of given) {
    byTopic[g.topic] ??= { ok: 0, all: 0 };
    byTopic[g.topic].all++;
    if (g.correct) byTopic[g.topic].ok++;
  }
  const weak = Object.entries(byTopic)
    .filter(([, t]) => t.ok / t.all < 0.6)
    .sort((a, b) => a[1].ok / a[1].all - b[1].ok / b[1].all)
    .map(([name, t]) => `${escapeHtml(name)} (${t.ok}/${t.all})`);

  const unanswered = questions.length - given.length;
  result.innerHTML = `
    ${timedOut ? `<p class="time-up">⏰ Времето истече.${unanswered ? ` Неодговорени прашања: ${unanswered}.` : ""}</p>` : ""}
    <p>${escapeHtml(exam.title)}</p>
    <p class="big">${score} / ${questions.length}</p>
    <p>${pct}% точни одговори</p>
    ${weak.length ? `<p class="weak-list">Вежбај повеќе: ${weak.join(", ")}</p>` : ""}
    <p id="saved-note" class="saved-note"></p>
    <p class="hint">Време: ${formatClock(Math.min(EXAM_SECONDS, Math.round((Date.now() - startedAt) / 1000)))} од ${formatClock(EXAM_SECONDS)}</p>
    <button class="btn" onclick="document.getElementById('start').click()">${exam.mixed ? "Нов мешан тест" : "Обиди се повторно"}</button>`;
  saveAttempt();
}

async function saveAttempt() {
  const note = document.getElementById("saved-note");
  if (!currentUser) {
    note.innerHTML = `<a href="#najava">Најави се</a> за да ги зачуваш резултатите и да ја следиш статистиката.`;
    return;
  }
  try {
    await api("/api/attempts", {
      subject: exam.subject,
      year: exam.mixed ? `Мешан тест (${questions.length})` : `${exam.year} ${exam.session === "jun" ? "јуни" : "август"}`,
      score,
      total: questions.length,
      answers: given,
      exam_id: exam.id,
      duration_seconds: Math.round((Date.now() - startedAt) / 1000),
    });
    note.innerHTML = `Зачувано. Види ја <a href="#statistika">твојата статистика</a>.`;
  } catch (err) {
    note.textContent = `Не е зачувано: ${err.message}`;
  }
}

// ---------- Light / dark theme ----------
// The saved choice is applied in <head> before paint; this wires up the toggle button.
const themeToggle = document.getElementById("theme-toggle");

function syncThemeButton() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeToggle.textContent = dark ? "☀" : "☾";
  const label = dark ? "Светла тема" : "Темна тема";
  themeToggle.title = label;
  themeToggle.setAttribute("aria-label", label);
}

themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch {}
  syncThemeButton();
  window.dispatchEvent(new Event("themechange")); // charts redraw in the new colors
});

syncThemeButton();

// ---------- Load animation ----------
// The splash fades out by itself (CSS); remove it afterwards, and drop the intro
// class so switching tabs later uses the normal quick fade.
(function finishIntro() {
  const splash = document.getElementById("splash");
  const root = document.documentElement;
  const splashShown = !root.classList.contains("no-splash");
  try { sessionStorage.setItem("splashSeen", "1"); } catch {}
  setTimeout(() => splash?.remove(), splashShown ? 1600 : 0);
  setTimeout(() => root.classList.remove("intro"), splashShown ? 2400 : 1300);
})();
