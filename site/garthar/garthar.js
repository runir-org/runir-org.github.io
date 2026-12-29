// ---------------------------------------------------------------
// Data: the page loads garthar.json, written by the Rust parser (runparse)
// from data/export.txt and data/inscriptions.csv. To add an inscription,
// add its text to export.txt and a row to inscriptions.csv; nothing here changes.
// ---------------------------------------------------------------

// The places the stones name, one per group of cards (the "group" column in inscriptions.csv).
// Garðar was the whole land of the Rus', not a point: its marker is put roughly between
// Novgorod and Kyiv only to have somewhere to draw the lines to. Hólmgarðr is Novgorod.
// Eifor is one of the Dnieper rapids, now under the Dnipro reservoir; the point is approximate.
// Inscriptions found in the region itself (group "found") get no line.
const DESTS = {
  gardar:    { point: [31.0, 55.0],      label: "Garðar" },
  holmgardr: { point: [31.2755, 58.5215], label: "Hólmgarðr" },
  route:     { point: [35.1, 48.0],      label: "Eifor" },
};

let activeId = null;
let layerChoice = "old_west_norse";   // which normalisation the cards show

// ---------------------------------------------------------------
// Map
// ---------------------------------------------------------------
const svg = d3.select("#map");
const root = svg.append("g");
const gBase = root.append("g");
const gOverlay = root.append("g");
let projection, path, zoom, width, height;

function setupProjection() {
  const box = document.getElementById("map-wrap").getBoundingClientRect();
  width = box.width; height = box.height;
  svg.attr("viewBox", [0, 0, width, height]);
  // Frame every inscription and every named place together, so a new find spot anywhere
  // widens the view by itself.
  const frame = {
    type: "MultiPoint",
    coordinates: [...STONES.map(s => [s.lon, s.lat]), ...Object.values(DESTS).map(d => d.point)]
  };
  projection = d3.geoConicConformal()
    .parallels([48, 62])
    .rotate([-22, 0])
    .fitExtent([[50, 40], [width - 50, height - 40]], frame);
  path = d3.geoPath(projection);
}

function arcPath(from, to) {
  // A gentle curve between two projected points.
  const [x1, y1] = projection(from), [x2, y2] = projection(to);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const dx = x2 - x1, dy = y2 - y1;
  const bend = 0.22;
  const cx = mx - dy * bend, cy = my + dx * bend;
  return `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`;
}

let landFeature = null;

function drawBase() {
  gBase.selectAll("*").remove();
  gBase.append("path")
    .attr("class", "graticule")
    .attr("d", path(d3.geoGraticule().step([10, 10])()));
  if (landFeature) {
    gBase.append("path").attr("class", "land").attr("d", path(landFeature));
  }
}

function drawOverlay(stones) {
  gOverlay.selectAll("*").remove();

  // Group the inscriptions by find spot (their "map_label"): here mostly a province, e.g. Uppland.
  const spots = d3.groups(stones, s => s.map_label || s.place).map(([label, list]) => ({
    label, list,
    lon: d3.mean(list, s => s.lon), lat: d3.mean(list, s => s.lat),
  }));
  // One dashed arc from each find spot to the place its stones name: a connection named on the
  // inscriptions, not a route. A find spot with stones in two groups gets two arcs.
  for (const [group, dest] of Object.entries(DESTS)) {
    const inGroup = stones.filter(s => s.group === group);
    for (const [, list] of d3.groups(inGroup, s => s.map_label || s.place)) {
      const from = [d3.mean(list, s => s.lon), d3.mean(list, s => s.lat)];
      gOverlay.append("path").attr("class", "arc").attr("d", arcPath(from, dest.point));
    }
  }

  for (const dest of Object.values(DESTS)) {
    const [dx, dy] = projection(dest.point);
    gOverlay.append("circle").attr("class", "dest").attr("cx", dx).attr("cy", dy).attr("r", 4);
    // Labels go on the right of the dot, or on the left near the right edge of the map.
    const left = dx > width * 0.6;
    gOverlay.append("text").attr("class", "place-label region-label")
      .attr("x", left ? dx - 10 : dx + 10).attr("y", dy + 5)
      .attr("text-anchor", left ? "end" : "start").text(dest.label);
  }

  // A label per find spot, e.g. "Sigtuna (2 stones)" or "Senja". Labels go on the side
  // of the marker that faces the middle of the map, so they are never cut off.
  for (const spot of spots) {
    const [x, y] = projection([spot.lon, spot.lat]);
    const n = spot.list.length;
    const allStones = spot.list.every(s => s.object === "runestone");
    const text = n > 1 ? `${spot.label} (${n} ${allStones ? "stones" : "inscriptions"})` : spot.label;
    // Find spots in the east share the map with the named places, whose labels are on the
    // right of their dots, so their own labels go on the left.
    const right = x < width / 2 && !spot.list.every(s => s.group === "found");
    const label = gOverlay.append("text").attr("class", "place-label spot-label")
      .attr("x", right ? x + 12 : x - 12).attr("y", y - 9)
      .attr("text-anchor", right ? "start" : "end").text(text);
    // Many find spots lie close together in central Sweden. If this label overlaps one
    // already drawn, move it down a line at a time until it is clear.
    const placed = gOverlay.selectAll(".spot-label").nodes().filter(n => n !== label.node());
    const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    for (let tries = 0; tries < 8 && placed.some(n => overlaps(label.node().getBBox(), n.getBBox())); tries++) {
      label.attr("y", +label.attr("y") + 15);
    }
  }

  const marks = gOverlay.selectAll(".stone")
    .data(stones, d => d.id)
    .join("g")
    .attr("class", markerClass)
    .attr("transform", d => `translate(${projection([d.lon, d.lat])})`)
    .on("click", (event, d) => openCards(stonesNear(d), false));
  marks.append("circle").attr("r", 6);
  marks.append("title").text(d => `${d.id} · ${d.object} · ${d.place}`);
  rescaleMarks(d3.zoomTransform(svg.node()).k);
}

function markerClass(d) {
  return "stone" + (d.object === "runestone" ? "" : " other") + (d.id === activeId ? " active" : "");
}

function rescaleMarks(k) {
  // Keep markers and labels the same size on screen while zooming.
  gOverlay.selectAll(".stone circle").attr("r", 6 / k);
  gOverlay.selectAll("text").attr("transform", function () {
    const x = +this.getAttribute("x"), y = +this.getAttribute("y");
    return `translate(${x},${y}) scale(${1 / k}) translate(${-x},${-y})`;
  });
  gOverlay.selectAll(".dest").attr("r", 4 / k);
}

function setupZoom() {
  zoom = d3.zoom()
    .scaleExtent([1, 4000])
    // Let the page scroll normally over the map: the mouse wheel zooms only with Ctrl (or a
    // trackpad pinch, which browsers report as Ctrl + wheel), and touch zooms only with two fingers.
    .filter(event => {
      // The small map is a locator: dragging it would fight with "click to enlarge".
      if (!document.body.classList.contains("map-open") && event.type === "mousedown") return false;
      if (event.type === "wheel") return event.ctrlKey || event.metaKey;
      if (event.type.startsWith("touch")) return event.touches.length > 1;
      return !event.button;
    })
    // d3 speeds up Ctrl + wheel tenfold for pinches; keep that for small pinch steps only,
    // so that Ctrl + mouse wheel does not jump.
    .wheelDelta(event => -event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002)
                         * (Math.abs(event.deltaY) < 20 ? 10 : 1))
    .on("zoom", (event) => {
      root.attr("transform", event.transform);
      rescaleMarks(event.transform.k);
    });
  svg.call(zoom);
  d3.select("#zoom-in").on("click", () => svg.transition().call(zoom.scaleBy, 2));
  d3.select("#zoom-out").on("click", () => svg.transition().call(zoom.scaleBy, 0.5));
}

function flyTo(stone) {
  const [x, y] = projection([stone.lon, stone.lat]);
  const k = 400;   // close enough to tell neighbouring parishes apart
  const t = d3.zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-x, -y);
  svg.transition().duration(1200).call(zoom.transform, t);
}

// ---------------------------------------------------------------
// Cards
// ---------------------------------------------------------------
const LAYERS = {
  old_west_norse: "Old West Norse",
  runic_swedish: "Runic Swedish/Danish",
};

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Cards are short: place, English, note and source. The runes and the Old Norse
// open below a "Runes and Old Norse" button. Which ones are open is remembered,
// because selecting a card redraws all of them.
const openIds = new Set();

function cardHtml(s) {
  const isStone = s.object === "runestone";
  const meta = [isStone ? "" : s.object, s.dating, keptAt(s.kept_at)]
    .filter(Boolean).join(" · ");
  const facts = [
    s.carvers.length ? `Carver: ${escapeHtml(s.carvers.join(" / "))}` : "",
    s.original_site === true ? "Stands in its original place"
      : s.original_site === false ? "Moved from its original place" : "",
  ].filter(Boolean).map(f => `<span>${f}</span>`).join("");
  return `
    <article class="card compact" data-id="${escapeHtml(s.id)}">
      <h3><span class="id">${escapeHtml(s.id)}</span>${escapeHtml(s.place)}</h3>
      ${meta ? `<p class="meta">${escapeHtml(meta[0].toUpperCase() + meta.slice(1))}</p>` : ""}
      ${s.lost ? `<p class="lost">Lost: the text is known from older records.</p>` : ""}
      <div class="layer english">
        <span class="text">${escapeHtml(s.english)}</span>
      </div>
      ${s.note ? `<p class="note">${escapeHtml(s.note)}</p>` : ""}
      <details class="more" data-id="${escapeHtml(s.id)}"${openIds.has(s.id) ? " open" : ""}>
        <summary>Runes and Old Norse</summary>
        <div class="layer translit">
          <span class="label">${isStone ? "On the stone" : "On the object"} (transliterated)</span>
          <span class="text">${(s.transliteration || "").split(" ").map(t => `<span class="tok">${escapeHtml(t)}</span>`).join(" ")}</span>
        </div>
        <div class="layer">
          <span class="label">Normalised as
            <span class="tabs" role="group" aria-label="Normalised form">
              ${Object.entries(LAYERS).map(([key, name]) =>
                `<button type="button" data-layer="${key}" aria-pressed="${key === layerChoice}">${name}</button>`).join("")}
            </span>
          </span>
          <span class="text">${escapeHtml(s[layerChoice])}</span>
        </div>
        ${facts ? `<div class="facts">${facts}</div>` : ""}
      </details>
      <div class="cite">
        Runic inscription ${escapeHtml(s.id)} in the latest (2020) edition of Samnordisk runtextdatabas,
        Institutionen för nordiska språk, Uppsala universitet.
        <a class="uri" href="${escapeHtml(s.uri)}" title="${escapeHtml(s.uri)}" target="_blank" rel="noopener">Runor ↗</a>
      </div>
    </article>`;
}

// The stones are listed by what the inscriptions say (the "group" column in inscriptions.csv),
// one line each: the ID, where it was found, and the start of the English text. A line, or a
// dot on the map, opens the full card in a window. Within each group they are in ID order.
const GROUPS = { gardar: "cards-gardar", holmgardr: "cards-holmgardr", route: "cards-route", found: "cards-found" };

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

function renderRows(stones) {
  for (const [group, boxId] of Object.entries(GROUPS)) {
    // Sort by ID the way people count: Sö 82 before Sö 170 (Swedish order puts Ö last).
    const list = stones.filter(s => (s.group || "other") === group)
      .sort((a, b) => a.id.localeCompare(b.id, "sv", { numeric: true }));
    const box = document.getElementById(boxId);
    box.innerHTML = `<ul class="stone-list">${list.map(rowHtml).join("")}</ul>`;
    // Show how many stones each group has, e.g. "(17)".
    const count = document.querySelector(`[data-count="${group}"]`);
    if (count) count.textContent = `(${list.length})`;
    box.querySelectorAll(".row").forEach(row => {
      row.addEventListener("click", () => openCards([row.dataset.id], true));
    });
  }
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

let STONES = [];

function select(id, fly) {
  activeId = id;
  document.querySelectorAll(".row").forEach(r => r.classList.toggle("active", r.dataset.id === id));
  gOverlay.selectAll(".stone").attr("class", markerClass);
  const stone = STONES.find(s => s.id === id);
  // From the list, move the small map to the stone (on phones it is out of view, which is fine).
  if (fly && stone) flyTo(stone);
}

// ---------------------------------------------------------------
// Start
// ---------------------------------------------------------------
// The inscriptions come from garthar.json, which the Rust parser writes from
// data/export.txt and data/inscriptions.csv (rows whose chapter is "garthar").
async function loadStones() {
  try {
    const res = await fetch("garthar.json");
    if (res.ok) return await res.json();
  } catch (e) { /* opened as a file, without a web server */ }
  document.getElementById("cards-gardar").innerHTML =
    "<p>The inscriptions could not be loaded. If you opened this page as a file, start a local web server " +
    "(see the README).</p>";
  return [];
}

async function loadLand() {
  try {
    const topo = await d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-50m.json",
      { integrity: "sha256-YZR3/2kMCGiF5Fy5FwfXg4BVYb11ro5De31GlLAgTg8=" });
    return topojson.feature(topo, topo.objects.land);
  } catch (e) {
    console.warn("Could not load the coastline; drawing the map without it.", e);
    return null;
  }
}

// "On this page": mark the section that is currently in view.
function setupScrollSpy() {
  const links = [...document.querySelectorAll('.onpage a[href^="#"]')];
  const byId = new Map(links.map(a => [a.getAttribute("href").slice(1), a]));
  const visible = new Set();
  const observer = new IntersectionObserver(entries => {
    for (const e of entries) e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id);
    // The first section (in page order) that is in view is the current one.
    const current = [...byId.keys()].find(id => visible.has(id));
    links.forEach(a => a.removeAttribute("aria-current"));
    if (current) byId.get(current).setAttribute("aria-current", "true");
  }, { rootMargin: "0px 0px -60% 0px" });
  byId.forEach((_, id) => { const el = document.getElementById(id); if (el) observer.observe(el); });
}

// Redraw the map for its current size (after a window resize, or when it is enlarged).
function redraw() {
  setupProjection();
  drawBase();
  drawOverlay(STONES);
  svg.call(zoom.transform, d3.zoomIdentity);   // start from the overview
}

function setMapOpen(open) {
  document.body.classList.toggle("map-open", open);
  const b = document.getElementById("map-size");
  b.setAttribute("aria-expanded", String(open));
  b.setAttribute("aria-label", open ? "Close the large map" : "Enlarge map");
  b.textContent = open ? "×" : "⤢";
  redraw();
}

async function start() {
  STONES = (await loadStones()).filter(s => s.lat != null && s.lon != null);
  setupProjection();
  setupZoom();
  drawBase();
  drawOverlay(STONES);
  renderRows(STONES);

  landFeature = await loadLand();
  drawBase();

  window.addEventListener("resize", redraw);
  setupScrollSpy();

  // Enlarge the map with the ⤢ button, or by clicking the small map (not on a stone).
  const sizeButton = document.getElementById("map-size");
  sizeButton.addEventListener("click", () => setMapOpen(!document.body.classList.contains("map-open")));
  // A click enlarges the small map, but not after a drag (pointer moved more than 5 px).
  let downAt = null;
  svg.on("pointerdown.enlarge", (event) => { downAt = [event.clientX, event.clientY]; });
  svg.on("click.enlarge", (event) => {
    const moved = downAt && Math.hypot(event.clientX - downAt[0], event.clientY - downAt[1]) > 5;
    if (!moved && !document.body.classList.contains("map-open") && !event.target.closest(".stone")) setMapOpen(true);
  });
  document.querySelector(".map-backdrop").addEventListener("click", () => setMapOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dialog.open && document.body.classList.contains("map-open")) setMapOpen(false);
  });
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  // A click on the dark backdrop lands on the <dialog> element itself, not on its content.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
}

start();

// Where the object is kept now, for the card: "now in the Ashmolean Museum", but "now at
// Orkesta church" or "now built into …" when the text starts with its own word for where,
// and the text as it is when it already says "now" or tells a longer story ("taken to …").
function keptAt(k) {
  if (!k) return "";
  if (/^(now|taken)\b/.test(k)) return k;
  if (/^(at|in|on|by|near|outside|west|east|north|south|built)\b/.test(k)) return `now ${k}`;
  return `now in ${k}`;
}
