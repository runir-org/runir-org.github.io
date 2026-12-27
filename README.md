# Runir

Runestones and the places they name, starting with the Frisian guild stones in Sigtuna.
The site is published at [runir.org](https://runir.org).

## How it fits together

- `data/export.txt`: inscriptions exported from the Scandinavian Runic-text Database
- `data/stones.csv`: coordinates, place, carvers and database URI for each stone, plus an optional photo (path, credit, source link). Photos live in `site/frisia/img/`.
- `runparse/`: a small Rust program that merges the two into JSON
- `site/`: the website: front page (`index.html`), the Frisia map (`frisia/`, which reads
  `frisia/frisia.json`) and the About page (`about/`). `runir.css` holds the shared styles.
- `.github/workflows/pages.yml`: on every push to `main`, runs the parser and publishes `site/`

To build the data locally:

```
cargo run --manifest-path runparse/Cargo.toml -- data/export.txt data/stones.csv frisa > site/frisia/frisia.json
cd site && python3 -m http.server
```

To run the parser's tests:

```
cargo test --manifest-path runparse/Cargo.toml
```

## Licences

- Code (`runparse/`, `site/`): MIT, see `LICENSE`.
- Runic data (`data/` and the generated JSON): derived from Samnordisk runtextdatabas
  (2020 edition), Institutionen för nordiska språk, Uppsala universitet, under the
  Open Database License (ODbL). See `data/LICENSE.md`.
