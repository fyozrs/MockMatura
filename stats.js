// Statistics for one student, computed from their saved attempts and answers.
// Pure function (no database access) so it is easy to test.
const TIMEZONE = "Europe/Skopje";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", hourCycle: "h23" });

// SQLite stores datetime('now') as "YYYY-MM-DD HH:MM:SS" in UTC
const toDate = (s) => new Date(String(s).replace(" ", "T") + "Z");
const localDay = (d) => dayFmt.format(d); // "2026-12-12"
const localHour = (d) => Number(hourFmt.format(d));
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

function computeStats({ attempts, answers }, now = new Date()) {
  const today = localDay(now);
  const enriched = attempts.map((a) => {
    const date = toDate(a.finished_at);
    return { ...a, date, day: localDay(date), hour: localHour(date), pct: pct(a.score, a.total) };
  });

  const exams = enriched.length;
  const avgPct = exams ? enriched.reduce((s, a) => s + a.pct, 0) / exams : 0;
  const best = enriched.reduce((b, a) => (!b || a.pct > b.pct ? a : b), null);
  const totalSeconds = enriched.reduce((s, a) => s + (a.duration_seconds || 0), 0);
  const correct = answers.reduce((s, a) => s + (a.correct ? 1 : 0), 0);
  const { current, longest } = streaks(enriched.map((a) => a.day), today);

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

  // Activity over the last 30 days, per subject
  const activity = [];
  for (let i = 29; i >= 0; i--) activity.push({ day: addDays(today, -i), counts: {} });
  const byDay = Object.fromEntries(activity.map((d) => [d.day, d]));
  for (const a of enriched) {
    if (byDay[a.day]) byDay[a.day].counts[a.subject] = (byDay[a.day].counts[a.subject] || 0) + 1;
  }

  // Improvement: best gain between the first and a later attempt of the same exam
  const firstByExam = {};
  let bestGain = 0;
  for (const a of enriched) {
    if (!a.exam_id) continue;
    if (!(a.exam_id in firstByExam)) firstByExam[a.exam_id] = a.pct;
    else bestGain = Math.max(bestGain, a.pct - firstByExam[a.exam_id]);
  }

  const has = (subject) => enriched.some((a) => a.subject === subject);
  const badge = (id, icon, title, desc, earned, progress) => ({ id, icon, title, desc, earned: !!earned, progress });
  const badges = [
    badge("first", "🎓", "Прв чекор", "Заврши го твојот прв испит", exams >= 1),
    badge("five", "📚", "Вредна пчела", "Заврши 5 испити", exams >= 5, `${Math.min(exams, 5)}/5`),
    badge("twenty", "🏆", "Матурант", "Заврши 20 испити", exams >= 20, `${Math.min(exams, 20)}/20`),
    badge("perfect", "💯", "Совршенство", "Освои 100% на еден испит", best && best.pct === 100),
    badge("sniper", "🎯", "Снајперист", "10 точни одговори по ред", bestRun >= 10, `${Math.min(bestRun, 10)}/10`),
    badge("streak3", "🔥", "Во ритам", "Вежбај 3 дена по ред", longest >= 3, `${Math.min(longest, 3)}/3`),
    badge("streak7", "⚡", "Недела во оган", "Вежбај 7 дена по ред", longest >= 7, `${Math.min(longest, 7)}/7`),
    badge("both", "⚖️", "Свестран", "Реши испит и по математика и по македонски", has("matematika") && has("makedonski")),
    badge("comeback", "📈", "Напредок", "Подобри го резултатот на ист испит за 20 поени", bestGain >= 20),
    badge("night", "🦉", "Ноќна птица", "Заврши испит по 22 часот", enriched.some((a) => a.hour >= 22)),
    badge("early", "🌅", "Рано пиле", "Заврши испит пред 8 часот", enriched.some((a) => a.hour < 8)),
    badge("marathon", "⏱️", "Маратонец", "Вежбај вкупно 2 часа", totalSeconds >= 7200,
      `${Math.min(Math.floor(totalSeconds / 60), 120)}/120 мин`),
  ];

  return {
    summary: {
      exams,
      avgPct: round1(avgPct),
      bestPct: best ? round1(best.pct) : 0,
      bestExam: best ? `${best.subject}|${best.year}` : null,
      questions: answers.length,
      correct,
      totalSeconds,
      currentStreak: current,
      longestStreak: longest,
      bestRun,
      favoriteSubject: perSubject[0]?.subject || null,
      strongestTopic: strongest,
      weakestTopic: weakest,
    },
    perSubject,
    timeline: enriched.map((a) => ({ date: a.date.toISOString(), subject: a.subject, year: a.year, pct: round1(a.pct), score: a.score, total: a.total })),
    topics,
    activity,
    badges,
    attempts: [...enriched].reverse().slice(0, 50).map((a) => ({
      subject: a.subject, year: a.year, score: a.score, total: a.total, pct: round1(a.pct),
      date: a.date.toISOString(), durationSeconds: a.duration_seconds,
    })),
  };
}

module.exports = { computeStats, streaks, addDays };
