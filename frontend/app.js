// Easter egg for anyone who opens the browser console
console.log("67!");

// ---------- Section switching ----------
const sections = document.querySelectorAll(".section");
const tabs = document.querySelectorAll(".tab");

function show(hash) {
  // "resursi/Математика/Алгебра": the section, then a folder path for the resources tab
  let [id, ...rest] = (hash || "").split("/");
  if (id === "napredok") id = "statistika"; // old links
  if (!id || !document.getElementById(id)) id = "pocetna";
  if (id === "najava" && currentUser) id = "statistika";
  sections.forEach((s) => (s.hidden = s.id !== id));
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.section === id));
  if (id === "statistika") window.loadStats?.(); // defined in stats.js
  if (id === "resursi") window.openResources?.(rest.join("/")); // defined in resources-view.js
}

window.addEventListener("hashchange", () => show(location.hash.slice(1)));

// ---------- Account (optional) ----------
let currentUser = null;

const loginLink = document.getElementById("login-link");
const userBox = document.getElementById("user-box");
const userName = document.getElementById("user-name");

const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

function setUser(user) {
  currentUser = user;
  loginLink.hidden = !!user;
  userBox.hidden = !user;
  userName.textContent = user ? user.name : "";
  document.getElementById("user-avatar").textContent = user ? initials(user.name) : "";
  document.getElementById("home-account").hidden = !!user; // home page: "make an account" only for guests
  document.dispatchEvent(new Event("userchange")); // the chat and grading need an account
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

const SUBJECTS = { matematika: "Математика", makedonski: "Македонски јазик", angliski: "Англиски јазик" };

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
  location.hash = "pocetna";
  show("pocetna");
});

// Start: find out if we're logged in, then show the section from the URL
api("/api/me")
  .then(({ user }) => setUser(user))
  .catch(() => setUser(null))
  .finally(() => show(location.hash.slice(1)));


// ---------- Prompt section (chat) ----------
const form = document.getElementById("prompt-form");
const promptEl = document.getElementById("prompt");
const sendBtn = document.getElementById("send");
const chatLog = document.getElementById("chat-log");
const chatEmpty = document.getElementById("chat-empty");
const chatClear = document.getElementById("chat-clear");
const CHAT_KEY = "chat";
let chat = []; // { role: "user" | "bot" | "error", text }
let chatBusy = false;

// Model replies use a little markdown; render it safely (escape first, then format).
function chatMarkdown(text) {
  const inline = (t) => t
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\[Б(\d+)\]/g, '<span class="cite" title="Од белешките по матурската програма">Б$1</span>')
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>");
  const html = [];
  let list = null; // "ul" | "ol"
  const closeList = () => { if (list) html.push(`</${list}>`); list = null; };
  for (const raw of escapeHtml(text).split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    const num = line.match(/^\s*\d+[.)]\s+(.*)/);
    const head = line.match(/^#{1,4}\s+(.*)/);
    if (bullet || num) {
      const kind = bullet ? "ul" : "ol";
      if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
      html.push(`<li>${inline((bullet || num)[1])}</li>`);
    } else {
      closeList();
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) html.push("<hr>");
      else if (head) html.push(`<p class="md-h">${inline(head[1])}</p>`);
      else if (line.trim()) html.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return html.join("");
}

function renderMath(el) {
  if (!window.renderMathInElement) return;
  window.renderMathInElement(el, {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
      { left: "$", right: "$", display: false },
    ],
    throwOnError: false,
  });
}

function addBubble(msg) {
  const row = document.createElement("div");
  row.className = `msg msg-${msg.role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (msg.role === "bot") {
    bubble.innerHTML = chatMarkdown(msg.text);
    renderMath(bubble);
  } else {
    bubble.textContent = msg.text;
  }
  if (msg.role !== "user") row.insertAdjacentHTML("afterbegin", `<span class="chat-avatar sm" aria-hidden="true">AI</span>`);
  row.append(bubble);
  chatLog.append(row);
  return row;
}

function scrollChat() {
  chatLog.scrollTop = chatLog.scrollHeight;
}

function syncChatUi() {
  chatEmpty.hidden = chat.length > 0 && !!currentUser;
  chatClear.hidden = chat.length === 0;
  // The assistant needs a (free) account, so its daily limit can be counted per person
  document.getElementById("chat-login").hidden = !!currentUser;
  chatEmpty.querySelector(".chat-suggest").hidden = !currentUser;
  promptEl.disabled = !currentUser;
  promptEl.placeholder = currentUser ? "Напиши прашање…" : "Најави се за да поставиш прашање";
  sendBtn.disabled = chatBusy || !currentUser || !promptEl.value.trim();
}
document.addEventListener("userchange", () => syncChatUi());

function saveChat() {
  try { sessionStorage.setItem(CHAT_KEY, JSON.stringify(chat.slice(-40))); } catch {}
}

function growPrompt() {
  promptEl.style.height = "auto";
  promptEl.style.height = Math.min(promptEl.scrollHeight, 180) + "px";
  promptEl.style.overflowY = promptEl.scrollHeight > 180 ? "auto" : "hidden";
}

async function ask(question) {
  question = question.trim();
  if (!question || chatBusy) return;
  chatBusy = true;
  const userMsg = { role: "user", text: question };
  chat.push(userMsg);
  addBubble(userMsg);
  promptEl.value = "";
  growPrompt();
  syncChatUi();

  const typing = document.createElement("div");
  typing.className = "msg msg-bot";
  typing.innerHTML = `<span class="chat-avatar sm" aria-hidden="true">AI</span>
    <div class="bubble typing" aria-label="Размислува"><span></span><span></span><span></span></div>`;
  chatLog.append(typing);
  scrollChat();

  let reply;
  try {
    const r = await fetch("/api/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: question }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Барањето не успеа.");
    reply = { role: "bot", text: data.answer };
  } catch (err) {
    reply = { role: "error", text: err.message };
  }
  typing.remove();
  chat.push(reply);
  const row = addBubble(reply);
  saveChat();
  chatBusy = false;
  syncChatUi();
  // keep the start of a long answer in view
  chatLog.scrollTop = row.offsetTop - chatLog.offsetTop - 12;
  promptEl.focus();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  ask(promptEl.value);
});

promptEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    form.requestSubmit();
  }
});
promptEl.addEventListener("input", () => { growPrompt(); syncChatUi(); });

document.querySelectorAll(".chat-suggest .chip").forEach((chip) =>
  chip.addEventListener("click", () => ask(chip.textContent)));

chatClear.addEventListener("click", () => {
  chat = [];
  saveChat();
  chatLog.querySelectorAll(".msg").forEach((m) => m.remove());
  syncChatUi();
  promptEl.focus();
});

// Restore the conversation after a reload (kept for this browser tab only)
try { chat = JSON.parse(sessionStorage.getItem(CHAT_KEY)) || []; } catch { chat = []; }
chat.forEach(addBubble);
syncChatUi();
window.addEventListener("load", () => {
  chatLog.querySelectorAll(".msg-bot .bubble").forEach(renderMath);
  scrollChat();
});

// ---------- Practice section ----------
// Real past matura exams, served by the backend from exams/*.json.
const LETTERS = "АБВГ";
// English tests use Latin letters; True/False items show no letters
function optionLabel(i) {
  if (questions[index].options.length === 2) return "";
  return (exam.subject === "angliski" ? "ABCD" : LETTERS)[i];
}

const subjectEl = document.getElementById("subject");
const yearEl = document.getElementById("year");
const startBtn = document.getElementById("start");
const countField = document.getElementById("count-field");
const countEl = document.getElementById("count");
const topicEl = document.getElementById("topic");
const MIX = "mix"; // value of the "mixed exam" option
const practice = document.getElementById("practice");
const result = document.getElementById("result");
const counter = document.getElementById("counter");
const scoreEl = document.getElementById("score");
const bar = document.getElementById("bar");
const passageEl = document.getElementById("passage");
const qText = document.getElementById("q-text");
const qImg = document.getElementById("q-img");
const optionsEl = document.getElementById("options");
const openBox = document.getElementById("open-box");
const openInput = document.getElementById("open-input");
const revealBtn = document.getElementById("reveal");
const keyBox = document.getElementById("key-box");
const feedback = document.getElementById("feedback");
const nextBtn = document.getElementById("next");
const prevBtn = document.getElementById("prev");
const qNav = document.getElementById("q-nav");
const qGrid = document.getElementById("q-grid");
const qNavCount = document.getElementById("q-nav-count");
const selfCheck = document.getElementById("self-check");
const sourceEl = document.getElementById("exam-source");

let examList = [];
let exam = null;
let questions = [];
let index = 0;
let score = 0;
let given = []; // answers for saving: { question, topic, correct, type }
// Per question, so any question can be visited again: { choice, text, revealed, correct }
let states = [];
let startedAt = 0;
// Live saving (logged in): each answer goes to the server as it is given, in order.
let liveAttemptId = null;
let liveQueue = Promise.resolve();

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

// Home page numbers come from the real exam list
function fillHomeFacts() {
  if (!examList.length) return;
  document.getElementById("fact-exams").textContent = examList.length;
  document.getElementById("fact-questions").textContent = examList.reduce((n, e) => n + e.count, 0);
  document.getElementById("fact-subjects").textContent = new Set(examList.map((e) => e.subject)).size;
}

function fillExams() {
  fillHomeFacts();
  const list = examList.filter((e) => e.subject === subjectEl.value);
  const total = list.reduce((n, e) => n + e.count, 0);
  yearEl.innerHTML = list.length
    ? `<option value="${MIX}">🎲 Мешан тест · сите години</option>` +
      list.map((e) => `<option value="${e.id}">${e.year} · ${e.session === "jun" ? "јуни" : "август"} (${e.count} задачи${e.aiKey ? " · клуч од AI" : ""})</option>`).join("")
    : `<option value="">Нема испити</option>`;
  startBtn.disabled = !list.length;
  fillTopics();
}

// Topics of the chosen exam (or of every exam of the subject, for the mixed test), with counts.
// The chosen topic stays selected while it is still available.
function fillTopics() {
  const list = examList.filter((e) => e.subject === subjectEl.value && (yearEl.value === MIX || e.id === yearEl.value));
  const counts = {};
  for (const e of list) for (const [t, n] of Object.entries(e.topics || {})) counts[t] = (counts[t] || 0) + n;
  const total = list.reduce((n, e) => n + e.count, 0);
  const keep = topicEl.value;
  topicEl.innerHTML = `<option value="">Сите теми (${total})</option>` +
    Object.keys(counts).sort((a, b) => a.localeCompare(b, "mk"))
      .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${counts[t]})</option>`).join("");
  topicEl.value = keep in counts ? keep : "";
  topicEl.disabled = !list.length;
  syncCountField();
}

// The question count only applies to the mixed exam; at most the questions available (and 100)
function syncCountField() {
  countField.hidden = yearEl.value !== MIX;
  const list = examList.filter((e) => e.subject === subjectEl.value);
  const available = topicEl.value
    ? list.reduce((n, e) => n + ((e.topics || {})[topicEl.value] || 0), 0)
    : list.reduce((n, e) => n + e.count, 0);
  countEl.max = Math.min(available, 100) || 1;
  countEl.title = `од вкупно ${available} прашања`;
  if (Number(countEl.value) > Number(countEl.max)) countEl.value = countEl.max;
}

function questionCount() {
  const n = Math.round(Number(countEl.value));
  const clamped = Math.min(Math.max(Number.isFinite(n) ? n : 10, 1), Number(countEl.max));
  countEl.value = clamped;
  return clamped;
}

subjectEl.addEventListener("change", fillExams);
yearEl.addEventListener("change", fillTopics);
topicEl.addEventListener("change", syncCountField);
countEl.addEventListener("change", questionCount);
countEl.addEventListener("keydown", (e) => { if (e.key === "Enter") startBtn.click(); });
loadExamList();

startBtn.addEventListener("click", async () => {
  if (!yearEl.value) return;
  startBtn.disabled = true;
  try {
    const topic = topicEl.value ? `&topic=${encodeURIComponent(topicEl.value)}` : "";
    exam = yearEl.value === MIX
      ? await api(`/api/exams/mix?subject=${encodeURIComponent(subjectEl.value)}&count=${questionCount()}${topic}`)
      : await api(`/api/exams/${encodeURIComponent(yearEl.value)}?${topic.slice(1)}`);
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
  states = questions.map(() => ({}));
  qNav.open = innerWidth > 720; // phones: the panel starts folded
  startedAt = Date.now();
  liveAttemptId = null;
  liveQueue = Promise.resolve();
  startTimer();
  result.hidden = true;
  practice.hidden = false;
  sourceEl.textContent = `Извор: ${exam.source}`;
  setupEssay();
  buildGrid();
  renderQuestion();
  practice.scrollIntoView({ behavior: "smooth", block: "start" });
});

function renderQuestion() {
  const item = questions[index];
  // In a mixed exam, say which past exam the question comes from
  const origin = item.from ? `${item.from}, задача ${item.n ?? "?"}` : `Задача ${item.n ?? index + 1}`;
  counter.textContent = `${origin} · ${index + 1} од ${questions.length} · ${item.topic}`;
  scoreEl.textContent = `Точни: ${score}`;
  updateProgress();
  const st = states[index];

  // Reading passage (Macedonian), collapsed when it's long
  const passage = item.passage && exam.passages.find((p) => p.id === item.passage);
  passageEl.hidden = !passage;
  if (passage) {
    passageEl.open = passage.text.length < 1200;
    passageEl.querySelector("summary").textContent = passage.title || "Текст";
    setRich(passageEl.querySelector("div"), passage.text);
  }

  setRich(qText, item.q);
  // Figure from the official test (math), when the question needs one
  qImg.hidden = !item.image;
  if (item.image) qImg.src = item.image;
  else qImg.removeAttribute("src");
  feedback.textContent = "";
  feedback.className = "feedback";
  optionsEl.innerHTML = "";
  keyBox.hidden = true;
  prevBtn.disabled = index === 0;
  nextBtn.textContent = index + 1 < questions.length ? "Следно →" : "Заврши го испитот";

  if (item.type === "mc") {
    openBox.hidden = true;
    item.options.forEach((text, i) => {
      const btn = document.createElement("button");
      btn.className = "option";
      const label = optionLabel(i);
      setRich(btn, label ? `${label}) ${text}` : text);
      btn.addEventListener("click", () => choose(i));
      optionsEl.appendChild(btn);
    });
    if (st.choice != null) showChoice(st.choice); // answered before: show it again
  } else {
    openBox.hidden = false;
    openInput.value = st.text || "";
    const locked = st.revealed || st.correct != null;
    openInput.disabled = locked;
    revealBtn.hidden = locked;
    if (locked) showKey(st.correct == null);
    if (st.correct != null) showSelfFeedback(st.correct);
    if (!locked) openInput.focus({ preventScroll: true });
  }
  markGrid();
}

// ---------- Question navigation ----------
function buildGrid() {
  qGrid.replaceChildren(
    ...questions.map((item, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "q-cell";
      b.textContent = i + 1;
      b.setAttribute("role", "listitem");
      b.addEventListener("click", () => goTo(i));
      return b;
    })
  );
}

function cellState(i) {
  const st = states[i];
  if (st.correct != null) return st.correct ? "ok" : "bad";
  if (st.revealed || (st.text || "").trim()) return "pending";
  return "";
}

const STATE_NAMES = { ok: "точно", bad: "неточно", pending: "започнато", "": "неодговорено" };

function markGrid() {
  qGrid.querySelectorAll(".q-cell").forEach((b, i) => {
    const s = cellState(i);
    b.className = "q-cell" + (s ? ` ${s}` : "") + (i === index ? " current" : "");
    if (i === index) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
    const item = questions[i];
    const where = item.from ? `${item.from}, задача ${item.n ?? "?"}` : `Задача ${item.n ?? i + 1}`;
    b.title = `${where} · ${STATE_NAMES[s]}`;
    b.setAttribute("aria-label", `Прашање ${i + 1}, ${STATE_NAMES[s]}`);
  });
}

function updateProgress() {
  bar.style.width = `${(given.length / questions.length) * 100}%`;
  qNavCount.textContent = `${given.length}/${questions.length} одговорени`;
}

function goTo(i) {
  if (i < 0 || i >= questions.length) return;
  index = i;
  renderQuestion();
  // keep the question in view when jumping from the panel
  const card = document.querySelector("#questions-view .question");
  const top = card.getBoundingClientRect().top;
  if (top < 70 || top > innerHeight - 120) {
    (passageEl.hidden ? card : passageEl).scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// Ends the exam on request: warns about unanswered questions and unwritten tasks
function confirmFinish() {
  const left = questions.length - given.length;
  const empty = tasks.filter((t, i) => !countWords(drafts[i].text)).map((t) => `${taskName(t).toLowerCase()} (задача ${t.n})`);
  const notes = [left ? `${left} неодговорени прашања` : "", empty.length ? `ненапишано: ${empty.join(", ")}` : ""].filter(Boolean);
  if (notes.length && !confirm(`Имаш ${notes.join("; ")}. Да го завршиш испитот?`)) return;
  finishExam(false);
}

prevBtn.addEventListener("click", () => goTo(index - 1));
document.getElementById("finish-exam").addEventListener("click", confirmFinish);

// Arrow keys move between questions (not while typing)
document.addEventListener("keydown", (e) => {
  if (practice.hidden || questionsView.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
  if (e.key === "ArrowLeft") goTo(index - 1);
  else if (e.key === "ArrowRight") goTo(index + 1);
});

openInput.addEventListener("input", () => {
  states[index].text = openInput.value;
  const cell = qGrid.children[index];
  if (cell) markGrid();
});

// Each question is recorded once (answers can't be changed after the feedback, like before)
function record(correct) {
  queueMicrotask(updateModeBadges);
  const item = questions[index];
  states[index].correct = correct;
  const entry = { question: `${exam.id} #${item.n}`, topic: item.topic, correct, type: item.type };
  given.push(entry);
  saveLiveAnswer(entry);
  if (correct) score++;
  scoreEl.textContent = `Точни: ${score}`;
  updateProgress();
  markGrid();
}

function choose(i) {
  if (states[index].choice != null) return;
  states[index].choice = i;
  showChoice(i);
  record(i === questions[index].answer);
}

// Shows a chosen option with the right answer marked
function showChoice(i) {
  const item = questions[index];
  const buttons = optionsEl.querySelectorAll(".option");
  buttons.forEach((b) => (b.disabled = true));
  buttons[item.answer].classList.add("correct");

  if (i === item.answer) {
    feedback.textContent = "Точно!";
    feedback.className = "feedback ok";
  } else {
    buttons[i].classList.add("wrong");
    const label = optionLabel(item.answer);
    feedback.textContent = `Неточно. Точниот одговор е ${label || item.options[item.answer]}.`;
    feedback.className = "feedback bad";
  }
}

// Open questions: the student writes an answer, sees the official key, and marks it themselves.
revealBtn.addEventListener("click", () => {
  states[index].text = openInput.value;
  states[index].revealed = true;
  openInput.disabled = true;
  revealBtn.hidden = true;
  showKey(true);
  markGrid();
});

// The official key; askSelf: still waiting for the student to mark their answer
function showKey(askSelf) {
  const item = questions[index];
  keyBox.hidden = false;
  keyBox.querySelector(".key-label").textContent = item.ai_key
    ? "Точен одговор (клуч подготвен со AI — официјален клуч не е објавен):"
    : "Точен одговор (од клучот):";
  setRich(keyBox.querySelector(".key-text"), item.answer_text);
  selfCheck.hidden = !askSelf;
}

function showSelfFeedback(correct) {
  feedback.textContent = correct ? "Одлично!" : "Запомни го точниот одговор за следниот пат.";
  feedback.className = correct ? "feedback ok" : "feedback bad";
}

keyBox.querySelectorAll("[data-self]").forEach((btn) =>
  btn.addEventListener("click", () => {
    if (states[index].correct != null) return;
    const correct = btn.dataset.self === "yes";
    selfCheck.hidden = true; // the key stays visible to compare with
    showSelfFeedback(correct);
    record(correct);
  })
);

nextBtn.addEventListener("click", () => {
  if (index + 1 < questions.length) return goTo(index + 1);
  confirmFinish(); // last question: finish, with a warning about anything left
});

// Ends the exam: after the last question, or when the time runs out.
// Unanswered questions count as not correct.
function finishExam(timedOut) {
  if (practice.hidden) return; // already finished
  stopTimer();
  setMode("questions");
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
    ${essayResultHtml()}
    <p class="hint">Време: ${formatClock(Math.min(EXAM_SECONDS, Math.round((Date.now() - startedAt) / 1000)))} од ${formatClock(EXAM_SECONDS)}</p>
    <button class="btn" onclick="document.getElementById('start').click()">${exam.mixed ? "Нов мешан тест" : "Обиди се повторно"}</button>`;
  saveAttempt();
  if (pendingGrades.length) gradeAll(pendingGrades);
}

// e.g. "2024 јуни", "Мешан тест (10)", "Мешан тест (10) · Низи"
const attemptYear = () =>
  (exam.mixed ? `Мешан тест (${questions.length})` : `${exam.year} ${exam.session === "jun" ? "јуни" : "август"}`) +
  (exam.topic ? ` · ${exam.topic}` : "");
const elapsedSeconds = () => Math.round((Date.now() - startedAt) / 1000);

// Saves one answer right away, so the statistics change during the exam.
// Requests run one after another: the first creates the attempt, the rest add to it.
function saveLiveAnswer(answer) {
  if (!currentUser) return;
  const examAtStart = exam;
  liveQueue = liveQueue.then(async () => {
    if (exam !== examAtStart) return; // a new exam started meanwhile
    try {
      const { id } = await api("/api/attempts/live", {
        attempt_id: liveAttemptId || undefined,
        subject: exam.subject,
        year: attemptYear(),
        total: questions.length,
        exam_id: exam.id,
        duration_seconds: elapsedSeconds(),
        answer,
      });
      liveAttemptId = id;
    } catch {
      // keep going: the next answer tries again (a first failure creates the attempt later)
    }
  });
}

async function saveAttempt() {
  const note = document.getElementById("saved-note");
  if (!currentUser) {
    note.innerHTML = `<a href="#najava">Најави се</a> за да ги зачуваш резултатите и да ја следиш статистиката.`;
    return;
  }
  await liveQueue; // let the last answers arrive first
  try {
    if (liveAttemptId) {
      await api(`/api/attempts/${liveAttemptId}/finish`, { duration_seconds: elapsedSeconds() });
      note.innerHTML = `Зачувано. Види ја <a href="#statistika">твојата статистика</a>.`;
      return;
    }
    await api("/api/attempts", {
      subject: exam.subject,
      year: attemptYear(),
      score,
      total: questions.length,
      answers: given,
      exam_id: exam.id,
      duration_seconds: elapsedSeconds(),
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

// ---------- Writing tasks ----------
// Macedonian exams have one essay (task 27); English exams have an email (task 6) and an
// essay (task 7). A toggle switches between the questions and the writing; with several
// tasks a second switch picks the task. Drafts are saved in this browser as the student
// types, so switching or reloading never loses them.
const modeSwitch = document.getElementById("mode-switch");
const questionsView = document.getElementById("questions-view");
const essayView = document.getElementById("essay-view");
const essayText = document.getElementById("essay-text");
const essayTopics = document.getElementById("essay-topics");
const essayWordsEl = document.getElementById("essay-words");
const taskSwitch = document.getElementById("task-switch");
const essayTaskEl = document.getElementById("essay-task");
let tasks = [];        // writing tasks of this exam
let drafts = [];       // per task: { topic, text }
let activeTask = 0;
let pendingGrades = []; // texts waiting to be graded when the results show
const saveTimers = {}; // per task, so switching tasks never cancels a pending save

// Macedonian essay: fixed at 250-470 words in 3 paragraphs, whatever the exam file says
// (outside that range the grader gives 0/13 without reading it)
const MK_ESSAY_RULES = [
  "Есеј под 250 или над 470 збора автоматски добива 0 поени.",
  "Есејот има точно 3 пасуси: вовед, главен дел и заклучок (нов пасус = нов ред).",
];
const examTasks = (e) => e.writing || (e.essay
  ? [{ ...e.essay, min_words: 250, max_words: 470, paragraphs: 3,
       instructions: [...(e.essay.instructions || []), ...MK_ESSAY_RULES] }]
  : []);
const countParagraphs = (text) => text.split("\n").filter((line) => line.trim()).length;
const draftKey = (t) => `essay:${t.exam_id || exam.id}:${t.n}`;
const countWords = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);
const essayWords = () => drafts.reduce((n, d) => n + countWords(d.text), 0);
const taskName = (t) => t.label || (t.kind === "email" ? "Писмо" : "Есеј");

function setMode(mode) {
  const essay = mode === "essay" && tasks.length > 0;
  questionsView.hidden = essay;
  essayView.hidden = !essay;
  modeSwitch.querySelectorAll(".mode").forEach((b) => {
    const on = b.dataset.mode === (essay ? "essay" : "questions");
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
  if (essay) essayText.focus({ preventScroll: true });
}

modeSwitch.addEventListener("click", (e) => {
  const btn = e.target.closest(".mode");
  if (btn) setMode(btn.dataset.mode);
});

function setupEssay() {
  tasks = exam ? examTasks(exam) : [];
  modeSwitch.hidden = !tasks.length;
  setMode("questions");
  if (!tasks.length) return;
  document.getElementById("mode-e-label").textContent = tasks.length > 1 ? "Пишување" : taskName(tasks[0]);

  drafts = tasks.map((t) => {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(draftKey(t)) || "{}"); } catch {}
    // a task with one topic (English) needs no choice
    const topic = t.topics.length === 1 ? 0 : Number.isInteger(d.topic) ? d.topic : null;
    return { topic, text: d.text || "" };
  });
  taskSwitch.hidden = tasks.length < 2;
  taskSwitch.innerHTML = tasks.map((t, i) =>
    `<button type="button" role="tab" data-task="${i}">Задача ${t.n} · ${escapeHtml(taskName(t))} <span class="mode-badge" id="task-badge-${i}"></span></button>`).join("");
  showTask(0);
}

function showTask(i) {
  activeTask = i;
  const t = tasks[i];
  const d = drafts[i];
  taskSwitch.querySelectorAll("button").forEach((b, j) => {
    b.classList.toggle("active", j === i);
    b.setAttribute("aria-selected", j === i);
  });
  document.getElementById("essay-title").textContent = taskName(t);
  document.getElementById("essay-meta").textContent =
    `Задача ${t.n} · ${t.points} поени` +
    (t.min_words ? ` · ${t.min_words}–${t.max_words} збора` : "") +
    (t.from ? ` · од ${t.from}` : "");
  document.getElementById("essay-instructions").innerHTML = (t.instructions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");
  essayTaskEl.hidden = !t.task;
  essayTaskEl.textContent = t.task || "";
  essayTaskEl.lang = t.lang || "mk";

  const single = t.topics.length === 1;
  document.getElementById("essay-label").hidden = single;
  essayTopics.lang = t.lang || "mk";
  essayTopics.innerHTML = single
    ? `<div class="topic-card prompt-card">
         <span class="topic-title"><b>${escapeHtml(t.topics[0].title)}</b></span>
         <ul class="topic-guidance">${t.topics[0].guidance.map((g) => `<li>${escapeHtml(g)}</li>`).join("")}</ul>
       </div>`
    : t.topics.map((topic, j) => `
       <label class="topic-card">
         <input type="radio" name="essay-topic" value="${j}" ${d.topic === j ? "checked" : ""}>
         <span class="topic-title"><b>Тема ${j + 1}:</b> ${escapeHtml(topic.title)}</span>
         <ul class="topic-guidance">${topic.guidance.map((g) => `<li>${escapeHtml(g)}</li>`).join("")}</ul>
       </label>`).join("");

  essayText.lang = t.lang || "mk";
  essayText.placeholder = t.lang === "en"
    ? (t.kind === "email" ? "Напиши го одговорот на англиски…" : "Напиши го есејот на англиски…")
    : "Избери тема и почни да пишуваш…";
  essayText.value = d.text;
  updateEssayCount();
}

taskSwitch.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-task]");
  if (!btn) return;
  showTask(Number(btn.dataset.task));
  essayText.focus({ preventScroll: true });
});

function saveEssay() {
  const i = activeTask;
  clearTimeout(saveTimers[i]);
  saveTimers[i] = setTimeout(() => {
    try { localStorage.setItem(draftKey(tasks[i]), JSON.stringify(drafts[i])); } catch {}
  }, 300);
}

function updateEssayCount() {
  const t = tasks[activeTask];
  if (!t) return;
  const n = countWords(drafts[activeTask].text);
  const min = t.min_words || 0;
  const max = t.max_words || Infinity;
  essayWordsEl.textContent = `${n} ${n === 1 ? "збор" : "збора"}` +
    (min ? (n < min ? ` · уште ${min - n} до минимумот` : n > max ? ` · ${n - max} над максимумот` : " · во рамките") : "") +
    (t.paragraphs && n ? ` · ${countParagraphs(drafts[activeTask].text)}/${t.paragraphs} пасуси` : "");
  essayWordsEl.className = "essay-words " + (!n ? "" : n < min ? "short" : n > max ? "long" : "ok");
  updateModeBadges();
}

function updateModeBadges() {
  if (!exam) return;
  document.getElementById("mode-q").textContent = `${given.length}/${questions.length}`;
  document.getElementById("mode-e").textContent = tasks.length ? `${essayWords()} зб.` : "";
  drafts.forEach((d, i) => {
    const b = document.getElementById(`task-badge-${i}`);
    if (b) b.textContent = `${countWords(d.text)} зб.`;
  });
}

essayText.addEventListener("input", () => {
  drafts[activeTask].text = essayText.value;
  updateEssayCount();
  saveEssay();
});
essayTopics.addEventListener("change", (e) => {
  drafts[activeTask].topic = Number(e.target.value);
  saveEssay();
  essayText.focus();
});

document.getElementById("essay-finish").addEventListener("click", confirmFinish);

// Shown on the results screen; each written task is graded by the model afterwards
function essayResultHtml() {
  pendingGrades = [];
  if (!tasks.length) return "";
  Object.values(saveTimers).forEach(clearTimeout); // a pending save must not bring a draft back
  return tasks.map((t, i) => {
    try { localStorage.removeItem(draftKey(t)); } catch {} // the attempt is over: start fresh next time
    const text = drafts[i].text.trim();
    const name = taskName(t);
    if (!text) return `<p class="hint">${name} (задача ${t.n}, ${t.points} поени) не е напишано.</p>`;
    const topic = t.topics[drafts[i].topic];
    if (topic) {
      pendingGrades.push({
        box: `essay-grade-${i}`,
        payload: { rubric: t.rubric || "mk-essay", text, topic, task: t.task || "", min_words: t.min_words, max_words: t.max_words },
      });
    }
    return `
      <details class="essay-result" lang="${t.lang || "mk"}">
        <summary>${t.lang === "en" ? `Задача ${t.n} · ${name}` : `Твојот есеј · ${topic ? `Тема ${drafts[i].topic + 1}` : "без избрана тема"}`} · ${countWords(text)} збора</summary>
        ${topic ? `<p class="essay-result-title">${escapeHtml(topic.title)}</p>` : ""}
        <div class="essay-result-text">${escapeHtml(text)}</div>
      </details>
      <div id="essay-grade-${i}" class="essay-grade">${topic ? `<p class="hint">Чека на оценување…</p>` : `<p class="hint">Есејот не може да се оцени без избрана тема.</p>`}</div>`;
  }).join("");
}

// ---------- Profile settings popup ----------
const profile = document.getElementById("profile");
const pfName = document.getElementById("pf-name");
const pfEmail = document.getElementById("pf-email");
const pfEmailPass = document.getElementById("pf-email-pass");
const pfCurrent = document.getElementById("pf-current");
const dangerConfirm = document.getElementById("danger-confirm");
let dangerAction = null;

function message(id, text, ok = false) {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = "form-msg" + (text ? (ok ? " ok" : " bad") : "");
}

function fillProfile() {
  const u = currentUser;
  document.getElementById("profile-avatar").textContent = initials(u.name);
  document.getElementById("profile-title").textContent = u.name;
  // Month names written out: not every browser ships a Macedonian date format
  const MONTHS = ["јануари", "февруари", "март", "април", "мај", "јуни", "јули", "август", "септември", "октомври", "ноември", "декември"];
  const created = u.created_at ? new Date(u.created_at.replace(" ", "T") + "Z") : null;
  const since = created ? `${created.getDate()} ${MONTHS[created.getMonth()]} ${created.getFullYear()}` : "";
  document.getElementById("profile-sub").textContent = u.email + (since ? ` · профил од ${since}` : "");
  pfName.value = u.name;
  pfEmail.value = u.email;
  pfCurrent.value = "";
  pfEmailPass.hidden = true;
  document.getElementById("password-form").reset();
  for (const id of ["pf-msg", "pw-msg", "danger-msg"]) message(id, "");
  closeDanger();
  syncThemeChoice();
}

document.getElementById("user-chip").addEventListener("click", () => {
  if (!currentUser) return;
  fillProfile();
  profile.showModal();
});

// Close: ✕ button, Esc (built in), or a click on the dimmed backdrop
profile.addEventListener("click", (e) => {
  if (e.target === profile || e.target.closest("[data-close]")) profile.close();
});

// The current password is only asked for when the e-mail changes
pfEmail.addEventListener("input", () => {
  pfEmailPass.hidden = pfEmail.value.trim().toLowerCase() === currentUser.email.toLowerCase();
});

async function send(method, url, body) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Грешка на серверот.");
  return data;
}

document.getElementById("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("pf-save");
  btn.disabled = true;
  message("pf-msg", "");
  try {
    const { user } = await send("PATCH", "/api/me", { name: pfName.value, email: pfEmail.value, current_password: pfCurrent.value });
    setUser({ ...currentUser, ...user });
    fillProfile();
    message("pf-msg", "Зачувано.", true);
  } catch (err) {
    message("pf-msg", err.message);
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const current = document.getElementById("pw-current").value;
  const next = document.getElementById("pw-new").value;
  if (next.length < 6) return message("pw-msg", "Новата лозинка мора да има барем 6 знаци.");
  if (next !== document.getElementById("pw-repeat").value) return message("pw-msg", "Новите лозинки не се совпаѓаат.");
  const btn = document.getElementById("pw-save");
  btn.disabled = true;
  try {
    await send("POST", "/api/me/password", { current_password: current, new_password: next });
    e.target.reset();
    message("pw-msg", "Лозинката е сменета. Другите уреди се одјавени.", true);
  } catch (err) {
    message("pw-msg", err.message);
  } finally {
    btn.disabled = false;
  }
});

// Theme: system / light / dark (same setting as the ☾/☀ button)
function syncThemeChoice() {
  let saved = null;
  try { saved = localStorage.getItem("theme"); } catch {}
  const choice = saved === "light" || saved === "dark" ? saved : "system";
  document.querySelectorAll("[data-theme-choice]").forEach((b) => {
    const on = b.dataset.themeChoice === choice;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", on);
  });
}

document.getElementById("theme-choice").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-theme-choice]");
  if (!btn) return;
  const choice = btn.dataset.themeChoice;
  try {
    if (choice === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", choice);
  } catch {}
  const theme = choice === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : choice;
  document.documentElement.dataset.theme = theme;
  syncThemeButton();
  syncThemeChoice();
  window.dispatchEvent(new Event("themechange"));
});

// Danger zone: both actions ask for the password in a confirm step
const DANGER = {
  reset: {
    question: "Сигурно ли сакаш да ја избришеш целата статистика? Сите обиди ќе исчезнат.",
    button: "Да, избриши статистика",
    url: "/api/me/reset-stats",
    done: () => { message("danger-msg", "Статистиката е избришана.", true); window.loadStats?.(); },
  },
  delete: {
    question: "Сигурно ли сакаш трајно да го избришеш профилот и сите резултати?",
    button: "Да, избриши профил",
    url: "/api/me/delete",
    done: () => { profile.close(); setUser(null); location.hash = "pocetna"; show("pocetna"); },
  },
};

function closeDanger() {
  dangerAction = null;
  dangerConfirm.hidden = true;
  dangerConfirm.reset();
}

document.querySelectorAll("[data-danger]").forEach((btn) => btn.addEventListener("click", () => {
  dangerAction = btn.dataset.danger;
  document.getElementById("danger-question").textContent = DANGER[dangerAction].question;
  document.getElementById("danger-go").textContent = DANGER[dangerAction].button;
  message("danger-msg", "");
  dangerConfirm.hidden = false;
  document.getElementById("danger-pass").focus();
}));

document.getElementById("danger-cancel").addEventListener("click", closeDanger);

dangerConfirm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const action = DANGER[dangerAction];
  if (!action) return;
  const btn = document.getElementById("danger-go");
  btn.disabled = true;
  try {
    await send("POST", action.url, { current_password: document.getElementById("danger-pass").value });
    closeDanger();
    action.done();
  } catch (err) {
    message("danger-msg", err.message);
  } finally {
    btn.disabled = false;
  }
});

// ---------- AI grading of the writing (official criteria per subject) ----------
// The model takes one request at a time, so the tasks are graded one after another.
async function gradeAll(list) {
  for (const { box, payload } of list) await gradeEssay(payload, box);
}

async function gradeEssay(payload, boxId) {
  const box = document.getElementById(boxId);
  if (!box) return;
  if (!currentUser) { // AI grading needs a (free) account; the text stays here until they log in
    box.innerHTML = `<p class="grade-error">AI оценувањето е бесплатно, но бара профил.
        <a href="#najava">Најави се или направи профил</a>, па врати се тука.</p>
      <button type="button" class="btn btn-outline grade-retry">Оцени го сега</button>`;
    box.querySelector(".grade-retry").addEventListener("click", () => gradeEssay(payload, boxId));
    return;
  }
  box.innerHTML = `<div class="grade-loading"><span class="spinner" aria-hidden="true"></span>
    AI го оценува текстот според официјалните критериуми… ова трае околу една минута.</div>`;
  try {
    const r = await fetch("/api/essay/grade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Оценувањето не успеа.");
    box.innerHTML = gradeHtml(data);
  } catch (err) {
    box.innerHTML = `<p class="grade-error">${escapeHtml(err.message)}</p>
      <button type="button" class="btn btn-outline grade-retry">Обиди се повторно</button>`;
    box.querySelector(".grade-retry").addEventListener("click", () => gradeEssay(payload, boxId));
  }
}

function gradeHtml(g) {
  const pct = Math.round((g.total / g.max) * 100);
  const level = pct >= 75 ? "good" : pct >= 45 ? "mid" : "low";
  const parts = g.parts.map((p) => `
    <div class="grade-part">
      <div class="grade-part-head"><b>${escapeHtml(p.part)}. ${escapeHtml(p.name)}</b><span>${p.points} / ${p.max}</span></div>
      <ul>${g.criteria.filter((c) => c.part === p.part).map((c) => `
        <li>
          <div class="grade-crit"><span>${escapeHtml(c.name)}</span><span class="grade-pts ${c.points === c.max ? "full" : c.points === 0 ? "zero" : ""}">${c.points}/${c.max}</span></div>
          ${c.note ? `<p>${escapeHtml(c.note)}</p>` : ""}
        </li>`).join("")}
      </ul>
    </div>`).join("");
  return `
    <div class="grade-card">
      <div class="grade-top">
        <div class="grade-score ${level}"><b>${g.total}</b><span>/ ${g.max}</span></div>
        <div>
          <h3>${escapeHtml(g.title || "Оценка на есејот (AI)")}</h3>
          ${g.summary ? `<p>${escapeHtml(g.summary)}</p>` : ""}
        </div>
      </div>
      ${g.penalties.length ? `<ul class="grade-penalties">${g.penalties.map((x) => `<li>⚠ ${escapeHtml(x)}</li>`).join("")}</ul>` : ""}
      <div class="grade-parts">${parts}</div>
      ${g.tips.length ? `<div class="grade-tips"><h4>Совети за подобрување</h4><ul>${g.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul></div>` : ""}
      ${g.scale_note ? `<p class="grade-note">${escapeHtml(g.scale_note)}</p>` : ""}
      <p class="grade-note">Ова е проценка од јазичен модел според официјалните критериуми, не официјална оценка. Може да греши — користи ја како насока.</p>
    </div>`;
}

// ---------- Countdown to the first matura exam (home page) ----------
// Calendar months and days in Skopje time; from the exam day on it says the matura has begun.
const MATURA_DAY = "2027-05-29";
const skopjeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Skopje", year: "numeric", month: "2-digit", day: "2-digit" });

// Macedonian: 1, 21, 31 … take the singular (not 11)
const plural = (n, one, many) => (n % 10 === 1 && n % 100 !== 11 ? one : many);

function untilMatura(today, target) {
  const [ty, tm, td] = target.split("-").map(Number);
  let [y, m, d] = today.split("-").map(Number);
  if (today >= target) return null;
  let months = (ty - y) * 12 + (tm - m);
  if (td < d) months--; // the last month is not complete yet
  // date after adding the whole months, clamped to the end of the month (31 Jan + 1 month = 28/29 Feb)
  const total = m - 1 + months;
  const ay = y + Math.floor(total / 12), am = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ay, am, 0)).getUTCDate();
  const after = Date.UTC(ay, am - 1, Math.min(d, lastDay));
  const days = Math.round((Date.UTC(ty, tm - 1, td) - after) / 86400000);
  return { months, days };
}

function updateCountdown() {
  const box = document.getElementById("countdown");
  if (!box) return;
  const left = untilMatura(skopjeDay.format(new Date()), MATURA_DAY);
  const value = document.getElementById("countdown-value");
  if (!left) {
    box.classList.add("started");
    box.querySelector(".countdown-label").textContent = "Државна матура 2027";
    value.textContent = "Матурата започна! Среќно! 🍀";
    return;
  }
  const parts = [];
  if (left.months) parts.push(`<b>${left.months}</b> ${plural(left.months, "месец", "месеци")}`);
  if (left.days || !left.months) parts.push(`<b>${left.days}</b> ${plural(left.days, "ден", "дена")}`);
  value.innerHTML = parts.join(" и ");
}

updateCountdown();
setInterval(updateCountdown, 60 * 1000); // rolls over at midnight
