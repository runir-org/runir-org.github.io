// Your name in runes: the spelling itself happens in Rust (runename/src/lib.rs),
// compiled to WebAssembly as runename.wasm. This file only passes text in and out.
// Nothing is sent anywhere: the name stays in the browser.
(async () => {
  const input = document.getElementById("name");
  const out = document.getElementById("runes");
  const body = document.getElementById("pieces");
  const status = document.getElementById("status");

  // What each rune covers, shown next to the letters it was spelled from.
  const NOTES = {
    "ᛁ": "i-rune: i, e and j", "ᚢ": "u-rune: u, v, w, o, y, ö", "ᚴ": "k-rune: k, g, c, q",
    "ᛏ": "t-rune: t and d", "ᛒ": "b-rune: b and p", "ᛅ": "a-rune: a, ä, æ",
    "ᚬ": "the fourth rune, for å", "ᚦ": "þ-rune: th, þ, ð", "ᛋ": "s-rune: s, z, soft c",
    "ᚠ": "f-rune: f, ph", "ᚱ": "r-rune", "ᚼ": "h-rune", "ᚾ": "n-rune", "ᛘ": "m-rune", "ᛚ": "l-rune",
    "᛫": "word divider",
  };

  let wasm;
  try {
    const bytes = await (await fetch("runename.wasm")).arrayBuffer();
    wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports;
  } catch (e) {
    status.textContent = "The spelling tool could not be loaded in this browser.";
    input.disabled = true;
    return;
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  // The three steps described in lib.rs: alloc, write the name, spell, read the result.
  function spell(name) {
    const bytes = enc.encode(name);
    const ptr = wasm.alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    const n = wasm.spell_wasm(ptr, bytes.length);
    // Make the view after the call: memory may have grown, which replaces memory.buffer.
    const text = dec.decode(new Uint8Array(wasm.memory.buffer, wasm.result_ptr(), n));
    return text === "" ? [] : text.split("\n").map((line) => line.split("\t"));
  }

  function show() {
    const pieces = spell(input.value);
    out.textContent = pieces.map(([rune]) => rune).join("");
    body.replaceChildren();
    for (const [rune, letters] of pieces) {
      const tr = document.createElement("tr");
      for (const [text, cls] of [[rune, "r"], [letters, ""], [NOTES[rune] || "", ""]]) {
        const td = document.createElement("td");
        td.textContent = text;
        if (cls) { td.className = cls; td.lang = "non-Runr"; }
        tr.append(td);
      }
      body.append(tr);
    }
    document.getElementById("detail").hidden = pieces.length === 0;
  }

  input.addEventListener("input", show);
  status.textContent = "";
  input.disabled = false;
  show();
})();
