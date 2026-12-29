// Places named on the stones. Coordinates are only the rough centre of a
// region. "dx"/"dy" move the label so labels don't overlap; "anchor" sets
// which end of the label sits at that point.
const CHAPTERS = [
  { name: "Frísir",     at: [5.6, 52.9],   href: "frisia/", chapter: "frisia", dx: 0, dy: -14, anchor: "middle" },
  { name: "England",    at: [-1.5, 52.6],  href: "england/", chapter: "england", dx: 0,   dy: -14, anchor: "middle",
    narrow: { dx: -9, dy: 5, anchor: "end" } },
  { name: "Eistland", at: [25.8, 58.9], href: "eistland/", chapter: "eistland", title: "Eistland (Estonia, Livonia and Finland)",
    dx: 10, dy: 5, anchor: "start" },
  // "West over sea": the marker stands off the west coast of Scotland, away from England's.
  { name: "Vestr um haf", at: [-7.0, 57.3], href: "west/", chapter: "west", title: "west over sea (the British Isles)",
    dx: -10, dy: 5, anchor: "end" },
  // The North Atlantic: the marker is in Iceland. Its finds reach north-western Greenland, so they do not
  // widen the map ("frameFinds: false"): the Greenland dots fall outside it, the Faroese and Icelandic ones show.
  { name: "Ísland, Grœnland", at: [-19.0, 64.9], href: "atlantic/", chapter: "atlantic",
    title: "the North Atlantic (the Faroe Islands, Iceland and Greenland)", frameFinds: false,
    dx: 10, dy: 5, anchor: "start" },
  // What the stones don't say: the marker is in France, where Ög 83's <ualu> may point (Valland).
  { name: "Valland?", at: [2.5, 47.3], href: "unsaid/", chapter: "unsaid",
    title: "what the stones don’t say (France, Spain and America)", dx: 10, dy: 5, anchor: "start" },
  { name: "Grikkland",  at: [28.97, 41.01], href: "greece/", chapter: "greece", dx: 0, dy: 22, anchor: "middle" },
  // Garðar was the whole land of the Rus'; the marker stands roughly between Novgorod and Kyiv.
  { name: "Garðar",     at: [31.0, 55.0],  href: "garthar/", chapter: "garthar", dx: 10, dy: 5, anchor: "start" },
  // The south: Langbarðaland (its marker in southern Italy) and Jerusalem link to one chapter.
  { name: "Langbarðaland", at: [15.8, 41.0], href: "south/", chapter: "south", title: "the south (Langbarðaland, Rome, Jerusalem)",
    dx: -10, dy: 5, anchor: "end" },
  { name: "Jórsalir",   at: [35.22, 31.78], href: "south/", dx: 10, dy: 5, anchor: "start" },
  { name: "Serkland",   at: [52, 35.5],   href: "serkland/", chapter: "serkland", dx: 0, dy: 22, anchor: "middle" },  // south of the Caspian, on land
];
// Where the inscriptions of the written chapters were found. inscriptions.json is
// written by the Rust parser from data/inscriptions.csv (runparse --all), so a new
// row there adds a dot here without changing this page.
let FINDS = [];

const svg = d3.select("#overview");

// Group the find spots of live chapters by place and chapter, e.g. the two Sigtuna stones.
// A province with stones for two chapters (Uppland: Greece and Garðar) gets one dot per chapter,
// so that each dot links to the chapter its stones belong to.
function findSpots() {
  const live = CHAPTERS.filter(c => c.chapter).map(c => c.chapter);
  const finds = FINDS.filter(f => f.lat != null && f.lon != null && f.chapters.some(c => live.includes(c)));
  const chapterOf = f => f.chapters.find(c => live.includes(c));
  return d3.groups(finds, f => `${f.map_label || f.place}|${chapterOf(f)}`).map(([key, list]) => ({
    label: key.split("|")[0], list, chapter: CHAPTERS.find(c => c.chapter === chapterOf(list[0])),
    at: [d3.mean(list, f => f.lon), d3.mean(list, f => f.lat)],
  }));
}

function draw(land) {
  const box = svg.node().getBoundingClientRect();
  const width = box.width, height = box.height;
  svg.attr("viewBox", [0, 0, width, height]);
  svg.selectAll("*").remove();

  // Frame England to the Caspian and the Mediterranean to central Sweden, widened
  // by itself to take in every chapter marker (Jerusalem, for example) and every find spot
  // (Senja in northern Norway, for example).
  const spots = findSpots();
  const frame = { type: "MultiPoint",
    coordinates: [[-7, 34], [55, 34], [55, 63], [-7, 63], ...CHAPTERS.map(c => c.at),
                  ...spots.filter(s => s.chapter.frameFinds !== false).map(s => s.at)] };
  const projection = d3.geoConicConformal()
    .parallels([40, 60])
    .rotate([-22, 0])
    .fitExtent([[16, 36], [width - 16, height - 36]], frame);
  const path = d3.geoPath(projection);

  svg.append("path").attr("class", "graticule").attr("d", path(d3.geoGraticule().step([10, 10])()));
  if (land) svg.append("path").attr("class", "land").attr("d", path(land));

  // Find spots: small dots where inscriptions naming a place were found. Each links to its
  // chapter. They have no labels: with three chapters the labels crowded the chapter names.
  // The place and its inscriptions show on hover (and to screen readers) through the title.
  for (const spot of spots) {
    const [x, y] = projection(spot.at);
    const g = svg.append("a").attr("href", spot.chapter.href).attr("class", "find");
    g.append("circle").attr("cx", x).attr("cy", y).attr("r", 3);
    g.append("title").text(`${spot.label}: ${spot.list.map(f => `${f.id} (${f.object})`).join(", ")} · names ${spot.chapter.title || spot.chapter.name}`);
  }

  // On a narrow map, some labels move and the "planned" note is left out
  // (the caption under the map says the same).
  const narrow = width < 600;

  for (const c of CHAPTERS) {
    const [x, y] = projection(c.at);
    const pos = (narrow && c.narrow) || c;
    // A live chapter is a link; planned ones are plain groups.
    const g = c.href
      ? svg.append("a").attr("href", c.href).attr("class", "place live")
      : svg.append("g").attr("class", "place");
    g.append("circle").attr("class", "dot").attr("cx", x).attr("cy", y).attr("r", c.href ? 7 : 5);
    const label = g.append("text")
      .attr("x", x + pos.dx).attr("y", y + pos.dy).attr("text-anchor", pos.anchor).text(c.name);
    if (!c.href && !narrow) label.append("tspan").attr("class", "soon").text(" · planned");

    // Nudge a label back inside the map if it runs over an edge.
    const b = label.node().getBBox();
    const shift = Math.min(0, width - 6 - (b.x + b.width)) + Math.max(0, 6 - b.x);
    if (shift) label.attr("x", x + pos.dx + shift);
    g.append("title").text(c.href ? `${c.name}: read the chapter` : `${c.name}: chapter planned`);
  }
}

async function start() {
  try {
    const res = await fetch("inscriptions.json");
    if (res.ok) FINDS = await res.json();
  } catch (e) { console.warn("Could not load inscriptions.json; drawing the map without find spots.", e); }
  draw(null);  // draw markers at once, coastlines when they arrive
  let land = null;
  try {
    const topo = await d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json",
      { integrity: "sha256-6tX2gRnEmpJQkC59owO8sgk0G7uP7+c2mkObSLcEZYo=" });
    land = topojson.feature(topo, topo.objects.land);
  } catch (e) {
    console.warn("Could not load the coastline; drawing the map without it.", e);
  }
  draw(land);
  window.addEventListener("resize", () => draw(land));
}
start();
