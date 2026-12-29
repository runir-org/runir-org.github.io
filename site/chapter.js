// ---------------------------------------------------------------
// chapter.js: the parts every chapter page shares. The list of stones (one line each)
// and the window that shows a stone's full card.
//
// It is loaded before the chapter's own script (e.g. serkland.js), in index.html:
//   <script src="../chapter.js"></script>
//   <script src="serkland.js"></script>
// Both are plain scripts, so a name declared at the top level of one can be used in the other.
// The functions here use these names, which each chapter script defines:
//   cardHtml(s)        the full card of one stone (it differs per chapter: photos, "lost")
//   svg, projection    the map and how it turns longitude/latitude into screen positions
//   gOverlay, markerClass, flyTo   the map dots, their CSS class, and moving the map to a stone
// A function only looks those names up when it runs, after both scripts have loaded.
// ---------------------------------------------------------------

// Shared state. The chapter script fills STONES from its JSON file when the page starts.
let STONES = [];
let activeId = null;                  // the stone selected now (marked in the list and on the map)
let layerChoice = "old_west_norse";   // which normalisation the cards show
const openIds = new Set();            // cards whose "Runes and Old Norse" section is open

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// The start of the English text, cut at a space: "Tóla had this stone raised in memory of …"
function gist(s, max = 80) {
  const t = s.english || "";
  if (t.length <= max) return t;
  const cut = t.lastIndexOf(" ", max);
  return t.slice(0, cut > 0 ? cut : max) + " …";
}

function rowHtml(s) {
  return `<li><button type="button" class="row${s.id === activeId ? " active" : ""}" data-id="${escapeHtml(s.id)}">
      <span class="id">${escapeHtml(s.id)}</span>
      <span class="where">${escapeHtml(s.place)}${s.lost ? " (lost)" : ""}</span>
      <span class="gist">${escapeHtml(gist(s))}</span>
    </button></li>`;
}

// The card window is a <dialog>: the browser keeps keyboard focus inside it, closes it with
// Escape, and puts the focus back on the line or dot that opened it.
const dialog = document.getElementById("card-dialog");
let shownIds = [];   // the stones in the window right now

// The clicked stone first, then every other stone whose dot lies within 10 screen pixels of
// it at the current zoom, in ID order. Dots that close overlap, so a reader could not click
// the hidden ones: three fragments in Strängnäs Cathedral, or, on the overview, neighbouring
// parishes. Zoomed in, they separate.
function stonesNear(d) {
  const k = d3.zoomTransform(svg.node()).k;
  const [x, y] = projection([d.lon, d.lat]);
  const near = STONES.filter(s => {
    const [sx, sy] = projection([s.lon, s.lat]);
    return s.id !== d.id && Math.hypot(sx - x, sy - y) * k < 10;
  }).sort((a, b) => a.id.localeCompare(b.id, "sv", { numeric: true }));
  return [d.id, ...near.map(s => s.id)];
}

// The window shows the card of the first stone in shownIds. Other stones whose dots overlap
// it are listed below the card as lines; choosing one swaps the card.
function renderDialog() {
  const list = shownIds.map(id => STONES.find(s => s.id === id)).filter(Boolean);
  const [first, ...others] = list;
  // "Also at this place" only when they really share the place (e.g. Strängnäs Cathedral).
  const samePlace = others.every(s => s.place === first.place);
  dialog.setAttribute("aria-label", `Inscription ${first.id}`);
  const body = dialog.querySelector(".dialog-body");
  body.innerHTML = cardHtml(first) + (others.length ? `
    <h3 class="also">${samePlace ? "Also at this place" : "Other inscriptions whose dots overlap here"}</h3>
    ${samePlace ? "" : `<p class="dialog-note-small">Zoom in on the map to tell them apart.</p>`}
    <ul class="stone-list">${others.map(rowHtml).join("")}</ul>` : "");
  body.querySelectorAll("details.more").forEach(d => {
    d.addEventListener("toggle", () => {
      if (d.open) openIds.add(d.dataset.id); else openIds.delete(d.dataset.id);
    });
  });
  body.querySelectorAll(".tabs button").forEach(btn => {
    btn.addEventListener("click", () => {
      layerChoice = btn.dataset.layer;
      renderDialog();
    });
  });
  body.querySelectorAll(".row").forEach(row => {
    row.addEventListener("click", () => {
      const id = row.dataset.id;
      shownIds = [id, ...shownIds.filter(x => x !== id)];
      select(id, false);
      renderDialog();
      dialog.scrollTop = 0;
      dialog.querySelector(".dialog-close").focus();
    });
  });
}

function openCards(ids, fly) {
  if (!ids.length) return;
  shownIds = ids;
  select(ids[0], fly);
  renderDialog();
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function select(id, fly) {
  activeId = id;
  document.querySelectorAll(".row").forEach(r => r.classList.toggle("active", r.dataset.id === id));
  gOverlay.selectAll(".stone").attr("class", markerClass);
  const stone = STONES.find(s => s.id === id);
  // From the list, move the small map to the stone (on phones it is out of view, which is fine).
  if (fly && stone) flyTo(stone);
}

// The × button, and a click on the dimmed page, close the window.
dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
// A click on the dark backdrop lands on the <dialog> element itself, not on its content.
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
