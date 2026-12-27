//! Search the Scandinavian Runic-text Database as text files.
//!
//! Uppsala's download "Database only" holds one file per layer, one line per
//! inscription: the ID (two parts, e.g. "U 112" or "Sö Fv1954;20"), a space,
//! a marks field (empty, "$", "†", "†$", "M", "U", "=U_1078B", ...), a space,
//! and the text. The files ending in X are made for searching: brackets,
//! punctuation and name marks are removed.
//!
//! Usage: runparse search DIR WORD
//! lists every inscription whose runes, Old West Norse, Runic Swedish/Danish
//! or English contain WORD (upper and lower case count as the same).

use std::collections::BTreeMap;
use std::fs;

/// One line of a database file.
#[derive(Debug, PartialEq)]
pub struct SrdLine {
    pub id: String,
    pub marks: String,
    pub text: String,
}

/// Read one line, e.g. "U 1121 $ ... iufur u... ...".
/// Returns None for comments ("!..."), empty lines and lines without an ID.
pub fn parse_srd_line(line: &str) -> Option<SrdLine> {
    // The first file line starts with an invisible "byte order mark"; Windows
    // line ends leave a "\r". Remove both.
    let line = line.trim_start_matches('\u{feff}').trim_end_matches('\r');
    if line.is_empty() || line.starts_with('!') {
        return None;
    }
    // splitn(4, ' ') cuts at the first three spaces only, so the text keeps its own
    // spaces. An empty marks field gives "" because of the double space: "U 112  §A".
    let mut parts = line.splitn(4, ' ');
    let (a, b) = (parts.next()?, parts.next()?);
    let marks = parts.next().unwrap_or("");
    let text = parts.next().unwrap_or("");
    Some(SrdLine {
        id: format!("{a} {b}"),
        marks: marks.to_string(),
        text: text.trim().to_string(),
    })
}

/// The layers searched, as (file name, short label).
const LAYERS: [(&str, &str); 4] = [
    ("RUNTEXTX", "runes"),
    ("FVNX", "Old West Norse"),
    ("FORNSPRX", "Runic Swedish/Danish"),
    ("ENGLISH", "English"),
];

/// What we collect per inscription while searching.
#[derive(Default)]
struct Hit {
    marks: String,
    layers: Vec<&'static str>, // where the word was found
    english: String,
}

/// Search all layers in `dir` for `word` and print one line per inscription.
pub fn search(dir: &str, word: &str) -> Result<usize, String> {
    let needle = word.to_lowercase();
    let mut hits: BTreeMap<String, Hit> = BTreeMap::new();
    let mut english: BTreeMap<String, String> = BTreeMap::new();

    for (file, label) in LAYERS {
        let path = format!("{dir}/{file}");
        let text = fs::read_to_string(&path).map_err(|e| format!("could not read {path}: {e}"))?;
        for line in text.lines().filter_map(parse_srd_line) {
            // "=U_1078B" means: this is an old ID, the inscription is listed under U 1078B.
            if line.marks.starts_with('=') {
                continue;
            }
            if file == "ENGLISH" {
                english.insert(line.id.clone(), line.text.clone());
            }
            if line.text.to_lowercase().contains(&needle) {
                let hit = hits.entry(line.id).or_default();
                hit.marks = line.marks;
                hit.layers.push(label);
            }
        }
    }

    for (id, hit) in &mut hits {
        hit.english = english.get(id).cloned().unwrap_or_default();
        // Keep the listing to one readable line: the first 110 characters.
        let short: String = hit.english.chars().take(110).collect();
        let more = if hit.english.chars().count() > 110 { "…" } else { "" };
        println!("{id} {}\t[{}]\t{short}{more}", hit.marks, hit.layers.join(", "));
    }
    Ok(hits.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn id_marks_and_text_are_split() {
        assert_eq!(
            parse_srd_line("U 1121 $ ... iufur u... ..."),
            Some(SrdLine { id: "U 1121".into(), marks: "$".into(), text: "... iufur u... ...".into() })
        );
    }

    #[test]
    fn an_empty_marks_field_is_two_spaces() {
        let l = parse_srd_line("U 112  §A rahnualtr lit").unwrap();
        assert_eq!((l.id.as_str(), l.marks.as_str(), l.text.as_str()), ("U 112", "", "§A rahnualtr lit"));
    }

    #[test]
    fn ids_with_a_reference_part_stay_whole() {
        let l = parse_srd_line("Sö Fv1954;20  biurn : lit").unwrap();
        assert_eq!(l.id, "Sö Fv1954;20");
    }

    #[test]
    fn comments_bom_and_windows_line_ends_are_ignored() {
        assert_eq!(parse_srd_line("!/R Runtext"), None);
        assert_eq!(parse_srd_line("\u{feff}!/F RT"), None);
        assert_eq!(parse_srd_line("Sm 46 † text\r").unwrap().text, "text");
    }
}
