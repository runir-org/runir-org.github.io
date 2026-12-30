# Runir

Runestones and the places they name, starting with the Frisian guild stones in Sigtuna.
The site is published at [runir.org](https://runir.org).

## How it fits together

- `data/export.txt`: inscriptions exported from the Scandinavian Runic-text Database
- `data/inscriptions.csv`: one row per inscription. Only `id` is required; the parser finds
  the other columns by name, in any order: `chapter` (one or more, separated by `;`),
  `object` (e.g. `runestone`, `silver neck ring`), `lat`, `lon`, `place`, `map_label`
  (inscriptions with the same label share one label on the map, e.g. "Sigtuna (2 stones)"),
  `dating`, `kept_at`, `carvers` (`;`-separated), `original_site` (`yes`/`no`), `uri`,
  `photo`, `photo_credit`, `photo_source` and `note` (a short comment shown on the card).
  Photos live in `site/frisia/img/`.

  **To add an inscription:** paste its block from the database export into `export.txt`,
  add a row here with its chapter, and push. The chapter page, its map and the front-page
  map pick it up by themselves: runestones under "The stones", other objects under
  "Other runic inscriptions", each with a marker and a dashed line to the place it names.
- `runparse/`: a small Rust program that merges the two into JSON
- `site/`: the website: front page (`index.html`), the Frisia map (`frisia/`, which reads
  `frisia/frisia.json`) and the About page (`about/`). `runir.css` holds the shared styles.
- `.github/workflows/pages.yml`: on every push to `main`, runs the parser and publishes `site/`

To build the data locally:

```
cargo run --manifest-path runparse/Cargo.toml -- data/export.txt data/inscriptions.csv --chapter frisia > site/frisia/frisia.json
cargo run --manifest-path runparse/Cargo.toml -- data/export.txt data/inscriptions.csv --all > site/inscriptions.json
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

## The site header

The header (owl, Regions, Runes, About) is kept in one file, `templates/header.html`. Every page
has the header between two markers:

```html
<!-- header: runes -->
<header class="site-header">…</header>
<!-- /header -->
```

On every deploy the `stamp` program (Rust, in `stamp/`) writes the template between the markers
on each page. To change the header, edit the template; to see the result locally, run
`cargo run --manifest-path stamp/Cargo.toml -- templates/header.html site`. The word after
`header:` is the page's section (`runes` or `about`), which underlines its link. A new page needs
the two markers; without them the build stops.

## Security

Each page carries a Content Security Policy in a `<meta>` tag. It lets the browser load only
this site's own files, plus D3, topojson and the map coastlines from `cdn.jsdelivr.net`.
That is why every page's script and styles live in their own `.js` and `.css` files: the policy
blocks scripts and styles written inline in the HTML.

The name page (`site/name/`) also allows `'wasm-unsafe-eval'`, which browsers require before they
run WebAssembly; it only loads the site's own `runename.wasm`.

GoatCounter (visit counting) is allowed: its script from `gc.zgo.at` (pinned to v5 with an
integrity hash) and its counts sent to `runir.goatcounter.com`. To use anything else from another site, add its address to the policy on
every page, or the browser will block it. GitHub Pages does not let us set server headers, so
HSTS, `X-Frame-Options` and `X-Content-Type-Options` cannot be added while the site is hosted there.

## How changes arrive

Changes prepared with Claude come as `.patch` files and are pushed from the owner's computer
as runir-org:

```
git switch main
git pull
git switch -c BRANCH-NAME
git am ~/Downloads/FILE.patch   # applies the change as a commit; `git am --abort` undoes it
git push -u origin BRANCH-NAME  # then open the pull request from the link GitHub prints
```

Pushing over HTTPS needs a fine-grained personal access token (not the account password) for
this repository only, with Contents and Workflows set to read and write.

## Searching the whole database

Uppsala's download "Database only" (text files, here the 2014 edition) can be searched with

```
cargo run --manifest-path runparse/Cargo.toml -- search ~/srd2014 grikk
```

It lists every inscription whose runes, Old West Norse, Runic Swedish/Danish or English contain the
word, one line each: ID, marks ($ = newer reading, † = lost), the layers that matched, and the
start of the English translation. Use it to find the inscriptions for a chapter; then take their
texts from a Runor export, because the site uses the newer 2020 edition. Inscriptions found after
2014 (such as By Futhark2016;103) are only in Runor. The database files are not kept in this
repository.
