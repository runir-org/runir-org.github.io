// Temporary diagnostic: why are phone visits not counted? Shows on screen what happens when the
// GoatCounter script loads, so it can be read on a phone without developer tools.
(() => {
  const out = document.getElementById("out");
  const show = (label, value) => {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = label + ": ";
    li.append(b, String(value));
    out.append(li);
  };

  show("Browser", navigator.userAgent);
  show("Window", innerWidth + " × " + innerHeight);
  show("sendBeacon available", "sendBeacon" in navigator ? "yes" : "no");
  show("Do Not Track", navigator.doNotTrack ?? "not set");
  try { show("Counting switched off on this browser (#toggle-goatcounter)", localStorage.getItem("skipgc") === "t" ? "YES" : "no"); }
  catch (e) { show("Local storage", "not available"); }

  document.addEventListener("securitypolicyviolation", (e) =>
    show("Blocked by the page's security policy", e.blockedURI + " (" + e.violatedDirective + ")"));

  // Load the counter exactly as the other pages do, but with listeners attached.
  let answered = false;
  const s = document.createElement("script");
  s.dataset.goatcounter = "https://runir.goatcounter.com/count";
  s.src = "https://gc.zgo.at/count.v5.js";
  s.crossOrigin = "anonymous";
  s.integrity = "sha384-atnOLvQb9t+jTSipvd75X2yginT4PjVbqDdlJAmxMm+wYElFmeR6EmLP5bYeoRVQ";
  s.async = true;
  s.addEventListener("load", () => {
    answered = true;
    show("Counter script", "loaded");
    const gc = window.goatcounter;
    if (gc && typeof gc.filter === "function") {
      show("Counter skips this visit because", gc.filter() || "no reason: this visit should be counted");
    } else {
      show("Counter object", gc ? "present, without filter()" : "MISSING");
    }
  });
  s.addEventListener("error", () => {
    answered = true;
    show("Counter script", "FAILED to load (blocked by the browser or the network, or the integrity check failed)");
  });
  document.body.append(s);
  setTimeout(() => { if (!answered) show("Counter script", "no answer after 10 seconds"); }, 10000);
})();
