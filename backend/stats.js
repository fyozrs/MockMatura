// Statistics for one student, computed from their saved attempts and answers.
// Pure function (no database access) so it is easy to test.
const TIMEZONE = "Europe/Skopje";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

// SQLite stores datetime('now') as "YYYY-MM-DD HH:MM:SS" in UTC
const toDate = (s) => new Date(String(s).replace(" ", "T") + "Z");
const localDay = (d) => dayFmt.format(d); // "2026-12-12"
const pct = (score, total) => (total ? (score / total) * 100 : 0);
const round1 = (x) => Math.round(x * 10) / 10;

function addDays(day, n) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Current streak (ending today, or yesterday if nothing yet today) and longest streak, in days
function streaks(days, today) {
  const set = new Set(days);
  const sorted = [...set].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  let cursor = set.has(today) ? today : addDays(today, -1);
  while (set.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, longest };
}

// Answers are saved live, one by one, so an attempt can still be in progress.
// Answer-based numbers (questions, correct, topics, best run, the week) use every answer;
// exam-based numbers (exams, average, best, per subject) use finished exams only,
// so a half-done exam does not pull the average down.
const EXAM_SECONDS = 3.5 * 3600;

function computeStats({ attempts, answers }, now = new Date()) {
  const today = localDay(now);
  const all = attempts.map((a) => {
    const date = toDate(a.finished_at); // last activity while the exam is in progress
    return { ...a, date, day: localDay(date), pct: pct(a.score, a.total), done: a.finished !== 0 };
  });
  const enriched = all.filter((a) => a.done);

  const exams = enriched.length;
  const avgPct = exams ? enriched.reduce((s, a) => s + a.pct, 0) / exams : 0;
  const best = enriched.reduce((b, a) => (!b || a.pct > b.pct ? a : b), null);
  const totalSeconds = all.reduce((s, a) => s + (a.duration_seconds || 0), 0); // includes exams in progress
  const correct = answers.reduce((s, a) => s + (a.correct ? 1 : 0), 0);
  // a day counts for the streak as soon as any question was answered
  const activeDays = answers.map((a) => (a.answered_at ? localDay(toDate(a.answered_at)) : null)).filter(Boolean);
  const { current, longest } = streaks([...all.map((a) => a.day), ...activeDays], today);

  // Longest run of correct answers in a row, in the order they were given
  let bestRun = 0;
  let run = 0;
  for (const a of answers) {
    run = a.correct ? run + 1 : 0;
    bestRun = Math.max(bestRun, run);
  }

  // Per subject
  const subjects = {};
  for (const a of enriched) {
    const s = (subjects[a.subject] ??= { subject: a.subject, exams: 0, sumPct: 0, bestPct: 0 });
    s.exams++;
    s.sumPct += a.pct;
    s.bestPct = Math.max(s.bestPct, a.pct);
  }
  const perSubject = Object.values(subjects)
    .map((s) => ({ subject: s.subject, exams: s.exams, avgPct: round1(s.sumPct / s.exams), bestPct: round1(s.bestPct) }))
    .sort((a, b) => b.exams - a.exams);

  // Per topic
  const topicMap = {};
  for (const a of answers) {
    const key = `${a.subject}|${a.topic || "Друго"}`;
    const t = (topicMap[key] ??= { subject: a.subject, topic: a.topic || "Друго", correct: 0, total: 0 });
    t.total++;
    if (a.correct) t.correct++;
  }
  const topics = Object.values(topicMap)
    .map((t) => ({ ...t, pct: round1(pct(t.correct, t.total)) }))
    .sort((a, b) => a.pct - b.pct || b.total - a.total);
  const rated = topics.filter((t) => t.total >= 3); // ignore topics with too few answers
  const strongest = rated.length ? rated[rated.length - 1] : null;
  const weakest = rated.length ? rated[0] : null;

  // Questions answered per day over the last 7 days, per subject: the day the answer was given
  // (older answers have no time of their own and belong to their attempt's day)
  const dayOfAttempt = Object.fromEntries(all.map((a) => [a.id, a.day]));
  const week = [];
  for (let i = 6; i >= 0; i--) week.push({ day: addDays(today, -i), counts: {}, correct: 0, total: 0 });
  const weekByDay = Object.fromEntries(week.map((d) => [d.day, d]));
  for (const ans of answers) {
    const d = weekByDay[ans.answered_at ? localDay(toDate(ans.answered_at)) : dayOfAttempt[ans.attempt_id]];
    if (!d) continue;
    d.counts[ans.subject] = (d.counts[ans.subject] || 0) + 1;
    d.total++;
    if (ans.correct) d.correct++;
  }

  return {
    summary: {
      exams,
      avgPct: round1(avgPct),
      bestPct: best ? round1(best.pct) : 0,
      bestExam: best ? `${best.subject}|${best.year}` : null,
      questions: answers.length,
      correct,
      accuracyPct: round1(pct(correct, answers.length)), // over every answer, changes live
      totalSeconds,
      currentStreak: current,
      longestStreak: longest,
      bestRun,
      favoriteSubject: perSubject[0]?.subject || null,
      strongestTopic: strongest,
      weakestTopic: weakest,
    },
    perSubject,
    topics,
    week,
    attempts: [...all].reverse().slice(0, 50).map((a) => ({
      subject: a.subject, year: a.year, score: a.score, total: a.total, pct: round1(a.pct),
      date: a.date.toISOString(), durationSeconds: a.duration_seconds,
      // unfinished: "live" while the exam time could still be running, then "unfinished"
      status: a.done ? "done" : now - a.date < EXAM_SECONDS * 1000 ? "live" : "unfinished",
      answered: a.answered ?? null,
    })),
  };
}

module.exports = { computeStats, streaks, addDays };
