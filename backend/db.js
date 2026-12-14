// SQLite database: users, login sessions and saved exam attempts.
// The file lives in .stack-data/ at the repository root so it survives RepoRun redeploys.
const Database = require("better-sqlite3");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", ".stack-data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "app.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject     TEXT NOT NULL,
    year        TEXT NOT NULL,
    score       INTEGER NOT NULL,
    total       INTEGER NOT NULL,
    finished_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS answers (
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question   TEXT NOT NULL,
    topic      TEXT,
    correct    INTEGER NOT NULL
  );
`);

// Columns added after the first release: add them to existing databases too.
function addColumn(table, column, type) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn("attempts", "exam_id", "TEXT");
addColumn("attempts", "duration_seconds", "INTEGER");
addColumn("answers", "type", "TEXT");
// Live saving: an attempt is created on the first answer and finished at the end.
// Older attempts were saved whole at the end, so they count as finished.
addColumn("attempts", "finished", "INTEGER NOT NULL DEFAULT 1");
addColumn("answers", "answered_at", "TEXT"); // when the answer was given (UTC, like finished_at)

const SESSION_DAYS = 30;

const q = {
  createUser: db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)"),
  userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  createSession: db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)"),
  sessionUser: db.prepare(`
    SELECT u.id, u.email, u.name, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?`),
  userById: db.prepare("SELECT * FROM users WHERE id = ?"),
  updateProfile: db.prepare("UPDATE users SET name = ?, email = ? WHERE id = ?"),
  updatePassword: db.prepare("UPDATE users SET password_hash = ? WHERE id = ?"),
  deleteOtherSessions: db.prepare("DELETE FROM sessions WHERE user_id = ? AND token <> ?"),
  deleteAttempts: db.prepare("DELETE FROM attempts WHERE user_id = ?"),
  deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token = ?"),
  deleteExpired: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
  createAttempt: db.prepare(`INSERT INTO attempts (user_id, subject, year, score, total, exam_id, duration_seconds)
                             VALUES (?, ?, ?, ?, ?, ?, ?)`),
  createAnswer: db.prepare(`INSERT INTO answers (attempt_id, question, topic, correct, type, answered_at)
                            VALUES (?, ?, ?, ?, ?, datetime('now'))`),
  createLiveAttempt: db.prepare(`INSERT INTO attempts (user_id, subject, year, score, total, exam_id, finished)
                                 VALUES (?, ?, ?, 0, ?, ?, 0)`),
  openAttempt: db.prepare("SELECT id FROM attempts WHERE id = ? AND user_id = ? AND finished = 0"),
  answeredCount: db.prepare("SELECT COUNT(*) AS n FROM answers WHERE attempt_id = ?"),
  // score follows the saved answers; finished_at is the last activity until the exam ends
  touchAttempt: db.prepare(`UPDATE attempts SET score = (SELECT COALESCE(SUM(correct), 0) FROM answers WHERE attempt_id = ?),
                            duration_seconds = COALESCE(?, duration_seconds), finished_at = datetime('now') WHERE id = ?`),
  finishAttempt: db.prepare("UPDATE attempts SET finished = 1 WHERE id = ?"),
  statsAttempts: db.prepare(`
    SELECT id, subject, year, score, total, exam_id, duration_seconds, finished_at, finished,
           (SELECT COUNT(*) FROM answers WHERE attempt_id = attempts.id) AS answered
    FROM attempts WHERE user_id = ? ORDER BY id`),
  statsAnswers: db.prepare(`
    SELECT n.attempt_id, a.subject, n.topic, n.correct, n.type, n.answered_at FROM answers n
    JOIN attempts a ON a.id = n.attempt_id
    WHERE a.user_id = ? ORDER BY n.attempt_id, n.rowid`),
  attemptsByUser: db.prepare(`
    SELECT id, subject, year, score, total, finished_at FROM attempts
    WHERE user_id = ? ORDER BY id DESC LIMIT 50`),
  topicsByUser: db.prepare(`
    SELECT a.subject, COALESCE(n.topic, 'Друго') AS topic,
           SUM(n.correct) AS correct, COUNT(*) AS total
    FROM answers n JOIN attempts a ON a.id = n.attempt_id
    WHERE a.user_id = ?
    GROUP BY a.subject, topic
    ORDER BY CAST(SUM(n.correct) AS REAL) / COUNT(*) ASC`),
};

function createUser(email, name, passwordHash) {
  return q.createUser.run(email, name, passwordHash).lastInsertRowid;
}

function findUserByEmail(email) {
  return q.userByEmail.get(email);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  q.createSession.run(token, userId, expires);
  q.deleteExpired.run(Date.now());
  return { token, maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 };
}

function userForSession(token) {
  return token ? q.sessionUser.get(token, Date.now()) : undefined;
}

function deleteSession(token) {
  if (token) q.deleteSession.run(token);
}

const saveAttempt = db.transaction((userId, { subject, year, score, total, answers, examId, durationSeconds }) => {
  const id = q.createAttempt.run(userId, subject, year, score, total, examId || null, durationSeconds ?? null).lastInsertRowid;
  for (const a of answers) q.createAnswer.run(id, a.question, a.topic || null, a.correct ? 1 : 0, a.type || null);
  return id;
});

// Live saving, one answer at a time. Returns the attempt id, or null if the attempt is not
// this user's open attempt (finished, deleted or someone else's).
const addLiveAnswer = db.transaction((userId, { attemptId, subject, year, total, examId, durationSeconds, answer }) => {
  let id = attemptId;
  if (id) {
    if (!q.openAttempt.get(id, userId)) return null;
  } else {
    id = q.createLiveAttempt.run(userId, subject, year, total, examId || null).lastInsertRowid;
  }
  if (q.answeredCount.get(id).n >= 200) return id; // same cap as whole attempts
  q.createAnswer.run(id, answer.question, answer.topic || null, answer.correct ? 1 : 0, answer.type || null);
  q.touchAttempt.run(id, durationSeconds ?? null, id);
  return id;
});

const finishLiveAttempt = db.transaction((userId, attemptId, durationSeconds) => {
  if (!q.openAttempt.get(attemptId, userId)) return false;
  q.touchAttempt.run(attemptId, durationSeconds ?? null, attemptId);
  q.finishAttempt.run(attemptId);
  return true;
});

function progress(userId) {
  return { attempts: q.attemptsByUser.all(userId), topics: q.topicsByUser.all(userId) };
}

// Raw rows for the statistics page (computed in stats.js)
function statsRows(userId) {
  return { attempts: q.statsAttempts.all(userId), answers: q.statsAnswers.all(userId) };
}

// ---------- AI usage per user and day (for the daily limits) ----------
db.exec(`
  CREATE TABLE IF NOT EXISTS ai_usage (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day     TEXT NOT NULL,
    kind    TEXT NOT NULL,
    count   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day, kind)
  )
`);
const usageQ = {
  get: db.prepare("SELECT count FROM ai_usage WHERE user_id = ? AND day = ? AND kind = ?"),
  total: db.prepare("SELECT COALESCE(SUM(count), 0) AS n FROM ai_usage WHERE day = ?"),
  add: db.prepare(`INSERT INTO ai_usage (user_id, day, kind, count) VALUES (?, ?, ?, ?)
                   ON CONFLICT (user_id, day, kind) DO UPDATE SET count = MAX(0, count + excluded.count)`),
  prune: db.prepare("DELETE FROM ai_usage WHERE day < ?"),
};
const aiUsage = (userId, day, kind) => usageQ.get.get(userId, day, kind)?.count || 0;
const aiUsageTotal = (day) => usageQ.total.get(day).n;
const addAiUsage = (userId, day, kind, n = 1) => usageQ.add.run(userId, day, kind, n);
const pruneAiUsage = (beforeDay) => usageQ.prune.run(beforeDay);

// ---------- Profile settings ----------
const findUserById = (id) => q.userById.get(id);
const updateProfile = (id, name, email) => q.updateProfile.run(name, email, id);

// New password: keep this browser logged in, log out every other device
function updatePassword(id, hash, keepToken) {
  q.updatePassword.run(hash, id);
  q.deleteOtherSessions.run(id, keepToken || "");
}

// Answers go too (ON DELETE CASCADE)
const deleteAttempts = (userId) => q.deleteAttempts.run(userId).changes;
// Sessions, attempts and answers go too (ON DELETE CASCADE)
const deleteUser = (id) => q.deleteUser.run(id);

module.exports = {
  createUser, findUserByEmail, createSession, userForSession, deleteSession, saveAttempt, progress, statsRows,
  addLiveAnswer, finishLiveAttempt,
  findUserById, updateProfile, updatePassword, deleteAttempts, deleteUser,
  aiUsage, aiUsageTotal, addAiUsage, pruneAiUsage,
};
