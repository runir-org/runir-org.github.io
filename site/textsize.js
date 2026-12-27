// Text size button for every page.
// The chosen size is a multiplier (--text-scale) on the page's base font size.
// All text sizes in the CSS are in rem, so everything grows together.
// The choice is remembered in this browser (localStorage) where that is allowed.
(function () {
  const SIZES = [
    { scale: 1,    name: "normal" },
    { scale: 1.15, name: "large" },
    { scale: 1.3,  name: "larger" },
  ];
  const KEY = "runir-text-size";

  function load() {
    try { return Math.max(0, SIZES.findIndex(s => s.name === localStorage.getItem(KEY))); }
    catch (e) { return 0; }   // storage blocked: start at normal
  }
  function save(i) {
    try { localStorage.setItem(KEY, SIZES[i].name); } catch (e) { /* not remembered, still works */ }
  }

  let current = load();
  // Apply at once (this script is in <head>), so the page doesn't jump when it appears.
  document.documentElement.style.setProperty("--text-scale", SIZES[current].scale);

  function label(btn) {
    const next = SIZES[(current + 1) % SIZES.length].name;
    btn.setAttribute("aria-label", `Text size: ${SIZES[current].name}. Change to ${next}`);
    btn.title = `Text size: ${SIZES[current].name}`;
  }

  document.addEventListener("DOMContentLoaded", () => {
    // Front page and About have a nav in the site header; the Frisia page has a breadcrumb line.
    const home = document.querySelector(".site-header nav") || document.querySelector("header .site");
    if (!home) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "textsize";
    btn.innerHTML = '<span class="small">A</span><span class="big">A</span>';
    label(btn);
    btn.addEventListener("click", () => {
      current = (current + 1) % SIZES.length;
      document.documentElement.style.setProperty("--text-scale", SIZES[current].scale);
      save(current);
      label(btn);
    });
    home.appendChild(btn);
  });
})();
