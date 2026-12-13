// ---------- Resources tab: explorer-style folder view ----------
// The folders and links come from resources.js (window.RESOURCES).
// Every folder has its own address: #resursi/Математика/Алгебра, so Back and shared links work.
(function () {
  const data = window.RESOURCES || [];
  const treeEl = document.getElementById("ex-tree");
  const crumbsEl = document.getElementById("ex-crumbs");
  const listEl = document.getElementById("ex-list");
  const statusEl = document.getElementById("ex-status");
  const upBtn = document.getElementById("ex-up");
  if (!treeEl) return;

  const ROOT = "Ресурси";
  const isFolder = (e) => Array.isArray(e.items);
  const hrefFor = (path) => "#resursi" + path.map((p) => "/" + encodeURIComponent(p)).join("");
  const keyOf = (path) => path.join("\u0001");
  const expanded = new Set(); // folders open in the tree
  let current = [];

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

  // Walks the path as far as it exists; a wrong or old address stops at the last real folder
  function resolve(path) {
    let items = data;
    const ok = [];
    const folders = [];
    for (const name of path) {
      const f = items.find((e) => isFolder(e) && e.name === name);
      if (!f) break;
      ok.push(name);
      folders.push(f);
      items = f.items;
    }
    return { path: ok, items, folder: folders[folders.length - 1] || null };
  }

  const folderIcon = (f, depth) => (depth === 0 && f.icon) || "📁";

  // ----- left: folder tree -----
  function branch(items, parent) {
    const ul = el("ul");
    for (const f of items.filter(isFolder)) {
      const path = [...parent, f.name];
      const key = keyOf(path);
      const sub = f.items.filter(isFolder);
      const li = el("li");
      const node = el("div", "ex-node");
      if (sub.length) {
        const caret = el("button", "ex-caret", "›");
        caret.type = "button";
        caret.setAttribute("aria-expanded", expanded.has(key));
        caret.setAttribute("aria-label", (expanded.has(key) ? "Затвори " : "Отвори ") + f.name);
        caret.addEventListener("click", () => {
          expanded.has(key) ? expanded.delete(key) : expanded.add(key);
          renderTree();
        });
        node.append(caret);
      } else {
        node.append(el("span", "ex-caret-space"));
      }
      const a = el("a");
      a.href = hrefFor(path);
      a.append(el("span", "ex-tree-icon", folderIcon(f, parent.length)), el("span", "ex-tree-name", f.name));
      a.title = f.name;
      if (keyOf(current) === key) a.setAttribute("aria-current", "page");
      node.append(a);
      li.append(node);
      if (sub.length && expanded.has(key)) li.append(branch(f.items, path));
      ul.append(li);
    }
    return ul;
  }

  function renderTree() {
    const rootUl = el("ul");
    const li = el("li");
    const node = el("div", "ex-node");
    const a = el("a");
    a.href = hrefFor([]);
    a.append(el("span", "ex-tree-icon", "🗂️"), el("span", "ex-tree-name", ROOT));
    if (!current.length) a.setAttribute("aria-current", "page");
    node.append(a);
    li.append(node, branch(data, []));
    rootUl.append(li);
    treeEl.replaceChildren(rootUl);
  }

  // ----- top: breadcrumbs -----
  function renderCrumbs() {
    const parts = [ROOT, ...current];
    crumbsEl.replaceChildren();
    parts.forEach((name, i) => {
      if (i) crumbsEl.append(el("span", "ex-sep", "›"));
      const last = i === parts.length - 1;
      const a = el(last ? "span" : "a", "ex-crumb", name);
      if (last) a.setAttribute("aria-current", "page");
      else a.href = hrefFor(current.slice(0, i));
      crumbsEl.append(a);
    });
    upBtn.disabled = !current.length;
  }

  // ----- right: contents of the open folder -----
  function renderList(items) {
    listEl.replaceChildren();
    const depth = current.length;
    for (const e of items) {
      const li = el("li");
      let row;
      if (isFolder(e)) {
        row = el("a", "ex-row");
        row.href = hrefFor([...current, e.name]);
        row.append(rowName(folderIcon(e, depth), e.name, e.note), el("span", "ex-type", e.items.length ? `Папка · ${count(e.items.length)}` : "Папка · празна"));
      } else {
        const url = safeUrl(e.url);
        row = el(url ? "a" : "div", "ex-row" + (url ? "" : " ex-row-off"));
        if (url) {
          row.href = url.href;
          row.target = "_blank";
          row.rel = "noopener noreferrer";
        }
        row.append(rowName("🔗", e.name, e.note), el("span", "ex-type", url ? `${url.hostname.replace(/^www\./, "")} ↗` : "наскоро"));
      }
      li.append(row);
      listEl.append(li);
    }
    if (!items.length) {
      const li = el("li", "ex-empty");
      li.append(el("span", "ex-empty-icon", "📂"), el("p", null, "Оваа папка е празна."), el("p", "ex-empty-sub", "Ресурсите наскоро ќе бидат додадени."));
      listEl.append(li);
    }
    const folders = items.filter(isFolder).length;
    const links = items.length - folders;
    const bits = [];
    if (folders) bits.push(`${folders} ${folders % 10 === 1 && folders % 100 !== 11 ? "папка" : "папки"}`);
    if (links) bits.push(`${links} ${links % 10 === 1 && links % 100 !== 11 ? "линк" : "линкови"}`);
    statusEl.textContent = bits.length ? bits.join(" · ") : "Празна папка";
  }

  function rowName(icon, name, note) {
    const wrap = el("span", "ex-name");
    const text = el("span", "ex-text");
    text.append(el("span", "ex-title", name));
    if (note) text.append(el("span", "ex-note", note));
    wrap.append(el("span", "ex-icon", icon), text);
    return wrap;
  }

  function render(path) {
    const r = resolve(path);
    current = r.path;
    // open the tree down to the current folder
    for (let i = 1; i <= current.length; i++) expanded.add(keyOf(current.slice(0, i)));
    renderTree();
    renderCrumbs();
    renderList(r.items);
  }

  upBtn.addEventListener("click", () => {
    if (current.length) location.hash = hrefFor(current.slice(0, -1)).slice(1);
  });

  // Called by show() in app.js with the part of the address after "resursi/"
  window.openResources = function (rest) {
    const path = (rest || "")
      .split("/")
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    render(path);
  };
})();
