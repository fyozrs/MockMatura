// API tests: accounts, sessions and saved attempts. Run with `npm test`.
// Uses a throwaway database in a temp folder, and never calls the language model.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "matura-test-"));
process.env.DATA_DIR = tmp; // must be set before db.js is loaded
// Daily AI limits of 0: every request that would reach the model is stopped first
process.env.AI_CHAT_PER_DAY = "0";
process.env.AI_GRADES_PER_DAY = "0";
process.env.REGISTER_PER_IP_HOUR = "1000"; // the tests make many accounts from one address

const app = require("../server");

let server;
let base;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://localhost:${server.address().port}`;
});

after(() => {
  server.close();
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch {
    // Windows may still hold the SQLite file open; the OS cleans temp later
  }
});

// Small client that remembers the session cookie, like a browser
function client() {
  let cookie = "";
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
}

const ACCOUNT = { name: "Тест Ученик", email: "student@example.test", password: "secret123" };

// A client with a fresh account of its own
let accounts = 0;
async function loggedIn() {
  const api = client();
  const r = await api("POST", "/api/register", { name: "AI Тест", email: `ai${++accounts}@example.test`, password: "secret123" });
  assert.equal(r.status, 200);
  return api;
}

const ATTEMPT = {
  subject: "matematika",
  year: "2024",
  score: 1,
  total: 2,
  answers: [
    { question: "Q1", topic: "Равенки", correct: false },
    { question: "Q2", topic: "Логаритми", correct: true },
  ],
};

test("health check responds", async () => {
  const res = await fetch(base + "/health");
  assert.equal(res.status, 200);
});

test("guest is not logged in and cannot save attempts", async () => {
  const api = client();
  assert.deepEqual((await api("GET", "/api/me")).data, { user: null });
  assert.equal((await api("POST", "/api/attempts", ATTEMPT)).status, 401);
  assert.equal((await api("GET", "/api/progress")).status, 401);
  assert.equal((await api("GET", "/api/stats")).status, 401);
});

test("register validates input", async () => {
  const api = client();
  assert.equal((await api("POST", "/api/register", { ...ACCOUNT, email: "bad" })).status, 400);
  assert.equal((await api("POST", "/api/register", { ...ACCOUNT, password: "123" })).status, 400);
  assert.equal((await api("POST", "/api/register", { ...ACCOUNT, name: "" })).status, 400);
});

test("register, save an attempt, see progress, log out", async () => {
  const api = client();

  const reg = await api("POST", "/api/register", ACCOUNT);
  assert.equal(reg.status, 200);
  assert.equal(reg.data.user.name, ACCOUNT.name);

  assert.equal((await api("GET", "/api/me")).data.user.email, ACCOUNT.email);

  assert.equal((await api("POST", "/api/attempts", ATTEMPT)).status, 200);

  const { data } = await api("GET", "/api/progress");
  assert.equal(data.attempts.length, 1);
  assert.equal(data.attempts[0].score, 1);
  // weakest topic comes first
  assert.equal(data.topics[0].topic, "Равенки");
  assert.equal(data.topics[0].correct, 0);

  // statistics reflect the saved attempt
  const stats = (await api("GET", "/api/stats")).data;
  assert.equal(stats.summary.exams, 1);
  assert.equal(stats.summary.avgPct, 50);
  assert.equal(stats.summary.correct, 1);
  assert.equal(stats.week.length, 7);
  assert.equal(stats.week[6].total, 2); // today's answers

    assert.equal((await api("POST", "/api/logout", {})).status, 200);
  assert.deepEqual((await api("GET", "/api/me")).data, { user: null });
});

test("duplicate email is rejected", async () => {
  const api = client();
  assert.equal((await api("POST", "/api/register", ACCOUNT)).status, 409);
});

test("login checks the password and ignores email case", async () => {
  const api = client();
  assert.equal((await api("POST", "/api/login", { email: ACCOUNT.email, password: "wrong!!" })).status, 401);

  const ok = await api("POST", "/api/login", { email: ACCOUNT.email.toUpperCase(), password: ACCOUNT.password });
  assert.equal(ok.status, 200);
  assert.equal((await api("GET", "/api/progress")).data.attempts.length, 1);
});

test("the chat needs an account, checks the question and stops at the daily limit", async () => {
  assert.equal((await client()("POST", "/api/prompt", { prompt: "Што е метафора?" })).status, 401, "guests can't use the model");
  const api = await loggedIn();
  assert.equal((await api("POST", "/api/prompt", { prompt: "  " })).status, 400);
  assert.equal((await api("POST", "/api/prompt", { prompt: "а".repeat(2001) })).status, 400, "too long");
  const limited = await api("POST", "/api/prompt", { prompt: "Што е метафора?" });
  assert.equal(limited.status, 429, "daily limit (0 in tests) is checked before the model");
  assert.match(limited.data.error, /лимит/);
});

test("too many wrong passwords block the login for a while, even with the right one", async () => {
  const api = client();
  await api("POST", "/api/register", { name: "Блок", email: "block@example.test", password: "secret123" });
  for (let i = 0; i < 5; i++) {
    assert.equal((await client()("POST", "/api/login", { email: "block@example.test", password: "wrong!!" })).status, 401);
  }
  const r = await client()("POST", "/api/login", { email: "block@example.test", password: "secret123" });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /15 минути/);
});

test("past exams are listed and each one loads with valid questions", async () => {
  const api = client();
  const list = (await api("GET", "/api/exams")).data;
  assert.ok(Array.isArray(list));
  for (const item of list) {
    const { status, data: exam } = await api("GET", `/api/exams/${item.id}`);
    assert.equal(status, 200);
    assert.ok(exam.questions.length > 0, `${item.id} has questions`);
    for (const q of exam.questions) {
      if (q.type === "mc") {
        // 4 options, or True/False (2) in English tests
        assert.ok([2, 4].includes(q.options.length), `${item.id} #${q.n} has 2 or 4 options`);
        assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, `${item.id} #${q.n} has a valid answer`);
      } else {
        assert.ok(q.answer_text, `${item.id} #${q.n} has an answer text`);
      }
      if (q.passage) assert.ok(exam.passages.some((p) => p.id === q.passage), `${item.id} #${q.n} passage exists`);
      if (q.image) {
        const img = await fetch(`${base}/${q.image}`);
        assert.equal(img.status, 200, `${item.id} #${q.n} figure ${q.image} is served`);
      }
    }
  }
});

test("unknown exam returns 404", async () => {
  const api = client();
  assert.equal((await api("GET", "/api/exams/nope-0000-x")).status, 404);
});

test("mixed exam draws the chosen number of random questions from one subject", async () => {
  const api = client();
  const { data: list } = await api("GET", "/api/exams");
  const mathTotal = list.filter((e) => e.subject === "matematika").reduce((n, e) => n + e.count, 0);

  const { status, data: mix } = await api("GET", "/api/exams/mix?subject=matematika&count=12");
  assert.equal(status, 200);
  assert.equal(mix.subject, "matematika");
  assert.equal(mix.mixed, true);
  assert.equal(mix.questions.length, Math.min(12, mathTotal));
  for (const q of mix.questions) {
    assert.ok(q.q && q.topic && q.from, "each question says which exam it comes from");
    if (q.passage) assert.ok(mix.passages.some((p) => p.id === q.passage), "referenced passage is included");
  }

  // Macedonian: questions on a reading passage keep their passage
  const { data: mk } = await api("GET", "/api/exams/mix?subject=makedonski&count=40");
  assert.equal(mk.questions.length, 40);
  for (const q of mk.questions.filter((x) => x.passage)) assert.ok(mk.passages.some((p) => p.id === q.passage));

  assert.equal((await api("GET", "/api/exams/mix?subject=matematika&count=0")).status, 400);
  assert.equal((await api("GET", "/api/exams/mix?subject=matematika&count=abc")).status, 400);
  assert.equal((await api("GET", "/api/exams/mix?subject=nope&count=5")).status, 404);
});

test("Macedonian exams include the essay task, also in mixed tests", async () => {
  const api = client();
  const list = (await api("GET", "/api/exams")).data.filter((e) => e.subject === "makedonski");
  assert.ok(list.length > 0);
  for (const item of list) {
    const { essay } = (await api("GET", `/api/exams/${item.id}`)).data;
    assert.ok(essay, `${item.id} has an essay`);
    assert.equal(essay.topics.length, 2, `${item.id} has two essay topics`);
    for (const t of essay.topics) assert.ok(t.title && t.guidance.length, `${item.id} topic has a title and guidance`);
    assert.ok(essay.instructions.length && essay.points > 0 && essay.min_words < essay.max_words);
  }
  const mix = (await api("GET", "/api/exams/mix?subject=makedonski&count=5")).data;
  assert.ok(mix.essay && mix.essay.exam_id && mix.essay.from, "mixed Macedonian test has an essay with its origin");
  const math = (await api("GET", "/api/exams/mix?subject=matematika&count=5")).data;
  assert.equal(math.essay, undefined, "math has no essay");
});

test("profile settings: name, e-mail, password, reset statistics, delete account", async () => {
  const api = client();
  const other = client();
  await other("POST", "/api/register", { name: "Друг", email: "taken@example.test", password: "secret123" });
  await api("POST", "/api/register", { name: "Профил", email: "profile@example.test", password: "secret123" });
  const guest = client();
  assert.equal((await guest("PATCH", "/api/me", { name: "X" })).status, 401);

  // Name change needs no password
  let r = await api("PATCH", "/api/me", { name: "  Ново Име  ", email: "profile@example.test" });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.name, "Ново Име");
  assert.equal((await api("GET", "/api/me")).data.user.name, "Ново Име");
  assert.equal((await api("PATCH", "/api/me", { name: "" })).status, 400);
  assert.equal((await api("PATCH", "/api/me", { name: "x".repeat(61) })).status, 400);

  // E-mail change needs the current password and a free address
  assert.equal((await api("PATCH", "/api/me", { email: "new@example.test" })).status, 403);
  assert.equal((await api("PATCH", "/api/me", { email: "taken@example.test", current_password: "secret123" })).status, 409);
  assert.equal((await api("PATCH", "/api/me", { email: "not-an-email", current_password: "secret123" })).status, 400);
  r = await api("PATCH", "/api/me", { email: "New@Example.test", current_password: "secret123" });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.email, "new@example.test");

  // Password change: wrong current password is refused; other devices are logged out
  const secondDevice = client();
  await secondDevice("POST", "/api/login", { email: "new@example.test", password: "secret123" });
  assert.equal((await api("POST", "/api/me/password", { current_password: "nope", new_password: "newpass1" })).status, 403);
  assert.equal((await api("POST", "/api/me/password", { current_password: "secret123", new_password: "123" })).status, 400);
  assert.equal((await api("POST", "/api/me/password", { current_password: "secret123", new_password: "newpass1" })).status, 200);
  assert.ok((await api("GET", "/api/me")).data.user, "this browser stays logged in");
  assert.equal((await secondDevice("GET", "/api/me")).data.user, null, "other device is logged out");
  assert.equal((await client()("POST", "/api/login", { email: "new@example.test", password: "secret123" })).status, 401);
  assert.equal((await client()("POST", "/api/login", { email: "new@example.test", password: "newpass1" })).status, 200);

  // Reset statistics keeps the account
  await api("POST", "/api/attempts", ATTEMPT);
  assert.equal((await api("GET", "/api/stats")).data.summary.exams, 1);
  assert.equal((await api("POST", "/api/me/reset-stats", { current_password: "wrong" })).status, 403);
  assert.equal((await api("POST", "/api/me/reset-stats", { current_password: "newpass1" })).data.deleted, 1);
  assert.equal((await api("GET", "/api/stats")).data.summary.exams, 0);

  // Delete account
  assert.equal((await api("POST", "/api/me/delete", { current_password: "wrong" })).status, 403);
  assert.equal((await api("POST", "/api/me/delete", { current_password: "newpass1" })).status, 200);
  assert.equal((await api("GET", "/api/me")).data.user, null);
  assert.equal((await client()("POST", "/api/login", { email: "new@example.test", password: "newpass1" })).status, 401);
  assert.equal((await other("GET", "/api/me")).data.user.email, "taken@example.test", "other accounts are untouched");
});

test("essay grading checks its input without calling the model", async () => {
  const topic = { title: "Тема", guidance: ["Наведи аргументи."] };
  assert.equal((await client()("POST", "/api/essay/grade", { text: "Есеј.", topic })).status, 401, "guests can't use the model");
  const api = await loggedIn();
  assert.equal((await api("POST", "/api/essay/grade", { text: "", topic })).status, 400);
  // Macedonian essay outside 250-470 words: 0/13 straight away, without the model
  const short = await api("POST", "/api/essay/grade", { text: "Премногу краток есеј.", topic });
  assert.equal(short.status, 200);
  assert.equal(short.data.total, 0);
  assert.equal(short.data.max, 13);
  assert.match(short.data.penalties[0], /250–470/);
  const long = await api("POST", "/api/essay/grade", { text: "збор ".repeat(471), topic });
  assert.equal(long.data.total, 0, "over 470 words is 0 too");
  assert.equal((await api("POST", "/api/essay/grade", { text: "збор ".repeat(100) })).status, 400, "needs a topic");
  assert.equal((await api("POST", "/api/essay/grade", { text: "a".repeat(20001) + " б ".repeat(40), topic })).status, 400);
  // In range, it would go to the model: the daily limit (0 in tests) stops it first
  assert.equal((await api("POST", "/api/essay/grade", { text: "збор ".repeat(300), topic })).status, 429);
});

test("questions can be filtered by topic, in one exam or across all years", async () => {
  const api = client();
  const { data: list } = await api("GET", "/api/exams");
  const exam = list.find((e) => e.id === "makedonski-2024-jun");
  assert.ok(exam.topics["Граматика"] > 0, "the exam list has topic counts");
  assert.equal(Object.values(exam.topics).reduce((a, b) => a + b, 0), exam.count, "every question has a topic");

  // One exam, one topic: only those questions, their reading texts, no essay
  const { data: one } = await api("GET", "/api/exams/makedonski-2024-jun?topic=" + encodeURIComponent("Читање со разбирање"));
  assert.equal(one.questions.length, exam.topics["Читање со разбирање"]);
  assert.ok(one.questions.every((q) => q.topic === "Читање со разбирање"));
  assert.ok(one.questions.every((q) => !q.passage || one.passages.some((p) => p.id === q.passage)), "reading texts come along");
  assert.equal(one.essay, undefined);
  assert.equal(one.topic, "Читање со разбирање");

  // Mixed test of one topic from all years
  const { data: mix } = await api("GET", "/api/exams/mix?subject=matematika&count=8&topic=" + encodeURIComponent("Низи"));
  assert.equal(mix.questions.length, 8);
  assert.ok(mix.questions.every((q) => q.topic === "Низи"));
  assert.equal(mix.writing, undefined);
  assert.match(mix.title, /Низи/);

  assert.equal((await api("GET", "/api/exams/mix?subject=matematika&count=5&topic=nope")).status, 404);
  assert.equal((await api("GET", "/api/exams/makedonski-2024-jun?topic=nope")).status, 404);
});

test("English 2025 exams: June has the official key, August is marked as an AI key", async () => {
  const api = client();
  const { data: list } = await api("GET", "/api/exams");
  const en = list.filter((e) => e.subject === "angliski");
  assert.deepEqual(en.map((e) => e.id).sort(), ["angliski-2025-avg", "angliski-2025-jun"]);
  assert.equal(en.find((e) => e.session === "jun").aiKey, false);
  assert.equal(en.find((e) => e.session === "avg").aiKey, true);
  const { data: avg } = await api("GET", "/api/exams/angliski-2025-avg");
  assert.ok(avg.questions.every((q) => q.ai_key === true), "every August answer is flagged");
  assert.match(avg.source, /не е објавен/);
  const { data: mix } = await api("GET", "/api/exams/mix?subject=angliski&count=20");
  assert.equal(mix.questions.length, 20);
});

test("English exams have the email and essay tasks; the grader checks rubric and length", async () => {
  const api = await loggedIn();
  for (const id of ["angliski-2025-jun", "angliski-2025-avg"]) {
    const { data: exam } = await api("GET", `/api/exams/${id}`);
    assert.deepEqual(exam.writing.map((t) => [t.n, t.kind, t.rubric, t.points]), [[6, "email", "en-email", 5], [7, "essay", "en-essay", 20]]);
    for (const t of exam.writing) assert.equal(t.topics.length, 1, `${id} task ${t.n} has its prompt`);
  }
  const { data: mix } = await api("GET", "/api/exams/mix?subject=angliski&count=5");
  assert.equal(mix.writing.length, 2, "mixed English test brings both writing tasks");
  const topic = { title: "Reply", guidance: [] };
  assert.equal((await api("POST", "/api/essay/grade", { rubric: "nope", text: "word ".repeat(50), topic })).status, 400);
  assert.equal((await api("POST", "/api/essay/grade", { rubric: "en-email", text: "Hi Anna, thanks!", topic })).status, 400, "under 10 words");
  assert.equal((await api("POST", "/api/essay/grade", { rubric: "en-essay", text: "word ".repeat(20), topic })).status, 400, "under 30 words");
});

test("answers are saved live: stats change after each answer, finishing closes the attempt", async () => {
  const api = client();
  await api("POST", "/api/register", { name: "Live", email: `live${Date.now()}@test.mk`, password: "tajna1234" });
  const stats = async () => (await api("GET", "/api/stats")).data;
  const before = await stats();
  assert.equal(before.summary.questions, 0);

  const first = await api("POST", "/api/attempts/live", {
    subject: "angliski", year: "2025 јуни", total: 40, exam_id: "angliski-2025-jun",
    answer: { question: "angliski-2025-jun #1.1", topic: "Читање со разбирање", correct: true, type: "mc" },
  });
  assert.equal(first.status, 200);
  const id = first.data.id;
  let s = await stats();
  assert.equal(s.summary.questions, 1, "first answer shows right away");
  assert.equal(s.summary.exams, 0, "not a finished exam yet");
  assert.equal(s.attempts[0].status, "live");

  await api("POST", "/api/attempts/live", { attempt_id: id, answer: { question: "angliski-2025-jun #1.2", topic: "Читање со разбирање", correct: false, type: "mc" } });
  s = await stats();
  assert.equal(s.summary.questions, 2);
  assert.equal(s.summary.correct, 1);

  assert.equal((await api("POST", `/api/attempts/${id}/finish`, { duration_seconds: 120 })).status, 200);
  s = await stats();
  assert.equal(s.summary.exams, 1);
  assert.equal(s.attempts[0].status, "done");
  assert.equal(s.attempts[0].score, 1);
  assert.equal((await api("POST", `/api/attempts/${id}/finish`, {})).status, 404, "cannot finish twice");
  assert.equal((await api("POST", "/api/attempts/live", { attempt_id: id, answer: { question: "x", correct: true } })).status, 404, "closed attempt takes no answers");

  const other = client();
  await other("POST", "/api/register", { name: "Other", email: `other${Date.now()}@test.mk`, password: "tajna1234" });
  const theirs = (await other("POST", "/api/attempts/live", { subject: "matematika", year: "2025 јуни", total: 30, answer: { question: "q", correct: true } })).data.id;
  assert.equal((await api("POST", "/api/attempts/live", { attempt_id: theirs, answer: { question: "q", correct: true } })).status, 404, "someone else's attempt");
});
