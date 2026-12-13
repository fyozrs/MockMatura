// ---------- Accessibility settings (no account needed) ----------
// Dyslexia-friendly font and question text size, kept in a cookie for a year.
// The <head> script applies the saved values before the first paint; this file wires up the panel.
(function () {
  const SIZES = [0.9, 1, 1.15, 1.3, 1.5];
  const DEFAULT_SIZE = 1;
  const root = document.documentElement;
  const toggle = document.getElementById("a11y-toggle");
  const panel = document.getElementById("a11y-panel");
  const dyslexic = document.getElementById("a11y-dyslexic");
  const smaller = document.getElementById("a11y-smaller");
  const bigger = document.getElementById("a11y-bigger");
  const sizeLabel = document.getElementById("a11y-size-label");
  if (!toggle || !panel) return;

  // Cookie value like "d1.s2": d = dyslexia font on/off, s = index into SIZES
  function read() {
    const m = document.cookie.match(/(?:^|;\s*)a11y=d([01])\.s(\d)/);
    const size = m ? Number(m[2]) : DEFAULT_SIZE;
    return { dyslexic: !!m && m[1] === "1", size: size < SIZES.length ? size : DEFAULT_SIZE };
  }

  function save(s) {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `a11y=d${s.dyslexic ? 1 : 0}.s${s.size}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  }

  function apply(s) {
    root.classList.toggle("a11y-dyslexic", s.dyslexic);
    root.style.setProperty("--q-scale", SIZES[s.size]);
    dyslexic.checked = s.dyslexic;
    sizeLabel.textContent = `${Math.round(SIZES[s.size] * 100)}%`;
    smaller.disabled = s.size === 0;
    bigger.disabled = s.size === SIZES.length - 1;
  }

  let state = read();
  apply(state);

  function update(change) {
    state = { ...state, ...change };
    apply(state);
    save(state);
  }

  dyslexic.addEventListener("change", () => update({ dyslexic: dyslexic.checked }));
  smaller.addEventListener("click", () => update({ size: Math.max(0, state.size - 1) }));
  bigger.addEventListener("click", () => update({ size: Math.min(SIZES.length - 1, state.size + 1) }));
  document.getElementById("a11y-reset").addEventListener("click", () => update({ dyslexic: false, size: DEFAULT_SIZE }));

  // ----- open / close the panel -----
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", open);
    if (open) {
      place();
      dyslexic.focus();
    }
  }

  // Normally the panel hangs under the button; if that would leave the screen
  // (phones, where the top-bar buttons wrap), it spans the screen width instead.
  function place() {
    panel.classList.remove("a11y-panel-fixed");
    panel.style.top = "";
    const r = panel.getBoundingClientRect();
    if (r.left < 8 || r.right > innerWidth - 8) {
      panel.classList.add("a11y-panel-fixed");
      panel.style.top = `${toggle.getBoundingClientRect().bottom + 8}px`;
    }
  }
  window.addEventListener("resize", () => { if (!panel.hidden) place(); });
  toggle.addEventListener("click", () => setOpen(panel.hidden));
  document.addEventListener("click", (e) => {
    if (!panel.hidden && !e.target.closest(".a11y")) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
})();
