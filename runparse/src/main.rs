// runparse: reads a text export from the Scandinavian Runic-text Database
// and writes the inscriptions as JSON.
//
// Usage:
//   cargo run -- export.txt stones.csv           all inscriptions
//   cargo run -- export.txt stones.csv frisa     only those containing "frisa"
//
// stones.csv adds what the text export lacks: coordinates, place,
// carvers and the database URI. Its first line is a header:
//   id,lat,lon,place,carvers,original_site,uri

use std::collections::BTreeMap;
use std::{env, fs, process};

/// Everything we know about one inscription.
#[derive(Default)]
struct Inscription {
    id: String,
    marked: bool, // the "$" after the ID in the export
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
}

/// Convert the older export conventions to the ones Runor uses:
/// R -> ʀ (the yr rune) and ô -> ǫ.
/// A capital R followed by a lowercase letter starts a name ("Ragnvaldr"),
/// so it stays an ordinary R.
fn normalize(s: &str) -> String {
    let mut out = String::new();
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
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

/// Read stones.csv and copy its values into the matching inscriptions.
fn merge_csv(text: &str, inscriptions: &mut BTreeMap<String, Inscription>) {
    // skip(1) skips the header line
    for (n, line) in text.lines().enumerate().skip(1) {
        if line.trim().is_empty() {
            continue;
        }
        let f = split_csv_line(line);
        if f.len() != 7 {
            eprintln!("warning: stones.csv line {}: expected 7 fields, found {}", n + 1, f.len());
            continue;
        }
        let Some(entry) = inscriptions.get_mut(&f[0]) else {
            eprintln!("warning: stones.csv line {}: {} is not in the export", n + 1, f[0]);
            continue;
        };
        // parse() gives an error for text that isn't a number;
        // .ok() turns that into None instead of stopping the program.
        entry.lat = f[1].parse().ok();
        entry.lon = f[2].parse().ok();
        entry.place = Some(f[3].clone()).filter(|s| !s.is_empty());
        entry.carvers = f[4]
            .split(';')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        entry.original_site = match f[5].as_str() {
            "yes" => Some(true),
            "no" => Some(false),
            _ => None,
        };
        entry.uri = Some(f[6].clone()).filter(|s| !s.is_empty());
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
            ];
            format!("  {{\n{}\n  }}", fields.join(",\n"))
        })
        .collect();
    format!("[\n{}\n]", items.join(",\n"))
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("usage: runparse <export file> <stones.csv> [search word]");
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
        let header = block[0];
        let marked = header.ends_with('$');
        let id = header.trim_end_matches('$').trim().to_string();

        let entry = inscriptions.entry(id.clone()).or_insert_with(|| Inscription {
            id: id.clone(),
            ..Default::default()
        });
        entry.marked |= marked;

        match block.len() {
            // ID + transliteration + Runic Swedish + Old West Norse
            4 => {
                entry.transliteration = Some(normalize(block[1]));
                entry.runic_swedish = Some(normalize(block[2]));
                entry.old_west_norse = Some(normalize(block[3]));
            }
            // ID + English translation
            2 => entry.english = Some(normalize_english(block[1])),
            n => eprintln!("warning: {}: skipped a block with {} lines", id, n),
        }
    }

    let csv = fs::read_to_string(&args[2]).unwrap_or_else(|e| {
        eprintln!("could not read {}: {}", args[2], e);
        process::exit(1);
    });
    merge_csv(&csv, &mut inscriptions);

    // Optional search word, matched without regard to case in all texts.
    let search = args.get(3).map(|s| s.to_lowercase());
    let selected: Vec<&Inscription> = inscriptions
        .values()
        .filter(|i| match &search {
            None => true,
            Some(word) => [
                &i.transliteration,
                &i.runic_swedish,
                &i.old_west_norse,
                &i.english,
            ]
            .iter()
            .any(|t| t.as_ref().is_some_and(|t| t.to_lowercase().contains(word))),
        })
        .collect();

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
    }
}
