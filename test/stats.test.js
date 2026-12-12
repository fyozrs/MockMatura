// Unit tests for the statistics calculation (no server, no database).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { computeStats, streaks } = require("../stats");

test("streaks: current streak ends today or yesterday, longest is the longest run", () => {
  assert.deepEqual(streaks(["2026-12-10", "2026-12-11", "2026-12-12"], "2026-12-12"), { current: 3, longest: 3 });
  assert.deepEqual(streaks(["2026-12-10", "2026-12-11"], "2026-12-12"), { current: 2, longest: 2 });
  assert.deepEqual(streaks(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-10"], "2026-12-12"), { current: 0, longest: 3 });
  assert.deepEqual(streaks([], "2026-12-12"), { current: 0, longest: 0 });
});

test("computeStats: summary, topics, best run and the past week", () => {
  // Two attempts on the same exam (50% then 100%), at 21:30 and 22:30 Skopje time (UTC+1)
  const attempts = [
    { id: 1, subject: "matematika", year: "2025 јуни", score: 2, total: 4, exam_id: "matematika-2025-jun", duration_seconds: 600, finished_at: "2026-12-12 20:30:00" },
    { id: 2, subject: "matematika", year: "2025 јуни", score: 4, total: 4, exam_id: "matematika-2025-jun", duration_seconds: 300, finished_at: "2026-12-12 21:30:00" },
  ];
  const answers = [
    { attempt_id: 1, subject: "matematika", topic: "Функции", correct: 1, type: "mc" },
    { attempt_id: 1, subject: "matematika", topic: "Функции", correct: 0, type: "mc" },
    { attempt_id: 1, subject: "matematika", topic: "Низи", correct: 0, type: "open" },
    { attempt_id: 1, subject: "matematika", topic: "Низи", correct: 1, type: "open" },
    { attempt_id: 2, subject: "matematika", topic: "Функции", correct: 1, type: "mc" },
    { attempt_id: 2, subject: "matematika", topic: "Функции", correct: 1, type: "mc" },
    { attempt_id: 2, subject: "matematika", topic: "Низи", correct: 1, type: "open" },
    { attempt_id: 2, subject: "matematika", topic: "Низи", correct: 1, type: "open" },
  ];
  const s = computeStats({ attempts, answers }, new Date("2026-12-12T22:00:00Z"));

  assert.equal(s.summary.exams, 2);
  assert.equal(s.summary.avgPct, 75);
  assert.equal(s.summary.bestPct, 100);
  assert.equal(s.summary.questions, 8);
  assert.equal(s.summary.correct, 6);
  assert.equal(s.summary.totalSeconds, 900);
  assert.equal(s.summary.currentStreak, 1);
  assert.equal(s.summary.bestRun, 5); // last answer of attempt 1 + all 4 of attempt 2
  assert.equal(s.topics.length, 2);
  assert.equal(s.activity.length, 30);
  assert.equal(s.activity[29].counts.matematika, 2);

  // Past week: 7 days, today last, all 8 answers today (6 correct)
  assert.equal(s.week.length, 7);
  assert.equal(s.week[6].day, "2026-12-12");
  assert.equal(s.week[6].total, 8);
  assert.equal(s.week[6].correct, 6);
  assert.equal(s.week[6].counts.matematika, 8);
  assert.equal(s.week.slice(0, 6).every((d) => d.total === 0), true);
  assert.equal("badges" in s, false);
});

test("computeStats: empty account", () => {
  const s = computeStats({ attempts: [], answers: [] });
  assert.equal(s.summary.exams, 0);
  assert.equal(s.summary.avgPct, 0);
  assert.equal(s.week.length, 7);
  assert.equal(s.week.every((d) => d.total === 0), true);
});
