// ---------- Statistics section ----------
// Uses api(), escapeHtml(), SUBJECTS and currentUser from app.js.

// Color follows the subject everywhere (validated colorblind-safe pair; amber is
// low-contrast on white, so every chart also has a legend or labels and a table view).
const SUBJECT_COLORS = { matematika: "#d62828", makedonski: "#f2a600" };
const INK = "#191919";
const INK_2 = "#666666";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";
const TZ = "Europe/Skopje";

const PLOT_CONFIG = { displayModeBar: false, responsive: true };

function baseLayout(extra = {}) {
  return {
    font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif', size: 12, color: INK_2 },
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    margin: { l: 48, r: 16, t: 8, b: 40 },
    hoverlabel: { bgcolor: "#ffffff", bordercolor: AXIS, font: { color: INK, size: 13 } },
    legend: { orientation: "h", x: 0, y: 1.12, font: { color: INK_2 } },
    xaxis: { gridcolor: GRID, linecolor: AXIS, zeroline: false, tickfont: { color: INK_2 } },
    yaxis: { gridcolor: GRID, linecolor: AXIS, zeroline: false, tickfont: { color: INK_2 } },
    ...extra,
  };
}

const subjectName = (s) => SUBJECTS[s] || s;

// "2026-12-12 15:30" in Skopje time (Plotly has no time zones, so pass local strings)
function localStamp(iso) {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${date} ${time}`;
}

function prettyDate(iso) {
  return new Intl.DateTimeFormat("mk-MK", { timeZone: TZ, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

function formatDuration(seconds) {
  if (!seconds) return "0 мин";
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${Math.max(m, 1)} мин`;
}

function examLabel(year) {
  return escapeHtml(year || "");
}

// ---------- Tiles ----------
function renderTiles(s) {
  const tile = (label, value, sub = "", text = false) =>
    `<div class="tile"><p class="tile-label">${label}</p><p class="tile-value${text ? " tile-text" : ""}">${value}</p>${sub ? `<p class="tile-sub">${sub}</p>` : ""}</div>`;
  const strong = s.strongestTopic ? `${escapeHtml(s.strongestTopic.topic)}` : "—";
  const weak = s.weakestTopic ? `${escapeHtml(s.weakestTopic.topic)}` : "—";
  document.getElementById("stat-tiles").innerHTML = [
    tile("Завршени испити", s.exams, s.favoriteSubject ? `најчесто: ${subjectName(s.favoriteSubject)}` : ""),
    tile("Просечна точност", `${s.avgPct}%`, `${s.correct} од ${s.questions} точни одговори`),
    tile("Најдобар резултат", `${s.bestPct}%`),
    tile("Серија 🔥", `${s.currentStreak} ${s.currentStreak === 1 ? "ден" : "дена"}`, `најдолга: ${s.longestStreak}`),
    tile("Вкупно вежбање", formatDuration(s.totalSeconds)),
    tile("Точни по ред 🎯", s.bestRun, "најдолга серија точни одговори"),
    tile("Најсилна тема", strong, s.strongestTopic ? `${s.strongestTopic.pct}% точни` : "треба барем 3 одговори", true),
    tile("Тема за вежбање", weak, s.weakestTopic ? `${s.weakestTopic.pct}% точни` : "треба барем 3 одговори", true),
  ].join("");
}

// ---------- Charts ----------
// Subjects in a fixed order, so a subject keeps its color and legend position
const presentSubjects = (rows) => Object.keys(SUBJECT_COLORS).filter((s) => rows.some((r) => r.subject === s));

function chartTimeline(timeline) {
  // x = attempt number (#1, #2, …): readable whether exams are minutes or weeks apart
  const numbered = timeline.map((t, i) => ({ ...t, n: i + 1 }));
  const subjects = presentSubjects(numbered);
  const traces = subjects.map((subject) => {
    const pts = numbered.filter((t) => t.subject === subject);
    return {
      type: "scatter",
      mode: "lines+markers",
      name: subjectName(subject),
      x: pts.map((p) => p.n),
      y: pts.map((p) => p.pct),
      customdata: pts.map((p) => [`${p.year} · ${localStamp(p.date)}`, `${p.score}/${p.total}`]),
      line: { color: SUBJECT_COLORS[subject], width: 2, shape: "linear" },
      marker: { color: SUBJECT_COLORS[subject], size: 9, line: { color: "#ffffff", width: 2 } },
      hovertemplate: "Обид #%{x}<br>%{customdata[0]}<br><b>%{y}%</b> (%{customdata[1]})<extra>" + subjectName(subject) + "</extra>",
    };
  });
  const last = numbered.length;
  Plotly.react("chart-timeline", traces, baseLayout({
    height: 300,
    showlegend: subjects.length > 1,
    legend: { ...baseLayout().legend, traceorder: "normal" },
    hoverdistance: 40,
    yaxis: { ...baseLayout().yaxis, range: [0, 105], ticksuffix: "%", dtick: 20 },
    xaxis: { ...baseLayout().xaxis, range: [0.5, last + 0.5], tickprefix: "#", dtick: last <= 15 ? 1 : null,
             title: { text: "обид", font: { size: 11, color: INK_2 } } },
  }), PLOT_CONFIG);
}

function chartTopics(topics) {
  // Weakest first = top of the chart (Plotly draws the first category at the bottom)
  const rows = topics.map((t) => ({
    ...t,
    label: t.topic === "Друго" ? `Друго (${subjectName(t.subject)})` : t.topic,
  }));
  const order = rows.map((r) => r.label).reverse();
  const subjects = presentSubjects(rows);
  const traces = subjects.map((subject) => {
    const rs = rows.filter((r) => r.subject === subject);
    return {
      type: "bar",
      orientation: "h",
      name: subjectName(subject),
      y: rs.map((r) => r.label),
      x: rs.map((r) => r.pct),
      text: rs.map((r) => `${Math.round(r.pct)}%`),
      // inside the bar end when it fits (no collision with the target line), outside otherwise
      textposition: "auto",
      insidetextanchor: "end",
      insidetextfont: { color: subject === "makedonski" ? "#0b0b0b" : "#ffffff", size: 12 },
      outsidetextfont: { color: INK, size: 12 },
      cliponaxis: false,
      customdata: rs.map((r) => `${r.correct} од ${r.total}`),
      marker: { color: SUBJECT_COLORS[subject], cornerradius: 4 },
      hovertemplate: "%{y}<br><b>%{x}%</b> точни (%{customdata})<extra>" + subjectName(subject) + "</extra>",
    };
  });
  Plotly.react("chart-topics", traces, baseLayout({
    height: Math.max(180, rows.length * 30 + 70),
    barmode: "overlay",
    bargap: 0.3,
    showlegend: subjects.length > 1,
    legend: { ...baseLayout().legend, traceorder: "normal" },
    margin: { l: 190, r: 48, t: 8, b: 36 },
    xaxis: { ...baseLayout().xaxis, range: [0, 110], ticksuffix: "%", dtick: 20 },
    yaxis: { ...baseLayout().yaxis, gridcolor: "rgba(0,0,0,0)", categoryorder: "array", categoryarray: order, automargin: true, tickfont: { color: INK } },
    // Target line: 60%
    shapes: [{ type: "line", x0: 60, x1: 60, y0: 0, y1: 1, yref: "paper", line: { color: INK_2, width: 1.5, dash: "dash" }, layer: "below" }],
    annotations: [{ x: 60, y: 1, yref: "paper", yanchor: "bottom", text: "цел 60%", showarrow: false, font: { color: INK_2, size: 11 } }],
  }), PLOT_CONFIG);
}

const WEEKDAYS = ["нед", "пон", "вто", "сре", "чет", "пет", "саб"];

function chartWeek(week) {
  const subjects = Object.keys(SUBJECT_COLORS);
  // Category labels like "пет 11.12" (day of week + date)
  const labels = week.map((d) => {
    const date = new Date(d.day + "T12:00:00Z");
    return `${WEEKDAYS[date.getUTCDay()]} ${d.day.slice(8, 10)}.${d.day.slice(5, 7)}`;
  });
  const total = week.reduce((s, d) => s + d.total, 0);
  const correct = week.reduce((s, d) => s + d.correct, 0);
  document.getElementById("week-sub").textContent = total
    ? `Вкупно ${total} прашања во последните 7 дена · ${Math.round((correct / total) * 100)}% точни`
    : "Сè уште нема одговорени прашања оваа недела.";

  const maxDay = Math.max(0, ...week.map((d) => d.total));
  const traces = subjects.map((subject) => ({
    type: "bar",
    name: subjectName(subject),
    x: labels,
    y: week.map((d) => d.counts[subject] || 0),
    customdata: week.map((d) => [d.total, d.correct]),
    marker: { color: SUBJECT_COLORS[subject], line: { color: "#ffffff", width: 2 } }, // 2px surface gap
    hovertemplate: "%{x}<br><b>%{y}</b> прашања<extra>" + subjectName(subject) + "</extra>",
  }));
  Plotly.react("chart-week", traces, baseLayout({
    height: 260,
    barmode: "stack",
    bargap: 0.76, // thin columns (~24px on a desktop-width card) with air between days
    barcornerradius: 4,
    showlegend: true,
    legend: { ...baseLayout().legend, traceorder: "normal" },
    hovermode: "x unified",
    xaxis: { ...baseLayout().xaxis, type: "category", gridcolor: "rgba(0,0,0,0)", tickfont: { color: INK } },
    yaxis: { ...baseLayout().yaxis, rangemode: "tozero", range: [0, Math.max(5, maxDay * 1.18)] },
    // One number on each column's cap: the day's total
    annotations: week.map((d, i) => d.total ? {
      x: labels[i], y: d.total, text: String(d.total), showarrow: false, yanchor: "bottom", yshift: 2,
      font: { color: INK, size: 12 },
    } : null).filter(Boolean),
  }), PLOT_CONFIG);
}

function chartActivity(activity) {
  const subjects = Object.keys(SUBJECT_COLORS);
  const x = activity.map((d) => `${d.day} 12:00`); // centre each day's bar inside its day
  const maxPerDay = Math.max(1, ...activity.map((d) => Object.values(d.counts).reduce((a, b) => a + b, 0)));
  const traces = subjects.map((subject) => ({
    type: "bar",
    name: subjectName(subject),
    x,
    y: activity.map((d) => d.counts[subject] || 0),
    marker: { color: SUBJECT_COLORS[subject], line: { color: "#ffffff", width: 2 } }, // 2px surface gap between segments
    hovertemplate: "%{x|%d.%m}: <b>%{y}</b> испити<extra>" + subjectName(subject) + "</extra>",
  }));
  Plotly.react("chart-activity", traces, baseLayout({
    height: 240,
    barmode: "stack",
    bargap: 0.35,
    barcornerradius: 4,
    showlegend: true,
    legend: { ...baseLayout().legend, traceorder: "normal" },
    hovermode: "x unified",
    xaxis: { ...baseLayout().xaxis, type: "date", tickformat: "%d.%m", gridcolor: "rgba(0,0,0,0)",
             range: [`${activity[0].day} 00:00`, `${activity[activity.length - 1].day} 23:59`] },
    yaxis: { ...baseLayout().yaxis, dtick: maxPerDay <= 5 ? 1 : null, rangemode: "tozero" },
  }), PLOT_CONFIG);
}

// ---------- Tables (also the text view of the charts) ----------
function renderTables(data) {
  document.getElementById("per-subject").innerHTML = data.perSubject.length
    ? `<table><tr><th>Предмет</th><th>Испити</th><th>Просек</th><th>Најдобар</th></tr>${data.perSubject.map((p) =>
        `<tr><td><span class="dot" style="background:${SUBJECT_COLORS[p.subject] || INK_2}"></span>${escapeHtml(subjectName(p.subject))}</td>
         <td>${p.exams}</td><td>${p.avgPct}%</td><td>${p.bestPct}%</td></tr>`).join("")}</table>`
    : `<p class="empty">Нема податоци.</p>`;

  document.getElementById("attempts").innerHTML = data.attempts.length
    ? `<table><tr><th>Датум</th><th>Предмет</th><th>Испит</th><th>Резултат</th><th>Време</th></tr>${data.attempts.map((a) =>
        `<tr><td>${escapeHtml(prettyDate(a.date))}</td><td>${escapeHtml(subjectName(a.subject))}</td>
         <td>${examLabel(a.year)}</td><td>${a.score}/${a.total} (${a.pct}%)</td>
         <td>${a.durationSeconds ? formatDuration(a.durationSeconds) : "—"}</td></tr>`).join("")}</table>`
    : `<p class="empty">Нема зачувани обиди.</p>`;
}

async function loadStats() {
  const guest = document.getElementById("stats-guest");
  const body = document.getElementById("stats-body");
  if (!currentUser) {
    guest.hidden = false;
    body.hidden = true;
    return;
  }
  guest.hidden = true;
  body.hidden = false;

  let data;
  try {
    data = await api("/api/stats");
  } catch (err) {
    document.getElementById("stat-tiles").innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    return;
  }

  renderTiles(data.summary);
  renderTables(data);

  const hasData = data.summary.exams > 0;
  document.getElementById("stats-empty").hidden = hasData;
  document.getElementById("stats-charts").hidden = !hasData;

  // The weekly chart always shows (zeros for a new account); the others only once there is data
  const charts = hasData ? ["chart-week", "chart-timeline", "chart-topics", "chart-activity"] : ["chart-week"];
  // Plotly loads from a CDN with `defer`, so it may arrive after this script on a direct page load
  if (!window.Plotly && document.readyState !== "complete") {
    await new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
  }
  if (!window.Plotly) {
    for (const id of charts) {
      document.getElementById(id).innerHTML = `<p class="empty">Графиконот не можеше да се вчита. Податоците се во табелите подолу.</p>`;
    }
    return;
  }
  for (const id of charts) {
    const el = document.getElementById(id);
    if (!el.classList.contains("js-plotly-plot")) el.innerHTML = ""; // clear an earlier fallback message
  }
  chartWeek(data.week);
  if (!hasData) return;
  chartTimeline(data.timeline);
  chartTopics(data.topics);
  chartActivity(data.activity);
}

window.loadStats = loadStats;
