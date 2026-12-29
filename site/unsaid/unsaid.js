// ---------------------------------------------------------------
// Data: the page loads unsaid.json, written by the Rust parser (runparse)
// from data/export.txt and data/inscriptions.csv. To add an inscription,
// add its text to export.txt and a row to inscriptions.csv; nothing here changes.
// ---------------------------------------------------------------

// Places on the map. "Valland (?)" is the reading some give to the last word of Ög 83, <ualu>; its dashed
// line ends there. The others ("unnamed: true") are places the Norse reached that no inscription names:
// they are drawn as hollow rings with no line. "ids" says which inscriptions draw a line to a place.
const DESTS = {
  valland: { point: [2.5, 47.3], label: "Valland (?)", side: "right", ids: ["Ög 83"] },
  rouen: { point: [1.10, 49.44], label: "Rouen", side: "above", ids: [], unnamed: true },
  seville: { point: [-5.98, 37.39], label: "Seville", side: "left", ids: [], unnamed: true },
  lanse: { point: [-55.53, 51.60], label: "L’Anse aux Meadows", side: "right", ids: [], unnamed: true },
};

// An empty point east of Sweden, added to the frame only: it leaves room on the right for the
// "Valland (?)" label and keeps the Högby dot clear of the zoom buttons.
const FRAME_EXTRA = [[30, 50]];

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
    coordinates: [...STONES.map(s => [s.lon, s.lat]), ...Object.values(DESTS).map(d => d.point), ...FRAME_EXTRA]
  };
  projection = d3.geoConicConformal()
    .parallels([40, 60])
    .rotate([20, 0])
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
    const inGroup = dest.ids ? stones.filter(s => dest.ids.includes(s.id)) : stones.filter(s => s.group === group);
    for (const [, list] of d3.groups(inGroup, s => s.map_label || s.place)) {
      const from = [d3.mean(list, s => s.lon), d3.mean(list, s => s.lat)];
      gOverlay.append("path").attr("class", "arc").attr("d", arcPath(from, dest.point));
    }
  }

  for (const dest of Object.values(DESTS).filter(d => d.label)) {
    const [dx, dy] = projection(dest.point);
    gOverlay.append("circle").attr("class", dest.unnamed ? "dest unnamed" : "dest").attr("cx", dx).attr("cy", dy).attr("r", 4);
    // Labels go on the right of the dot, or on the left near the right edge of the map. Rogaland's goes
    // above its dot ("above"): on the left it would cover the Faroese dots on the small map.
    const above = dest.side === "above";
    const left = dest.side ? dest.side === "left" : dx > width * 0.6;
    gOverlay.append("text").attr("class", "place-label region-label")
      .attr("x", above ? dx : left ? dx - 10 : dx + 10).attr("y", above ? dy - 10 : dy + 5)
      .attr("text-anchor", above ? "middle" : left ? "end" : "start").text(dest.label);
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
    // Labels of find spots near the left edge go on the right; the others face the middle.
    const right = x < width * 0.35;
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
// Ög 83 is Swedish and has both normalised forms; the two West Norse inscriptions repeat the Old West
// Norse text in the Runic Swedish layer.
const LAYERS = {
  old_west_norse: "Old West Norse",
  runic_swedish: "Runic Swedish/Danish",
};

// Cards are short: place, English, note and source. The runes and the Old Norse
// open below a "Runes and Old Norse" button. Which ones are open is remembered,
// because selecting a card redraws all of them.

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
const GROUPS = { valland: "cards-valland", vinland: "cards-vinland", lemans: "cards-lemans" };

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

// ---------------------------------------------------------------
// Start
// ---------------------------------------------------------------
// The inscriptions come from unsaid.json, which the Rust parser writes from
// data/export.txt and data/inscriptions.csv (rows whose chapter is "unsaid").
async function loadStones() {
  try {
    const res = await fetch("unsaid.json");
    if (res.ok) return await res.json();
  } catch (e) { /* opened as a file, without a web server */ }
  document.getElementById("cards-valland").innerHTML =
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
