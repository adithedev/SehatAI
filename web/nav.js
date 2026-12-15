/* Mobile sidebar toggle (the original CSS hid the sidebar under 768px with no way to open it). */
(() => {
  const sb = document.querySelector(".sidebar");
  if (!sb) return;
  const btn = document.createElement("button");
  btn.className = "menu-toggle"; btn.type = "button"; btn.setAttribute("aria-label", "Open menu");
  btn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const scrim = document.createElement("div"); scrim.className = "scrim";
  document.body.append(btn, scrim);
  const set = (open) => { sb.classList.toggle("open", open); scrim.classList.toggle("show", open); };
  btn.addEventListener("click", () => set(!sb.classList.contains("open")));
  scrim.addEventListener("click", () => set(false));
  sb.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => set(false)));
})();
