// ---------- Resources tab: subject titles that drop down into nested bullet lists ----------
// The folders and links come from resources.js (window.RESOURCES).
// A folder is a drop-down (<details>); a link is a bullet point.
// An address like #resursi/Математика/Алгебра opens those folders.
(function () {
  const data = window.RESOURCES || [];
  const root = document.getElementById("res-list");
  if (!root) return;

  const isFolder = (e) => Array.isArray(e.items);
  // Macedonian: 1, 21, 31 … ставка (not 11)
  const count = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "ставка" : "ставки"}`;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Only plain web links open; anything else is shown but not clickable
  function safeUrl(u) {
    try {
      const url = new URL(u);
      return url.protocol === "https:" || url.protocol === "http:" ? url : null;
    } catch {
      return null;
    }
  }

  function items(list) {
    const ul = el("ul", "res-items");
    for (const e of list) ul.append(isFolder(e) ? folderItem(e) : linkItem(e));
    if (!list.length) ul.append(el("li", "res-empty", "Наскоро ќе има ресурси тука."));
    return ul;
  }

  function folderItem(f) {
    const li = el("li", "res-folder");
    const d = el("details");
    d.dataset.name = f.name;
    d.append(el("summary", null, f.name), items(f.items));
    li.append(d);
    return li;
  }

  function linkItem(e) {
    const li = el("li");
    const url = safeUrl(e.url);
    if (url) {
      const a = el("a", "res-link", e.name);
      a.href = url.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      li.append(a, el("span", "res-host", url.hostname.replace(/^www\./, "") + " ↗"));
    } else {
      li.append(el("span", "res-link-off", e.name));
    }
    if (e.note) li.append(el("span", "res-note", e.note));
    return li;
  }

  // Subjects: big titles that open their list
  for (const subject of data) {
    const d = el("details", "res-subject");
    d.dataset.name = subject.name;
    const s = el("summary");
    if (subject.icon) s.append(el("span", "res-icon", subject.icon));
    s.append(el("span", null, subject.name), el("span", "res-count", count(subject.items.length)));
    d.append(s, items(subject.items));
    root.append(d);
  }

  // Called by show() in app.js with the part of the address after "resursi/"
  window.openResources = function (rest) {
    const path = (rest || "")
      .split("/")
      .filter(Boolean)
      .map((p) => {
        try {
          return decodeURIComponent(p);
        } catch {
          return p;
        }
      });
    let scope = root;
    for (const name of path) {
      const d = [...scope.querySelectorAll(":scope > details, :scope > ul > li > details")].find((x) => x.dataset.name === name);
      if (!d) break;
      d.open = true;
      scope = d;
    }
  };
})();
