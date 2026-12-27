// runparse: reads a text export from the Scandinavian Runic-text Database
// and writes the inscriptions as JSON.
//
// Usage:
//   runparse export.txt inscriptions.csv                    all inscriptions
//   runparse export.txt inscriptions.csv --chapter frisia   one chapter's inscriptions
//   runparse export.txt inscriptions.csv frisa              those whose text contains "frisa"
//
// inscriptions.csv adds what the text export lacks: coordinates, place, carvers,
// database URI, chapter, photo and so on. Its first line names the columns, and
// the program finds each column by that name, so the order of the columns does not
// matter and a new column never breaks the old ones. Only "id" is required.

use std::collections::BTreeMap;
use std::{env, fs, process};

// The database search lives in its own file, src/srd.rs.
mod srd;

/// Everything we know about one inscription.
#[derive(Default)]
struct Inscription {
    id: String,
    marked: bool, // the "$" after the ID in the export
    lost: bool,   // the "†" after the ID: the object is lost, known from older records
    transliteration: Option<String>,
    runic_swedish: Option<String>,
    old_west_norse: Option<String>,
    english: Option<String>,
    // From stones.csv:
    lat: Option<f64>,
    lon: Option<f64>,
    place: Option<String>,
    carvers: Vec<String>,
    original_site: Option<bool>,
    uri: Option<String>,
    // Optional photo:
    photo: Option<String>,        // path on the site, e.g. "img/u379-ojan-2009.jpg"
    photo_credit: Option<String>, // who made it and under what licence
    photo_source: Option<String>, // link to where the photo comes from
    // Where the inscription belongs on the site, and what it is:
    chapters: Vec<String>,     // e.g. ["frisia"]; several are separated by ";" in the CSV
    object: Option<String>,    // "runestone", "silver neck ring", ...
    dating: Option<String>,    // e.g. "1000–1100"
    kept_at: Option<String>,   // where the object is now, e.g. "Tromsø Museum"
    map_label: Option<String>, // short place name for the map, e.g. "Senja"
    note: Option<String>,      // a short comment shown on the card
    group: Option<String>,     // which group of cards it belongs to on the chapter page
}

/// Convert the older export conventions to the ones Runor uses:
/// R -> ʀ (the yr rune) and ô -> ǫ.
/// A capital R followed by a lowercase letter starts a name ("Ragnvaldr"),
/// so it stays an ordinary R. Text between { and } is Latin (the database's
/// convention), so it is left exactly as it is: "FRISO" must not become "FʀISO".
fn normalize(s: &str) -> String {
    let mut out = String::new();
    let mut in_latin = false;
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '{' => in_latin = true,
            '}' => in_latin = false,
            _ => {}
        }
        if in_latin {
            out.push(c);
            continue;
        }
        let next_is_lower = chars.peek().is_some_and(|n| n.is_lowercase());
        out.push(match c {
            'R' if !next_is_lower => 'ʀ',
            'ô' => 'ǫ',
            'Ô' => 'Ǫ',
            _ => c,
        });
    }
    out
}

/// English text only needs the ô fix; a capital R there is just an R.
fn normalize_english(s: &str) -> String {
    s.replace('ô', "ǫ").replace('Ô', "Ǫ")
}

/// Split the file into blocks of non-empty lines, separated by blank lines.
/// Read an ID line from the export, e.g. "U 446 †$".
/// Returns the ID without its marks ("U 446"), whether it had "$",
/// and whether it had "†" (the object is lost).
fn parse_header(header: &str) -> (String, bool, bool) {
    let marked = header.ends_with('$');
    let lost = header.contains('†');
    let id = header.trim_end_matches('$').replace('†', "").trim().to_string();
    (id, marked, lost)
}

/// Join the text lines of a runic block into its three layers.
/// A short inscription has one line per layer. A long one is split into
/// sections (§A, §B, §C) or has two readings (§P, §Q), with one line per
/// section: first all transliteration lines, then all Runic Swedish lines,
/// then all Old West Norse lines. So 3 lines are 1 section, 6 lines 2, 9 lines 3.
/// Returns None if the number of lines doesn't divide into three layers.
fn join_layers(lines: &[&str]) -> Option<(String, String, String)> {
    if lines.is_empty() || lines.len() % 3 != 0 {
        return None;
    }
    let n = lines.len() / 3; // sections per layer
    let layer = |i: usize| lines[i * n..(i + 1) * n].join(" ");
    Some((layer(0), layer(1), layer(2)))
}

fn blocks(text: &str) -> Vec<Vec<&str>> {
    let mut result = Vec::new();
    let mut current = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            if !current.is_empty() {
                result.push(current);
                current = Vec::new();
            }
        } else {
            current.push(line);
        }
    }
    if !current.is_empty() {
        result.push(current);
    }
    result
}

/// Split one CSV line into fields. Commas inside "double quotes"
/// belong to the field, so "Kyrkogården, Sigtuna" stays one field.
fn split_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for c in line.chars() {
        match c {
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => fields.push(std::mem::take(&mut current)),
            _ => current.push(c),
        }
    }
    fields.push(current);
    fields.into_iter().map(|f| f.trim().to_string()).collect()
}

/// Read inscriptions.csv and copy its values into the matching inscriptions.
fn merge_csv(text: &str, inscriptions: &mut BTreeMap<String, Inscription>) {
    let mut lines = text.lines().enumerate();
    // The first line names the columns.
    let Some((_, header_line)) = lines.next() else { return };
    let header = split_csv_line(header_line);

    for (n, line) in lines {
        if line.trim().is_empty() {
            continue;
        }
        let f = split_csv_line(line);
        // More fields than columns almost always means a comma in a text that is
        // not in "double quotes": the fields after it have moved one column right.
        if f.len() > header.len() {
            eprintln!(
                "warning: line {}: {} fields but only {} columns; put text containing commas in \"double quotes\"",
                n + 1, f.len(), header.len()
            );
        }
        // `get("place")` finds the column called "place" in the header and returns
        // that field of this row: None if there is no such column, the row is
        // shorter, or the field is empty. The `?` returns None early if
        // `position` finds no column with that name.
        let get = |name: &str| -> Option<String> {
            let i = header.iter().position(|h| h == name)?;
            f.get(i).filter(|s| !s.is_empty()).cloned()
        };

        let Some(id) = get("id") else {
            eprintln!("warning: inscriptions.csv line {}: no id", n + 1);
            continue;
        };
        let Some(entry) = inscriptions.get_mut(&id) else {
            eprintln!("warning: inscriptions.csv line {}: {} is not in the export", n + 1, id);
            continue;
        };
        // parse() gives an error for text that isn't a number;
        // .ok() turns that into None instead of stopping the program.
        entry.lat = get("lat").and_then(|v| v.parse().ok());
        entry.lon = get("lon").and_then(|v| v.parse().ok());
        entry.place = get("place");
        entry.carvers = get("carvers").map(|v| split_list(&v)).unwrap_or_default();
        entry.original_site = match get("original_site").as_deref() {
            Some("yes") => Some(true),
            Some("no") => Some(false),
            _ => None,
        };
        entry.uri = get("uri");
        entry.photo = get("photo");
        entry.photo_credit = get("photo_credit");
        entry.photo_source = get("photo_source");
        entry.chapters = get("chapter").map(|v| split_list(&v)).unwrap_or_default();
        entry.object = get("object");
        entry.dating = get("dating");
        entry.kept_at = get("kept_at");
        entry.map_label = get("map_label");
        entry.note = get("note");
        entry.group = get("group");
    }
}

/// "Torbjörn skald; Torbjörn 2" -> ["Torbjörn skald", "Torbjörn 2"]
fn split_list(s: &str) -> Vec<String> {
    s.split(';').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect()
}

/// Which inscriptions to write out.
enum Selection {
    All,
    Chapter(String), // those whose "chapter" column includes this name
    Word(String),    // those whose texts contain this word
}

fn is_selected(i: &Inscription, selection: &Selection) -> bool {
    match selection {
        Selection::All => true,
        Selection::Chapter(name) => i.chapters.iter().any(|c| c.eq_ignore_ascii_case(name)),
        Selection::Word(word) => [&i.transliteration, &i.runic_swedish, &i.old_west_norse, &i.english]
            .iter()
            .any(|t| t.as_ref().is_some_and(|t| t.to_lowercase().contains(word))),
    }
}

/// Put a string in quotes for JSON, escaping the characters that need it.
fn json_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn json_field(name: &str, value: &Option<String>) -> String {
    match value {
        Some(v) => format!("    {}: {}", json_string(name), json_string(v)),
        None => format!("    {}: null", json_string(name)),
    }
}

fn to_json(list: &[&Inscription]) -> String {
    let items: Vec<String> = list
        .iter()
        .map(|i| {
            let fields = [
                format!("    \"id\": {}", json_string(&i.id)),
                format!("    \"marked\": {}", i.marked),
                format!("    \"lost\": {}", i.lost),
                json_field("transliteration", &i.transliteration),
                json_field("runic_swedish", &i.runic_swedish),
                json_field("old_west_norse", &i.old_west_norse),
                json_field("english", &i.english),
                format!("    \"lat\": {}", i.lat.map_or("null".into(), |v| v.to_string())),
                format!("    \"lon\": {}", i.lon.map_or("null".into(), |v| v.to_string())),
                json_field("place", &i.place),
                format!(
                    "    \"carvers\": [{}]",
                    i.carvers.iter().map(|c| json_string(c)).collect::<Vec<_>>().join(", ")
                ),
                format!(
                    "    \"original_site\": {}",
                    i.original_site.map_or("null".into(), |v| v.to_string())
                ),
                json_field("uri", &i.uri),
                json_field("photo", &i.photo),
                json_field("photo_credit", &i.photo_credit),
                json_field("photo_source", &i.photo_source),
                format!(
                    "    \"chapters\": [{}]",
                    i.chapters.iter().map(|c| json_string(c)).collect::<Vec<_>>().join(", ")
                ),
                json_field("object", &i.object),
                json_field("dating", &i.dating),
                json_field("kept_at", &i.kept_at),
                json_field("map_label", &i.map_label),
                json_field("note", &i.note),
                json_field("group", &i.group),
            ];
            format!("  {{\n{}\n  }}", fields.join(",\n"))
        })
        .collect();
    format!("[\n{}\n]", items.join(",\n"))
}

fn main() {
    let args: Vec<String> = env::args().collect();

    // `runparse search DIR WORD`: search the database text files (see src/srd.rs).
    if args.get(1).map(String::as_str) == Some("search") {
        let (Some(dir), Some(word)) = (args.get(2), args.get(3)) else {
            eprintln!("usage: runparse search <database folder> <word>");
            process::exit(1);
        };
        match srd::search(dir, word) {
            Ok(n) => eprintln!("{n} inscriptions contain \"{word}\""),
            Err(e) => {
                eprintln!("{e}");
                process::exit(1);
            }
        }
        return;
    }

    if args.len() < 3 {
        eprintln!("usage: runparse <export file> <inscriptions.csv> [--chapter NAME | --all | search word]");
        eprintln!("   or: runparse search <database folder> <word>");
        process::exit(1);
    }

    let text = fs::read_to_string(&args[1]).unwrap_or_else(|e| {
        eprintln!("could not read {}: {}", args[1], e);
        process::exit(1);
    });

    // BTreeMap keeps the inscriptions sorted by ID and lets the
    // runic block and the English block for the same ID meet up.
    let mut inscriptions: BTreeMap<String, Inscription> = BTreeMap::new();

    for block in blocks(&text) {
        let (id, marked, lost) = parse_header(block[0]);

        let entry = inscriptions.entry(id.clone()).or_insert_with(|| Inscription {
            id: id.clone(),
            ..Default::default()
        });
        entry.marked |= marked;
        entry.lost |= lost;

        // A block with one line after the ID is the English translation;
        // three or more lines are the runic text in its three layers.
        if block.len() == 2 {
            entry.english = Some(normalize_english(block[1]));
        } else if let Some((translit, swedish, norse)) = join_layers(&block[1..]) {
            entry.transliteration = Some(normalize(&translit));
            entry.runic_swedish = Some(normalize(&swedish));
            entry.old_west_norse = Some(normalize(&norse));
        } else {
            eprintln!("warning: {}: skipped a block with {} lines", id, block.len());
        }
    }

    let csv = fs::read_to_string(&args[2]).unwrap_or_else(|e| {
        eprintln!("could not read {}: {}", args[2], e);
        process::exit(1);
    });
    merge_csv(&csv, &mut inscriptions);

    // What to write out: everything, one chapter, or texts containing a word.
    // `as_deref()` turns Option<&String> into Option<&str> so we can match on text.
    let selection = match args.get(3).map(|s| s.as_str()) {
        None | Some("--all") => Selection::All,
        Some("--chapter") => match args.get(4) {
            Some(name) => Selection::Chapter(name.to_lowercase()),
            None => {
                eprintln!("--chapter needs a chapter name, e.g. --chapter frisia");
                process::exit(1);
            }
        },
        Some(word) => Selection::Word(word.to_lowercase()),
    };
    let selected: Vec<&Inscription> =
        inscriptions.values().filter(|i| is_selected(i, &selection)).collect();

    println!("{}", to_json(&selected));
    eprintln!("{} of {} inscriptions", selected.len(), inscriptions.len());
}

// ---------------------------------------------------------------
// Tests. Run them with:
//   cargo test --manifest-path runparse/Cargo.toml
//
// #[cfg(test)] means this module is only compiled for `cargo test`,
// so it adds nothing to the program the workflow runs.
// ---------------------------------------------------------------
#[cfg(test)]
mod tests {
    // `super` is the file above this module, so this brings
    // normalize, blocks, split_csv_line and the rest into scope.
    use super::*;

    #[test]
    fn normalize_turns_final_r_into_yr() {
        // From U 379's Runic Swedish text.
        assert_eq!(normalize("Frisa gildaR letu"), "Frisa gildaʀ letu");
    }

    #[test]
    fn normalize_keeps_r_that_starts_a_name() {
        // An R followed by a lowercase letter begins a name.
        assert_eq!(normalize("Ragnvaldr"), "Ragnvaldr");
    }

    #[test]
    fn normalize_turns_o_circumflex_into_o_ogonek() {
        assert_eq!(normalize("Þorbjôrn"), "Þorbjǫrn");
        assert_eq!(normalize("Ônd"), "Ǫnd");
    }

    #[test]
    fn normalize_english_leaves_capital_r_alone() {
        // In English, "R" is just a letter, even at the end of a word.
        assert_eq!(normalize_english("RUNIR"), "RUNIR");
        assert_eq!(normalize_english("Þorbjôrn carved."), "Þorbjǫrn carved.");
    }

    #[test]
    fn blocks_split_on_blank_lines_and_trim() {
        let text = "U 379\n  first line  \n\n\nU 391 $\nsecond\n";
        assert_eq!(
            blocks(text),
            vec![vec!["U 379", "first line"], vec!["U 391 $", "second"]]
        );
    }

    #[test]
    fn header_marks_are_read_and_removed() {
        assert_eq!(parse_header("U 379"), ("U 379".to_string(), false, false));
        assert_eq!(parse_header("Ög 81 $"), ("Ög 81".to_string(), true, false));
        assert_eq!(parse_header("U 446 †$"), ("U 446".to_string(), true, true));
        assert_eq!(parse_header("Sm 46 †"), ("Sm 46".to_string(), false, true));
    }

    #[test]
    fn one_line_per_layer() {
        let (t, s, n) = join_layers(&["translit", "swedish", "norse"]).unwrap();
        assert_eq!((t.as_str(), s.as_str(), n.as_str()), ("translit", "swedish", "norse"));
    }

    #[test]
    fn sections_are_joined_within_each_layer() {
        // Like Ög 81: §A, §B and §C, each in three layers.
        let lines = ["§A t1", "§B t2", "§C t3", "§A s1", "§B s2", "§C s3", "§A n1", "§B n2", "§C n3"];
        let (t, s, n) = join_layers(&lines).unwrap();
        assert_eq!(t, "§A t1 §B t2 §C t3");
        assert_eq!(s, "§A s1 §B s2 §C s3");
        assert_eq!(n, "§A n1 §B n2 §C n3");
    }

    #[test]
    fn a_block_that_does_not_divide_into_three_is_rejected() {
        assert!(join_layers(&["a", "b"]).is_none());
        assert!(join_layers(&["a", "b", "c", "d"]).is_none());
    }

    #[test]
    fn blocks_of_empty_text_is_empty() {
        assert!(blocks("").is_empty());
        assert!(blocks("\n\n   \n").is_empty());
    }

    #[test]
    fn csv_comma_inside_quotes_stays_in_the_field() {
        let line = r#"U 379,59.6181,17.723,"Kyrkogården, Sigtuna",Torbjörn skald; Torbjörn 2,no,http://x"#;
        let fields = split_csv_line(line);
        assert_eq!(fields.len(), 7);
        assert_eq!(fields[3], "Kyrkogården, Sigtuna");
        assert_eq!(fields[4], "Torbjörn skald; Torbjörn 2");
    }

    #[test]
    fn csv_empty_fields_are_kept() {
        assert_eq!(split_csv_line("a,,c"), vec!["a", "", "c"]);
    }

    #[test]
    fn json_string_escapes_quotes_backslashes_and_newlines() {
        assert_eq!(json_string(r#"say "hi"\"#), r#""say \"hi\"\\""#);
        assert_eq!(json_string("a\nb"), r#""a\nb""#);
        assert_eq!(json_string("\t"), r#""\u0009""#);
        // Letters outside English pass through unchanged.
        assert_eq!(json_string("Þorbjǫrn"), "\"Þorbjǫrn\"");
    }

    #[test]
    fn merge_csv_fills_in_the_matching_inscription() {
        let mut map = BTreeMap::new();
        map.insert(
            "U 391".to_string(),
            Inscription { id: "U 391".to_string(), ..Default::default() },
        );
        let csv = "id,lat,lon,place,carvers,original_site,uri\n\
                   U 391,59.6162,17.7176,\"Villa Karlsro, Prästgatan, Sigtuna\",Torbjörn 2,yes,http://x\n";
        merge_csv(csv, &mut map);

        let stone = &map["U 391"];
        assert_eq!(stone.lat, Some(59.6162));
        assert_eq!(stone.place.as_deref(), Some("Villa Karlsro, Prästgatan, Sigtuna"));
        assert_eq!(stone.carvers, vec!["Torbjörn 2"]);
        assert_eq!(stone.original_site, Some(true));
        // This row has no photo columns, so the photo fields stay empty.
        assert_eq!(stone.photo, None);
    }

    #[test]
    fn merge_csv_reads_the_optional_photo_columns() {
        let mut map = BTreeMap::new();
        map.insert(
            "U 379".to_string(),
            Inscription { id: "U 379".to_string(), ..Default::default() },
        );
        let csv = "id,lat,lon,place,carvers,original_site,uri,photo,photo_credit,photo_source\n\
                   U 379,59.6181,17.723,Kyrkogården,Torbjörn 2,no,http://x,\
                   img/u379.jpg,\"Photo: Ojan, public domain\",https://example.org\n";
        merge_csv(csv, &mut map);

        let stone = &map["U 379"];
        assert_eq!(stone.photo.as_deref(), Some("img/u379.jpg"));
        // The comma inside the quotes belongs to the credit, not a new column.
        assert_eq!(stone.photo_credit.as_deref(), Some("Photo: Ojan, public domain"));
        assert_eq!(stone.photo_source.as_deref(), Some("https://example.org"));
    }

    #[test]
    fn csv_columns_are_found_by_name_in_any_order() {
        let mut map = BTreeMap::new();
        map.insert("N 540".to_string(), Inscription { id: "N 540".to_string(), ..Default::default() });
        // Columns in a different order than usual, and no "carvers" column at all.
        let csv = "object,id,chapter,lon,lat\n\
                   silver neck ring,N 540,frisia,17.9042,69.5046\n";
        merge_csv(csv, &mut map);

        let ring = &map["N 540"];
        assert_eq!(ring.object.as_deref(), Some("silver neck ring"));
        assert_eq!(ring.lat, Some(69.5046));
        assert_eq!(ring.chapters, vec!["frisia"]);
        assert!(ring.carvers.is_empty()); // missing column: just empty, no crash
    }

    #[test]
    fn chapter_selection_matches_any_listed_chapter() {
        let stone = Inscription {
            id: "X 1".to_string(),
            chapters: vec!["frisia".to_string(), "england".to_string()],
            ..Default::default()
        };
        assert!(is_selected(&stone, &Selection::Chapter("frisia".to_string())));
        assert!(is_selected(&stone, &Selection::Chapter("england".to_string())));
        assert!(!is_selected(&stone, &Selection::Chapter("serkland".to_string())));
        assert!(is_selected(&stone, &Selection::All));
    }

    #[test]
    fn split_list_splits_on_semicolons() {
        assert_eq!(split_list("frisia; england"), vec!["frisia", "england"]);
        assert!(split_list(" ; ").is_empty());
    }

    #[test]
    fn normalize_leaves_latin_in_braces_alone() {
        // From the Bårse font (DR 224): the Latin keeps its capital R's,
        // but the runic row after it still gets ʀ.
        assert_eq!(
            normalize("{BONDO FRISO ME FECIT} fuþorkhniastblmR"),
            "{BONDO FRISO ME FECIT} fuþorkhniastblmʀ"
        );
    }
}
