// ---------- Section switching ----------
const sections = document.querySelectorAll(".section");
const tabs = document.querySelectorAll(".tab");

function show(id) {
  if (!document.getElementById(id)) id = "prasaj";
  if (id === "napredok" && !currentUser) id = "najava";
  if (id === "najava" && currentUser) id = "napredok";
  sections.forEach((s) => (s.hidden = s.id !== id));
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.section === id));
  if (id === "napredok") loadProgress();
}

window.addEventListener("hashchange", () => show(location.hash.slice(1)));

// ---------- Account (optional) ----------
let currentUser = null;

const loginLink = document.getElementById("login-link");
const userBox = document.getElementById("user-box");
const userName = document.getElementById("user-name");
const progressTab = document.getElementById("tab-progress");

function setUser(user) {
  currentUser = user;
  loginLink.hidden = !!user;
  userBox.hidden = !user;
  progressTab.hidden = !user;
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

const authForm = document.getElementById("auth-form");
const authName = document.getElementById("auth-name");
const authEmail = document.getElementById("auth-email");
const authPassword = document.getElementById("auth-password");
const authError = document.getElementById("auth-error");
const authSubmit = document.getElementById("auth-submit");
const registerOnly = document.querySelectorAll(".register-only");
let authMode = "login";

document.querySelectorAll(".switch").forEach((btn) =>
  btn.addEventListener("click", () => {
    authMode = btn.dataset.mode;
    document.querySelectorAll(".switch").forEach((b) => b.classList.toggle("active", b === btn));
    registerOnly.forEach((el) => (el.hidden = authMode !== "register"));
    authName.required = authMode === "register";
    authPassword.autocomplete = authMode === "register" ? "new-password" : "current-password";
    authSubmit.textContent = authMode === "register" ? "Направи профил" : "Најави се";
    authError.textContent = "";
  })
);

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
    location.hash = "napredok";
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

// ---------- Progress ----------
const SUBJECTS = { matematika: "Математика", makedonski: "Македонски јазик" };

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function loadProgress() {
  const topicsEl = document.getElementById("topics");
  const attemptsEl = document.getElementById("attempts");
  try {
    const { attempts, topics } = await api("/api/progress");

    topicsEl.innerHTML = topics.length
      ? topics.map((t) => {
          const pct = Math.round((t.correct / t.total) * 100);
          return `<div class="topic ${pct < 60 ? "weak" : ""}">
            <div class="topic-head"><span>${escapeHtml(SUBJECTS[t.subject] || t.subject)} · ${escapeHtml(t.topic)}</span>
            <span>${t.correct}/${t.total} (${pct}%)</span></div>
            <div class="topic-bar"><div style="width:${pct}%"></div></div></div>`;
        }).join("")
      : `<p class="empty">Сè уште нема податоци. Реши испит во „Вежбај“.</p>`;

    attemptsEl.innerHTML = attempts.length
      ? `<table><tr><th>Датум</th><th>Предмет</th><th>Година</th><th>Резултат</th></tr>${attempts.map((a) =>
          `<tr><td>${escapeHtml(a.finished_at.slice(0, 16))}</td><td>${escapeHtml(SUBJECTS[a.subject] || a.subject)}</td>
           <td>${escapeHtml(a.year)}</td><td>${a.score}/${a.total}</td></tr>`).join("")}</table>`
      : `<p class="empty">Нема зачувани обиди.</p>`;
  } catch (err) {
    topicsEl.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    attemptsEl.innerHTML = "";
  }
}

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
// Placeholder questions: replace with your real past exams (e.g. loaded from /api/exams).
const EXAMS = {
  matematika: {
    2024: [
      { topic: "Равенки", q: "Решението на равенката 2x + 6 = 0 е:", options: ["x = 3", "x = −3", "x = 6", "x = −6"], answer: 1 },
      { topic: "Логаритми", q: "Колку е log₂ 8?", options: ["2", "3", "4", "8"], answer: 1 },
      { topic: "Геометрија", q: "Збирот на внатрешните агли во триаголник е:", options: ["90°", "180°", "270°", "360°"], answer: 1 },
    ],
    2023: [
      { topic: "Проценти", q: "Колку е 15% од 200?", options: ["15", "20", "30", "45"], answer: 2 },
      { topic: "Функции", q: "Ако f(x) = x² − 1, тогаш f(3) е:", options: ["8", "9", "6", "10"], answer: 0 },
    ],
  },
  makedonski: {
    2024: [
      { topic: "Книжевност", q: "Кој е авторот на збирката „Бели мугри“?", options: ["Блаже Конески", "Кочо Рацин", "Ацо Шопов", "Славко Јаневски"], answer: 1 },
      { topic: "Граматика", q: "Зборот „убаво“ е:", options: ["именка", "глагол", "прилог", "сврзник"], answer: 2 },
    ],
  },
};

const subjectEl = document.getElementById("subject");
const yearEl = document.getElementById("year");
const startBtn = document.getElementById("start");
const practice = document.getElementById("practice");
const result = document.getElementById("result");
const counter = document.getElementById("counter");
const scoreEl = document.getElementById("score");
const bar = document.getElementById("bar");
const qText = document.getElementById("q-text");
const optionsEl = document.getElementById("options");
const feedback = document.getElementById("feedback");
const nextBtn = document.getElementById("next");

let questions = [];
let index = 0;
let score = 0;
let given = []; // answers for saving: { question, topic, correct }

function fillYears() {
  const years = Object.keys(EXAMS[subjectEl.value] || {}).sort((a, b) => b - a);
  yearEl.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join("");
}

subjectEl.addEventListener("change", fillYears);
fillYears();

startBtn.addEventListener("click", () => {
  questions = EXAMS[subjectEl.value]?.[yearEl.value] || [];
  if (!questions.length) return;
  index = 0;
  score = 0;
  given = [];
  result.hidden = true;
  practice.hidden = false;
  renderQuestion();
});

function renderQuestion() {
  const item = questions[index];
  counter.textContent = `Прашање ${index + 1} од ${questions.length}`;
  scoreEl.textContent = `Точни: ${score}`;
  bar.style.width = `${(index / questions.length) * 100}%`;
  qText.textContent = item.q;
  feedback.textContent = "";
  feedback.className = "feedback";
  nextBtn.hidden = true;

  optionsEl.innerHTML = "";
  item.options.forEach((text, i) => {
    const btn = document.createElement("button");
    btn.className = "option";
    btn.textContent = `${"АБВГ"[i]}) ${text}`;
    btn.addEventListener("click", () => choose(i));
    optionsEl.appendChild(btn);
  });
}

function choose(i) {
  const item = questions[index];
  const buttons = optionsEl.querySelectorAll(".option");
  buttons.forEach((b) => (b.disabled = true));
  buttons[item.answer].classList.add("correct");
  given.push({ question: item.q, topic: item.topic, correct: i === item.answer });

  if (i === item.answer) {
    score++;
    feedback.textContent = "Точно!";
    feedback.className = "feedback ok";
  } else {
    buttons[i].classList.add("wrong");
    feedback.textContent = `Неточно. Точниот одговор е ${"АБВГ"[item.answer]}.`;
    feedback.className = "feedback bad";
  }
  scoreEl.textContent = `Точни: ${score}`;
  nextBtn.textContent = index + 1 < questions.length ? "Следно" : "Види резултат";
  nextBtn.hidden = false;
}

nextBtn.addEventListener("click", () => {
  index++;
  if (index < questions.length) return renderQuestion();

  bar.style.width = "100%";
  practice.hidden = true;
  result.hidden = false;
  const pct = Math.round((score / questions.length) * 100);
  result.innerHTML = `
    <p>Резултат</p>
    <p class="big">${score} / ${questions.length}</p>
    <p>${pct}% точни одговори</p>
    <p id="saved-note" class="saved-note"></p>
    <button class="btn" onclick="document.getElementById('start').click()">Обиди се повторно</button>`;
  saveAttempt();
});

async function saveAttempt() {
  const note = document.getElementById("saved-note");
  if (!currentUser) {
    note.innerHTML = `<a href="#najava">Најави се</a> за да ги зачуваш резултатите и да го следиш напредокот.`;
    return;
  }
  try {
    await api("/api/attempts", {
      subject: subjectEl.value,
      year: yearEl.value,
      score,
      total: questions.length,
      answers: given,
    });
    note.innerHTML = `Зачувано. Види го <a href="#napredok">твојот напредок</a>.`;
  } catch (err) {
    note.textContent = `Не е зачувано: ${err.message}`;
  }
}
